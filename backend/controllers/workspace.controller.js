const Announcement = require("../models/announcement.model.js");
const ActivityLog = require("../models/activityLog.model.js");
const AuditLog = require("../models/auditLog.model.js");
const User = require("../models/user.model.js");
const Task = require("../models/task.model.js");
const Conversation = require("../models/conversation.model.js");
const Message = require("../models/message.model.js");
const Meeting = require("../models/meeting.model.js");
const File = require("../models/file.model.js");
const { createBulkNotifications, recordActivity, recordAudit } = require("../services/notificationService.js");

const ANNOUNCEMENT_CATEGORIES = ["General", "Important Update", "Policy", "Project Update", "Event", "Urgent Notice"];

// ==================== ANNOUNCEMENTS ====================
exports.getAnnouncements = async (req, res) => {
    try {
        const { priority = "", category = "", unreadOnly = "", q = "" } = req.query;
        const filter = {
            teamId: req.teamId,
        };
        if (req.user.role !== "admin") {
            filter.status = "published";
            filter.$or = [{ targetType: "all" }, { recipients: req.user._id }];
        }
        if (priority && ["normal", "important", "urgent"].includes(priority)) {
            filter.priority = priority;
        }
        if (category && ANNOUNCEMENT_CATEGORIES.includes(category)) {
            filter.category = category;
        }
        if (unreadOnly === "true") {
            filter.readBy = { $ne: req.user._id };
        }
        if (q.trim()) {
            const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
            filter.$and = [{ $or: [{ title: regex }, { content: regex }] }];
        }

        const [announcements, unreadCount, totalTeamMembers] = await Promise.all([
            Announcement.find(filter)
                .populate("author", "name email profileImageUrl role")
                .populate("readBy", "name email profileImageUrl")
                .populate("comments.author", "name profileImageUrl role")
                .sort({ pinned: -1, publishedAt: -1 })
                .limit(50)
                .lean(),
            Announcement.countDocuments({
                teamId: req.teamId,
                status: "published",
                $or: [{ targetType: "all" }, { recipients: req.user._id }],
                readBy: { $ne: req.user._id },
            }),
            User.countDocuments({ teamId: req.teamId, status: { $ne: "suspended" } }),
        ]);

        const enriched = announcements.map((a) => {
            const totalRecipients = a.targetType === "selected" && a.recipients?.length ? a.recipients.length : totalTeamMembers;
            const readCount = a.readBy?.length || 0;
            const readPercentage = totalRecipients > 0 ? Math.min(100, Math.round((readCount / totalRecipients) * 100)) : 0;
            return {
                ...a,
                readStats: {
                    totalRecipients,
                    readCount,
                    unreadCount: Math.max(0, totalRecipients - readCount),
                    readPercentage,
                },
            };
        });

        res.status(200).json({ announcements: enriched, unreadCount });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch announcements", error: error.message });
    }
};

