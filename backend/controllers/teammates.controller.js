const mongoose = require("mongoose");
const User = require("../models/user.model.js");
const Team = require("../models/team.model.js");
const Task = require("../models/task.model.js");
const Conversation = require("../models/conversation.model.js");
const ActivityLog = require("../models/activityLog.model.js");
const { getOnlineUsersForTeam } = require("../socket/socket.js");
const { recordAudit } = require("../services/notificationService.js");

// GET /api/team/teammates
exports.getTeammates = async (req, res) => {
    try {
        const teamId = req.teamId;
        const { search = "", role = "", online = "", sort = "asc" } = req.query;

        const filter = { teamId };
        if (role && ["admin", "member"].includes(role)) {
            filter.role = role;
        }
        if (search.trim()) {
            filter.$or = [
                { name: { $regex: search.trim(), $options: "i" } },
                { email: { $regex: search.trim(), $options: "i" } },
                { designation: { $regex: search.trim(), $options: "i" } },
            ];
        }

        const users = await User.find(filter)
            .select("name email profileImageUrl role designation bio skills experienceLevel githubUrl linkedinUrl status lastSeen createdAt teamId teamName")
            .sort({ name: sort === "desc" ? -1 : 1 })
            .lean();

        const onlineSet = new Set(getOnlineUsersForTeam(teamId));
        const isAdmin = req.user.role === "admin";

        // Task counts per user in this team
        const taskAgg = await Task.aggregate([
            { $match: { teamId } },
            { $unwind: "$assignedTo" },
            {
                $group: {
                    _id: { user: "$assignedTo", status: "$status" },
                    count: { $sum: 1 },
                },
            },
        ]);

        const statsMap = new Map();
        for (const row of taskAgg) {
            const uid = String(row._id.user);
            if (!statsMap.has(uid)) {
                statsMap.set(uid, { total: 0, pending: 0, inProgress: 0, completed: 0 });
            }
            const s = statsMap.get(uid);
            s.total += row.count;
            if (row._id.status === "Pending") s.pending += row.count;
            if (row._id.status === "In Progress") s.inProgress += row.count;
            if (row._id.status === "Completed") s.completed += row.count;
        }

        let teammates = users.map((u) => {
            const uid = String(u._id);
            const isOnline = onlineSet.has(uid);
            const taskStats = statsMap.get(uid) || { total: 0, pending: 0, inProgress: 0, completed: 0 };
            return {
                _id: u._id,
                name: u.name,
                email: isAdmin || uid === String(req.user._id) ? u.email : u.email,
                profileImageUrl: u.profileImageUrl,
                role: u.role,
                designation: u.designation || (u.role === "admin" ? "Team Administrator" : "Team Member"),
                bio: u.bio || "",
                skills: u.skills || [],
                experienceLevel: u.experienceLevel || "Beginner",
                githubUrl: u.githubUrl || "",
                linkedinUrl: u.linkedinUrl || "",
                status: u.status || "active",
                isOnline,
                lastSeen: u.lastSeen,
                joinedAt: u.createdAt,
                taskStats: isAdmin || uid === String(req.user._id) ? taskStats : { total: taskStats.total, completed: taskStats.completed },
            };
        });

        if (online === "online") {
            teammates = teammates.filter((t) => t.isOnline);
        } else if (online === "offline") {
            teammates = teammates.filter((t) => !t.isOnline);
        }

        res.status(200).json({ teammates, total: teammates.length });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch teammates", error: error.message });
    }
};

// GET /api/team/teammates/:userId
exports.getTeammateProfile = async (req, res) => {
    try {
        const { userId } = req.params;
        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({ message: "Invalid user ID" });
        }

        const target = await User.findOne({ _id: userId, teamId: req.teamId })
            .select("name email profileImageUrl role designation bio skills experienceLevel githubUrl linkedinUrl status lastSeen createdAt teamName")
            .lean();

        if (!target) {
            return res.status(404).json({ message: "Teammate not found in your team" });
        }

        const onlineSet = new Set(getOnlineUsersForTeam(req.teamId));

        const [sharedGroups, taskStatsAgg, recentActivity] = await Promise.all([
            Conversation.find({
                teamId: req.teamId,
                type: "group",
                isArchived: { $ne: true },
                $and: [{ "participants.user": req.user._id }, { "participants.user": userId }],
            })
                .select("name avatar description participants")
                .lean(),
            Task.aggregate([
                { $match: { teamId: req.teamId, assignedTo: new mongoose.Types.ObjectId(userId) } },
                { $group: { _id: "$status", count: { $sum: 1 } } },
            ]),
            ActivityLog.find({ teamId: req.teamId, actor: userId })
                .sort({ createdAt: -1 })
                .limit(10)
                .lean(),
        ]);

        const taskStats = { total: 0, pending: 0, inProgress: 0, completed: 0 };
        for (const r of taskStatsAgg) {
            taskStats.total += r.count;
            if (r._id === "Pending") taskStats.pending = r.count;
            if (r._id === "In Progress") taskStats.inProgress = r.count;
            if (r._id === "Completed") taskStats.completed = r.count;
        }

        res.status(200).json({
            teammate: {
                ...target,
                isOnline: onlineSet.has(String(target._id)),
                joinedAt: target.createdAt,
            },
            taskStats,
            sharedGroups,
            recentActivity,
        });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch teammate profile", error: error.message });
    }
};