exports.createAnnouncement = async (req, res) => {
    try {
        const {
            title,
            content,
            pinned = false,
            priority = "normal",
            category = "General",
            targetType = "all",
            recipients = [],
            scheduledFor = null,
            attachments = [],
        } = req.body;
        if (!title || !title.trim() || !content || !content.trim()) {
            return res.status(400).json({ message: "Title and content are required" });
        }

        const safePriority = ["normal", "important", "urgent"].includes(priority) ? priority : "normal";
        const safeCategory = ANNOUNCEMENT_CATEGORIES.includes(category) ? category : "General";
        const isScheduled = scheduledFor && new Date(scheduledFor) > new Date();
        const announcement = await Announcement.create({
            teamId: req.teamId,
            title: title.trim(),
            content: content.trim(),
            author: req.user._id,
            pinned: !!pinned,
            priority: safePriority,
            category: safeCategory,
            targetType,
            recipients: targetType === "selected" ? recipients : [],
            attachments,
            scheduledFor: isScheduled ? new Date(scheduledFor) : null,
            status: isScheduled ? "scheduled" : "published",
            publishedAt: isScheduled ? new Date(scheduledFor) : new Date(),
            readBy: [req.user._id],
        });

        const populated = await Announcement.findById(announcement._id)
            .populate("author", "name email profileImageUrl role")
            .populate("readBy", "name email profileImageUrl")
            .populate("comments.author", "name profileImageUrl role")
            .lean();

        if (!isScheduled) {
            const io = req.app.get("io");
            const targetUsers =
                targetType === "selected" && recipients.length > 0
                    ? recipients
                    : (await User.find({ teamId: req.teamId, status: { $ne: "suspended" } }).select("_id")).map((u) => u._id);

            await createBulkNotifications({
                io,
                teamId: req.teamId,
                recipients: targetUsers,
                sender: req.user._id,
                category: "announcement",
                type: "team_announcement",
                title: `${safePriority === "urgent" ? "[URGENT] " : ""}Announcement: ${announcement.title}`,
                description: announcement.content.slice(0, 140),
                relatedEntity: { kind: "announcement", id: String(announcement._id), link: "/team-hub?tab=announcements" },
                dedupeKey: `ann:${announcement._id}`,
                sendEmail: true,
            });

            await recordActivity({
                io,
                teamId: req.teamId,
                actor: req.user._id,
                type: "announcement_published",
                title: `Published announcement "${announcement.title}"`,
                description: `${safePriority.toUpperCase()} priority`,
                relatedEntity: { kind: "announcement", id: String(announcement._id), link: "/team-hub?tab=announcements" },
            });

            await recordAudit({
                teamId: req.teamId,
                actor: req.user._id,
                action: "ANNOUNCEMENT_CREATED",
                targetType: "Announcement",
                targetId: announcement._id,
                metadata: { title: announcement.title, priority: safePriority },
                correlationId: req.correlationId,
            });

            if (io) {
                io.to(`team:${req.teamId}`).emit("announcement:new", populated);
            }
        }

        res.status(201).json({ announcement: populated });
    } catch (error) {
        res.status(500).json({ message: "Failed to create announcement", error: error.message });
    }
};

exports.updateAnnouncement = async (req, res) => {
    try {
        const ann = await Announcement.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!ann) return res.status(404).json({ message: "Announcement not found" });

        const { title, content, pinned, priority, attachments } = req.body;
        if (title !== undefined && title.trim()) ann.title = title.trim();
        if (content !== undefined && content.trim()) ann.content = content.trim();
        if (pinned !== undefined) ann.pinned = !!pinned;
        if (priority && ["normal", "important", "urgent"].includes(priority)) ann.priority = priority;
        if (Array.isArray(attachments)) ann.attachments = attachments;
        await ann.save();

        const populated = await Announcement.findById(ann._id)
            .populate("author", "name email profileImageUrl role")
            .populate("readBy", "name email profileImageUrl")
            .lean();

        const io = req.app.get("io");
        if (io) {
            io.to(`team:${req.teamId}`).emit("announcement:updated", populated);
        }

        await recordActivity({
            io,
            teamId: req.teamId,
            actor: req.user._id,
            type: "announcement_updated",
            title: `Updated announcement "${ann.title}"`,
            relatedEntity: { kind: "announcement", id: String(ann._id), link: "/team-hub?tab=announcements" },
        });

        res.status(200).json({ announcement: populated });
    } catch (error) {
        res.status(500).json({ message: "Failed to update announcement", error: error.message });
    }
};

exports.deleteAnnouncement = async (req, res) => {
    try {
        const deleted = await Announcement.findOneAndDelete({ _id: req.params.id, teamId: req.teamId });
        if (!deleted) return res.status(404).json({ message: "Announcement not found" });
        const io = req.app.get("io");
        if (io) {
            io.to(`team:${req.teamId}`).emit("announcement:deleted", { id: String(deleted._id) });
        }
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to delete announcement", error: error.message });
    }
};

exports.markAnnouncementRead = async (req, res) => {
    try {
        await Announcement.updateOne(
            { _id: req.params.id, teamId: req.teamId, readBy: { $ne: req.user._id } },
            { $push: { readBy: req.user._id } }
        );
        const io = req.app.get("io");
        if (io) {
            io.to(`user:${req.user._id}`).emit("workspace:announcement-read", {
                announcementId: String(req.params.id),
            });
        }
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to mark announcement read", error: error.message });
    }
};

exports.acknowledgeAnnouncement = async (req, res) => {
    try {
        await Announcement.updateOne(
            { _id: req.params.id, teamId: req.teamId, acknowledgedBy: { $ne: req.user._id } },
            { $push: { acknowledgedBy: req.user._id }, $addToSet: { readBy: req.user._id } }
        );
        const io = req.app.get("io");
        if (io) {
            io.to(`user:${req.user._id}`).emit("workspace:announcement-read", {
                announcementId: String(req.params.id),
            });
        }
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to acknowledge announcement", error: error.message });
    }
};

exports.reactAnnouncement = async (req, res) => {
    try {
        const { emoji } = req.body;
        if (!emoji) return res.status(400).json({ message: "Emoji is required" });
        const ann = await Announcement.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!ann) return res.status(404).json({ message: "Announcement not found" });

        const uid = String(req.user._id);
        const existing = ann.reactions.find((r) => r.emoji === emoji);
        if (existing) {
            const idx = existing.users.findIndex((u) => String(u) === uid);
            if (idx >= 0) {
                existing.users.splice(idx, 1);
                if (existing.users.length === 0) {
                    ann.reactions = ann.reactions.filter((r) => r.emoji !== emoji);
                }
            } else {
                existing.users.push(req.user._id);
            }
        } else {
            ann.reactions.push({ emoji, users: [req.user._id] });
        }
        await ann.save();
        res.status(200).json({ reactions: ann.reactions });
    } catch (error) {
        res.status(500).json({ message: "Failed to react to announcement", error: error.message });
    }
};

exports.addAnnouncementComment = async (req, res) => {
    try {
        const { text } = req.body;
        if (!text || !text.trim()) return res.status(400).json({ message: "Comment text is required" });
        const ann = await Announcement.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!ann) return res.status(404).json({ message: "Announcement not found" });

        ann.comments.push({ author: req.user._id, text: text.trim() });
        await ann.save();
        const updated = await Announcement.findById(ann._id)
            .populate("comments.author", "name profileImageUrl role")
            .lean();
        res.status(201).json({ comments: updated.comments });
    } catch (error) {
        res.status(500).json({ message: "Failed to post comment", error: error.message });
    }
};

// ==================== TEAM ACTIVITY FEED ====================
exports.getActivityFeed = async (req, res) => {
    try {
        const { page = 1, limit = 20, type = "", q = "", from = "", to = "" } = req.query;
        const filter = { teamId: req.teamId };
        if (type && type !== "all") {
            filter.type = { $regex: `^${type}`, $options: "i" };
        }
        if (q.trim()) {
            const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
            filter.$or = [{ title: regex }, { description: regex }];
        }
        if (from || to) {
            filter.createdAt = {
                ...(from ? { $gte: new Date(from) } : {}),
                ...(to ? { $lte: new Date(to) } : {}),
            };
        }

        const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
        const safePage = Math.max(parseInt(page, 10) || 1, 1);
        const unreadSince =
            req.user.teamHubActivityReadAt ||
            req.user.createdAt ||
            new Date(Date.now() - 24 * 60 * 60 * 1000);

        const [activities, total, unreadCount] = await Promise.all([
            ActivityLog.find(filter)
                .populate("actor", "name email profileImageUrl role")
                .sort({ createdAt: -1 })
                .skip((safePage - 1) * safeLimit)
                .limit(safeLimit)
                .lean(),
            ActivityLog.countDocuments(filter),
            ActivityLog.countDocuments({
                teamId: req.teamId,
                actor: { $ne: req.user._id },
                readBy: { $ne: req.user._id },
                createdAt: { $gt: unreadSince },
            }),
        ]);

        const uid = String(req.user._id);
        const enriched = activities.map((a) => {
            const actorId = String(a.actor?._id || a.actor || "");
            const alreadyRead = (a.readBy || []).some((id) => String(id) === uid);
            const isUnread =
                actorId !== uid &&
                !alreadyRead &&
                new Date(a.createdAt) > new Date(unreadSince);
            return { ...a, isUnread };
        });

        res.status(200).json({
            activities: enriched,
            total,
            page: safePage,
            hasMore: safePage * safeLimit < total,
            unreadCount,
        });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch activity feed", error: error.message });
    }
};