// PATCH /api/team/teammates/:userId/role (Admin only)
exports.updateMemberRole = async (req, res) => {
    try {
        const { userId } = req.params;
        const { role } = req.body;
        if (!["admin", "member"].includes(role)) {
            return res.status(400).json({ message: "Role must be 'admin' or 'member'" });
        }

        const target = await User.findOne({ _id: userId, teamId: req.teamId });
        if (!target) return res.status(404).json({ message: "Teammate not found" });

        if (target.role === "admin" && role === "member") {
            const activeAdmins = await User.countDocuments({
                teamId: req.teamId,
                role: "admin",
                status: { $ne: "suspended" },
            });
            if (activeAdmins <= 1) {
                return res.status(400).json({ message: "Cannot demote the last active team administrator" });
            }
        }

        const previousRole = target.role;
        target.role = role;
        await target.save();

        await recordAudit({
            teamId: req.teamId,
            actor: req.user._id,
            action: "MEMBER_ROLE_CHANGED",
            targetType: "User",
            targetId: target._id,
            metadata: { targetName: target.name, previousRole, newRole: role },
            correlationId: req.correlationId,
        });

        res.status(200).json({ message: "Role updated", role: target.role });
    } catch (error) {
        res.status(500).json({ message: "Failed to update role", error: error.message });
    }
};

// PATCH /api/team/teammates/:userId/status (Admin only: suspend/reactivate)
exports.updateMemberStatus = async (req, res) => {
    try {
        const { userId } = req.params;
        const { status } = req.body;
        if (!["active", "suspended"].includes(status)) {
            return res.status(400).json({ message: "Status must be 'active' or 'suspended'" });
        }
        if (String(userId) === String(req.user._id)) {
            return res.status(400).json({ message: "You cannot suspend your own account" });
        }

        const target = await User.findOne({ _id: userId, teamId: req.teamId });
        if (!target) return res.status(404).json({ message: "Teammate not found" });

        if (target.role === "admin" && status === "suspended") {
            const activeAdmins = await User.countDocuments({
                teamId: req.teamId,
                role: "admin",
                status: { $ne: "suspended" },
            });
            if (activeAdmins <= 1) {
                return res.status(400).json({ message: "Cannot suspend the last active team administrator" });
            }
        }

        target.status = status;
        if (status === "suspended") {
            target.tokenVersion = (target.tokenVersion || 0) + 1;
            target.isLoggedIn = false;
        }
        await target.save();

        const io = req.app.get("io");
        if (io && status === "suspended") {
            io.to(`user:${target._id}`).emit("session:revoked", { reason: "Team access suspended" });
            io.to(`user:${target._id}`).disconnectSockets(true);
        }

        await recordAudit({
            teamId: req.teamId,
            actor: req.user._id,
            action: status === "suspended" ? "MEMBER_SUSPENDED" : "MEMBER_REACTIVATED",
            targetType: "User",
            targetId: target._id,
            metadata: { targetName: target.name },
            correlationId: req.correlationId,
        });

        res.status(200).json({ message: `Member ${status}`, status: target.status });
    } catch (error) {
        res.status(500).json({ message: "Failed to update status", error: error.message });
    }
};

// DELETE /api/team/teammates/:userId (Admin only: remove from team)
exports.removeTeammate = async (req, res) => {
    try {
        const { userId } = req.params;
        if (String(userId) === String(req.user._id)) {
            return res.status(400).json({ message: "You cannot remove yourself from the team" });
        }

        const target = await User.findOne({ _id: userId, teamId: req.teamId });
        if (!target) return res.status(404).json({ message: "Teammate not found" });

        if (target.role === "admin") {
            const activeAdmins = await User.countDocuments({
                teamId: req.teamId,
                role: "admin",
                status: { $ne: "suspended" },
            });
            if (activeAdmins <= 1) {
                return res.status(400).json({ message: "Cannot remove the last active team administrator" });
            }
        }

        // Remove from team conversations & team roster, revoke access
        await Conversation.updateMany(
            { teamId: req.teamId, "participants.user": target._id },
            { $pull: { participants: { user: target._id }, admins: target._id } }
        );
        await Team.updateOne({ _id: req.teamId }, { $pull: { members: target._id } });

        target.teamId = null;
        target.teamCode = null;
        target.teamName = null;
        target.tokenVersion = (target.tokenVersion || 0) + 1;
        target.isLoggedIn = false;
        await target.save();

        const io = req.app.get("io");
        if (io) {
            io.to(`user:${target._id}`).emit("session:revoked", { reason: "Removed from team" });
            io.to(`user:${target._id}`).disconnectSockets(true);
            io.to(`team:${req.teamId}`).emit("team:member-removed", { userId: String(target._id) });
        }

        await recordAudit({
            teamId: req.teamId,
            actor: req.user._id,
            action: "MEMBER_REMOVED",
            targetType: "User",
            targetId: target._id,
            metadata: { targetName: target.name, targetEmail: target.email },
            correlationId: req.correlationId,
        });

        res.status(200).json({ message: "Teammate removed from team" });
    } catch (error) {
        res.status(500).json({ message: "Failed to remove teammate", error: error.message });
    }
};