exports.markActivityRead = async (req, res) => {
    try {
        const { activityId } = req.body || {};
        if (activityId) {
            await ActivityLog.updateOne(
                { _id: activityId, teamId: req.teamId, readBy: { $ne: req.user._id } },
                { $addToSet: { readBy: req.user._id } }
            );
        } else {
            await User.updateOne(
                { _id: req.user._id },
                { $set: { teamHubActivityReadAt: new Date() } }
            );
        }
        const io = req.app.get("io");
        if (io) {
            io.to(`user:${req.user._id}`).emit("workspace:activity-read", {
                activityId: activityId ? String(activityId) : null,
            });
        }
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to mark activity as read", error: error.message });
    }
};

exports.getWorkspaceUnreadCounts = async (req, res) => {
    try {
        const unreadSince =
            req.user.teamHubActivityReadAt ||
            req.user.createdAt ||
            new Date(Date.now() - 24 * 60 * 60 * 1000);

        const [unreadAnns, unreadActs] = await Promise.all([
            Announcement.find({
                teamId: req.teamId,
                status: "published",
                $or: [{ targetType: "all" }, { recipients: req.user._id }],
                readBy: { $ne: req.user._id },
            })
                .select("_id")
                .lean(),
            ActivityLog.find({
                teamId: req.teamId,
                actor: { $ne: req.user._id },
                readBy: { $ne: req.user._id },
                createdAt: { $gt: unreadSince },
            })
                .select("_id")
                .lean(),
        ]);

        const unreadAnnouncementIds = unreadAnns.map((a) => String(a._id));
        const unreadActivityIds = unreadActs.map((a) => String(a._id));

        res.status(200).json({
            unreadAnnouncementIds,
            unreadAnnouncementsCount: unreadAnnouncementIds.length,
            unreadActivityIds,
            unreadActivityCount: unreadActivityIds.length,
            totalUnread: unreadAnnouncementIds.length + unreadActivityIds.length,
        });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch workspace unread counts", error: error.message });
    }
};

// ==================== AUDIT LOGS (ADMIN ONLY) ====================
exports.getAuditLogs = async (req, res) => {
    try {
        const { actor = "", action = "", from = "", to = "", page = 1, limit = 30 } = req.query;
        const filter = { teamId: req.teamId };
        if (actor) filter.actor = actor;
        if (action) filter.action = action;
        if (from || to) {
            filter.createdAt = {
                ...(from ? { $gte: new Date(from) } : {}),
                ...(to ? { $lte: new Date(to) } : {}),
            };
        }

        const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);
        const safePage = Math.max(parseInt(page, 10) || 1, 1);

        const [logs, total] = await Promise.all([
            AuditLog.find(filter)
                .populate("actor", "name email role")
                .sort({ createdAt: -1 })
                .skip((safePage - 1) * safeLimit)
                .limit(safeLimit)
                .lean(),
            AuditLog.countDocuments(filter),
        ]);

        res.status(200).json({ logs, total });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch audit logs", error: error.message });
    }
};

// ==================== GLOBAL TEAM-SCOPED SEARCH ====================
exports.globalSearch = async (req, res) => {
    try {
        const q = (req.query.q || "").trim();
        const category = req.query.category || "all";
        if (!q || q.length < 2) {
            return res.status(200).json({ teammates: [], groups: [], messages: [], tasks: [], meetings: [], announcements: [], files: [] });
        }

        const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
        const teamId = req.teamId;
        const userId = req.user._id;
        const isAdmin = req.user.role === "admin";

        // Authorized conversation IDs for message search
        const myConvs = await Conversation.find({ teamId, "participants.user": userId }).select("_id").lean();
        const myConvIds = myConvs.map((c) => c._id);

        const [teammates, groups, messages, tasks, meetings, announcements, files] = await Promise.all([
            category === "all" || category === "teammates"
                ? User.find({ teamId, $or: [{ name: regex }, { email: regex }, { designation: regex }] })
                    .select("name email profileImageUrl role designation")
                    .limit(8)
                    .lean()
                : [],
            category === "all" || category === "groups"
                ? Conversation.find({ teamId, type: "group", "participants.user": userId, name: regex })
                    .select("name description avatar")
                    .limit(8)
                    .lean()
                : [],
            category === "all" || category === "messages"
                ? Message.find({ teamId, conversationId: { $in: myConvIds }, deletedAt: null, content: regex })
                    .populate("sender", "name profileImageUrl")
                    .populate("conversationId", "name type")
                    .sort({ createdAt: -1 })
                    .limit(8)
                    .lean()
                : [],
            category === "all" || category === "tasks"
                ? Task.find({
                    teamId,
                    ...(isAdmin ? {} : { assignedTo: userId }),
                    $or: [{ title: regex }, { description: regex }],
                })
                    .select("title status priority dueDate")
                    .limit(8)
                    .lean()
                : [],
            category === "all" || category === "meetings"
                ? Meeting.find({
                    teamId,
                    ...(isAdmin ? {} : { $or: [{ visibility: "team" }, { "participants.user": userId }, { organizer: userId }] }),
                    $or: [{ title: regex }, { agenda: regex }],
                })
                    .select("title startTime status")
                    .limit(8)
                    .lean()
                : [],
            category === "all" || category === "announcements"
                ? Announcement.find({ teamId, status: "published", $or: [{ title: regex }, { content: regex }] })
                    .select("title publishedAt pinned")
                    .limit(6)
                    .lean()
                : [],
            category === "all" || category === "files"
                ? File.find({ teamId, $or: [{ title: regex }, { originalName: regex }] })
                    .select("title originalName fileType fileUrl")
                    .limit(6)
                    .lean()
                : [],
        ]);

        res.status(200).json({ teammates, groups, messages, tasks, meetings, announcements, files });
    } catch (error) {
        res.status(500).json({ message: "Search failed", error: error.message });
    }
};

// ==================== USER PREFERENCES ====================
exports.updateMyPreferences = async (req, res) => {
    try {
        const { notificationPreferences, uiPreferences } = req.body;
        const user = await User.findById(req.user._id);
        if (!user) return res.status(404).json({ message: "User not found" });

        if (notificationPreferences && typeof notificationPreferences === "object") {
            user.notificationPreferences = {
                ...(user.notificationPreferences?.toObject?.() || user.notificationPreferences || {}),
                ...notificationPreferences,
            };
        }
        if (uiPreferences && typeof uiPreferences === "object") {
            user.uiPreferences = {
                ...(user.uiPreferences?.toObject?.() || user.uiPreferences || {}),
                ...uiPreferences,
            };
        }

        await user.save();
        res.status(200).json({
            notificationPreferences: user.notificationPreferences,
            uiPreferences: user.uiPreferences,
        });
    } catch (error) {
        res.status(500).json({ message: "Failed to update preferences", error: error.message });
    }
};
