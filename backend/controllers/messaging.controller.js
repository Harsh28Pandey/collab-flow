const mongoose = require("mongoose");
const Conversation = require("../models/conversation.model.js");
const Message = require("../models/message.model.js");
const User = require("../models/user.model.js");
const imagekit = require("../config/imagekit.js");
const { getOnlineUsersForTeam } = require("../socket/socket.js");
const { createBulkNotifications, recordActivity, recordAudit } = require("../services/notificationService.js");

const ALLOWED_MIME_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "application/pdf",
    "text/plain",
    "text/csv",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/zip",
]);

function validateFileMagicBytes(buffer, mimeType) {
    if (!buffer || buffer.length < 4) return false;
    const hex = buffer.subarray(0, 4).toString("hex").toLowerCase();
    if (mimeType === "image/png") return hex === "89504e47";
    if (mimeType === "image/jpeg") return hex.startsWith("ffd8ff");
    if (mimeType === "image/gif") return hex.startsWith("47494638");
    if (mimeType === "image/webp") return buffer.subarray(0, 4).toString("ascii") === "RIFF";
    if (mimeType === "application/pdf") return buffer.subarray(0, 4).toString("ascii") === "%PDF";
    return true;
}

const isParticipant = (conv, userId) =>
    conv.participants.some((p) => String(p.user._id || p.user) === String(userId));

const isGroupAdmin = (conv, user) =>
    user.role === "admin" ||
    String(conv.createdBy) === String(user._id) ||
    conv.admins.some((a) => String(a._id || a) === String(user._id));

async function getUnreadConversationIdsForUser(teamId, userId) {
    const convs = await Conversation.find({
        teamId,
        "participants.user": userId,
        isArchived: { $ne: true },
        archivedBy: { $ne: userId },
    })
        .select("_id")
        .lean();

    if (convs.length === 0) return [];
    const convIds = convs.map((c) => c._id);
    const unreadConvIds = await Message.distinct("conversationId", {
        teamId,
        conversationId: { $in: convIds },
        deletedAt: null,
        sender: { $ne: userId },
        "readBy.user": { $ne: userId },
    });
    return unreadConvIds.map(String);
}

// GET /api/messaging/unread-conversations
exports.getUnreadConversations = async (req, res) => {
    try {
        const conversationIds = await getUnreadConversationIdsForUser(req.teamId, req.user._id);
        res.status(200).json({ count: conversationIds.length, conversationIds });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch unread conversations", error: error.message });
    }
};

// GET /api/messaging/conversations
exports.getConversations = async (req, res) => {
    try {
        const userId = req.user._id;
        const teamId = req.teamId;
        const includeArchived = req.query.archived === "true";

        const filter = {
            teamId,
            "participants.user": userId,
            isArchived: { $ne: true },
        };

        if (!includeArchived) {
            filter.archivedBy = { $ne: userId };
        }

        const conversations = await Conversation.find(filter)
            .populate("participants.user", "name email profileImageUrl role designation lastSeen status")
            .populate("lastMessage.sender", "name profileImageUrl")
            .sort({ "lastMessage.createdAt": -1, updatedAt: -1 })
            .lean();

        const onlineSet = new Set(getOnlineUsersForTeam(teamId));

        // Compute unread counts per conversation efficiently
        const convIds = conversations.map((c) => c._id);
        const unreadAgg = await Message.aggregate([
            {
                $match: {
                    teamId,
                    conversationId: { $in: convIds },
                    deletedAt: null,
                    sender: { $ne: userId },
                    "readBy.user": { $ne: userId },
                },
            },
            { $group: { _id: "$conversationId", count: { $sum: 1 } } },
        ]);
        const unreadMap = new Map(unreadAgg.map((u) => [String(u._id), u.count]));

        const enriched = conversations.map((c) => {
            const participantsWithPresence = c.participants.map((p) => ({
                ...p,
                isOnline: p.user ? onlineSet.has(String(p.user._id)) : false,
            }));
            return {
                ...c,
                participants: participantsWithPresence,
                unreadCount: unreadMap.get(String(c._id)) || 0,
                isMuted: (c.mutedBy || []).some((id) => String(id) === String(userId)),
                isArchivedByMe: (c.archivedBy || []).some((id) => String(id) === String(userId)),
            };
        });

        const unreadConversationsCount = enriched.filter((c) => c.unreadCount > 0).length;
        res.status(200).json({ conversations: enriched, unreadConversationsCount });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch conversations", error: error.message });
    }
};

// POST /api/messaging/conversations (create or get 1-to-1 direct conversation)
exports.createOrGetDirectConversation = async (req, res) => {
    try {
        const { participantId } = req.body;
        const userId = req.user._id;
        const teamId = req.teamId;

        if (!participantId || !mongoose.isValidObjectId(participantId)) {
            return res.status(400).json({ message: "Valid participantId is required" });
        }
        if (String(participantId) === String(userId)) {
            return res.status(400).json({ message: "Cannot create a direct conversation with yourself" });
        }

        // Verify target user belongs to the exact same team
        const targetUser = await User.findOne({
            _id: participantId,
            teamId,
            status: { $ne: "suspended" },
        }).select("name email profileImageUrl role teamId");

        if (!targetUser) {
            return res.status(403).json({ message: "User does not belong to your team or is unavailable" });
        }

        const ids = [String(userId), String(participantId)].sort();
        const directPairKey = `${teamId}:${ids[0]}:${ids[1]}`;

        let conv = await Conversation.findOne({ directPairKey, teamId })
            .populate("participants.user", "name email profileImageUrl role designation lastSeen status")
            .populate("lastMessage.sender", "name profileImageUrl");

        if (!conv) {
            conv = await Conversation.create({
                teamId,
                type: "direct",
                directPairKey,
                participants: [
                    { user: userId, role: "member" },
                    { user: participantId, role: "member" },
                ],
                createdBy: userId,
            });
            conv = await Conversation.findById(conv._id)
                .populate("participants.user", "name email profileImageUrl role designation lastSeen status")
                .populate("lastMessage.sender", "name profileImageUrl");

            const io = req.app.get("io");
            if (io) {
                io.in(`user:${userId}`).socketsJoin(`conv:${conv._id}`);
                io.in(`user:${participantId}`).socketsJoin(`conv:${conv._id}`);
            }
        }

        res.status(200).json({ conversation: conv });
    } catch (error) {
        if (error.code === 11000) {
            const ids = [String(req.user._id), String(req.body.participantId)].sort();
            const conv = await Conversation.findOne({
                directPairKey: `${req.teamId}:${ids[0]}:${ids[1]}`,
                teamId: req.teamId,
            }).populate("participants.user", "name email profileImageUrl role designation lastSeen status");
            return res.status(200).json({ conversation: conv });
        }
        res.status(500).json({ message: "Failed to open conversation", error: error.message });
    }
};

// POST /api/messaging/groups (Admin creates a group)
exports.createGroup = async (req, res) => {
    try {
        const { name, description = "", guidelines = "", avatar = null, memberIds = [], announcementOnly = false } = req.body;
        const teamId = req.teamId;

        if (!name || !name.trim()) {
            return res.status(400).json({ message: "Group name is required" });
        }

        // Validate all selected members belong to the same team
        const validMembers = await User.find({
            _id: { $in: memberIds },
            teamId,
            status: { $ne: "suspended" },
        }).select("_id");

        const participantMap = new Map();
        participantMap.set(String(req.user._id), { user: req.user._id, role: "creator" });
        for (const m of validMembers) {
            if (!participantMap.has(String(m._id))) {
                participantMap.set(String(m._id), { user: m._id, role: "member" });
            }
        }

        const group = await Conversation.create({
            teamId,
            type: "group",
            name: name.trim(),
            description: description.trim(),
            guidelines: guidelines.trim(),
            avatar,
            participants: Array.from(participantMap.values()),
            admins: [req.user._id],
            createdBy: req.user._id,
            announcementOnly: !!announcementOnly,
            activityHistory: [{ actor: req.user._id, action: `created group "${name.trim()}"` }],
        });

        const populated = await Conversation.findById(group._id)
            .populate("participants.user", "name email profileImageUrl role designation lastSeen status")
            .lean();

        const io = req.app.get("io");
        if (io) {
            for (const p of populated.participants) {
                const pid = String(p.user._id);
                io.in(`user:${pid}`).socketsJoin(`conv:${group._id}`);
                io.to(`user:${pid}`).emit("group:created", populated);
            }
        }

        const otherIds = populated.participants
            .map((p) => String(p.user._id))
            .filter((id) => id !== String(req.user._id));

        await createBulkNotifications({
            io,
            teamId,
            recipients: otherIds,
            sender: req.user._id,
            category: "messaging",
            type: "group_added",
            title: `Added to group "${group.name}"`,
            description: `${req.user.name} added you to ${group.name}.`,
            relatedEntity: { kind: "conversation", id: String(group._id), link: `/messaging?c=${group._id}` },
            dedupeKey: `grpadd:${group._id}`,
        });

        await recordActivity({
            io,
            teamId,
            actor: req.user._id,
            type: "group_created",
            title: `New group "${group.name}" created`,
            description: `${populated.participants.length} members`,
            relatedEntity: { kind: "conversation", id: String(group._id), link: `/messaging?c=${group._id}` },
        });

        await recordAudit({
            teamId,
            actor: req.user._id,
            action: "GROUP_CREATED",
            targetType: "Conversation",
            targetId: group._id,
            metadata: { name: group.name, memberCount: populated.participants.length },
            correlationId: req.correlationId,
        });

        res.status(201).json({ group: populated });
    } catch (error) {
        res.status(500).json({ message: "Failed to create group", error: error.message });
    }
};

// GET /api/messaging/groups
exports.getGroups = async (req, res) => {
    try {
        const groups = await Conversation.find({
            teamId: req.teamId,
            type: "group",
            "participants.user": req.user._id,
            isArchived: { $ne: true },
        })
            .populate("participants.user", "name email profileImageUrl role")
            .sort({ updatedAt: -1 })
            .lean();
        res.status(200).json({ groups });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch groups", error: error.message });
    }
};

// GET /api/messaging/groups/:id
exports.getGroupDetails = async (req, res) => {
    try {
        const conv = await Conversation.findOne({
            _id: req.params.id,
            teamId: req.teamId,
        })
            .populate("participants.user", "name email profileImageUrl role designation lastSeen status")
            .populate({
                path: "pinnedMessages",
                populate: { path: "sender", select: "name profileImageUrl" },
            })
            .populate("activityHistory.actor", "name profileImageUrl")
            .lean();

        if (!conv || !isParticipant(conv, req.user._id)) {
            return res.status(403).json({ message: "Access denied to this conversation" });
        }

        // Shared media & files in this conversation
        const mediaFiles = await Message.find({
            teamId: req.teamId,
            conversationId: conv._id,
            deletedAt: null,
            "attachments.0": { $exists: true },
        })
            .select("attachments sender createdAt")
            .populate("sender", "name")
            .sort({ createdAt: -1 })
            .limit(40)
            .lean();

        res.status(200).json({ group: conv, sharedMedia: mediaFiles });
    } catch (error) {
        res.status(500).json({ message: "Failed to load group details", error: error.message });
    }
};

// PATCH /api/messaging/groups/:id
exports.updateGroup = async (req, res) => {
    try {
        const conv = await Conversation.findOne({
            _id: req.params.id,
            teamId: req.teamId,
            type: "group",
        });

        if (!conv) return res.status(404).json({ message: "Group not found" });
        if (!isGroupAdmin(conv, req.user)) {
            return res.status(403).json({ message: "Only group admins can update group settings" });
        }

        const { name, description, guidelines, avatar, announcementOnly, isArchived, promoteAdminId, demoteAdminId, transferOwnerId } = req.body;

        if (name !== undefined && name.trim()) conv.name = name.trim();
        if (description !== undefined) conv.description = description.trim();
        if (guidelines !== undefined) conv.guidelines = guidelines.trim();
        if (avatar !== undefined) conv.avatar = avatar;
        if (announcementOnly !== undefined) conv.announcementOnly = !!announcementOnly;
        if (isArchived !== undefined) conv.isArchived = !!isArchived;

        if (promoteAdminId && isParticipant(conv, promoteAdminId)) {
            if (!conv.admins.some((a) => String(a) === String(promoteAdminId))) {
                conv.admins.push(promoteAdminId);
            }
            const p = conv.participants.find((x) => String(x.user) === String(promoteAdminId));
            if (p && p.role === "member") p.role = "admin";
            conv.activityHistory.unshift({ actor: req.user._id, action: "promoted a member to group admin" });
        }

        if (demoteAdminId && String(demoteAdminId) !== String(conv.createdBy)) {
            conv.admins = conv.admins.filter((a) => String(a) !== String(demoteAdminId));
            const p = conv.participants.find((x) => String(x.user) === String(demoteAdminId));
            if (p) p.role = "member";
        }

        if (transferOwnerId && String(conv.createdBy) === String(req.user._id) && isParticipant(conv, transferOwnerId)) {
            const prev = conv.participants.find((x) => String(x.user) === String(conv.createdBy));
            if (prev) prev.role = "admin";
            conv.createdBy = transferOwnerId;
            const next = conv.participants.find((x) => String(x.user) === String(transferOwnerId));
            if (next) next.role = "creator";
            if (!conv.admins.some((a) => String(a) === String(transferOwnerId))) {
                conv.admins.push(transferOwnerId);
            }
            conv.activityHistory.unshift({ actor: req.user._id, action: "transferred group ownership" });
        }

        await conv.save();
        const populated = await Conversation.findById(conv._id)
            .populate("participants.user", "name email profileImageUrl role designation lastSeen status")
            .lean();

        const io = req.app.get("io");
        if (io) {
            io.to(`conv:${conv._id}`).emit("group:updated", populated);
        }

        res.status(200).json({ group: populated });
    } catch (error) {
        res.status(500).json({ message: "Failed to update group", error: error.message });
    }
};

// DELETE /api/messaging/groups/:id
exports.deleteGroup = async (req, res) => {
    try {
        const conv = await Conversation.findOne({
            _id: req.params.id,
            teamId: req.teamId,
            type: "group",
        });
        if (!conv) return res.status(404).json({ message: "Group not found" });
        if (!isGroupAdmin(conv, req.user)) {
            return res.status(403).json({ message: "Only group admins can delete this group" });
        }

        const convId = conv._id;
        await Message.deleteMany({ conversationId: convId, teamId: req.teamId });
        await conv.deleteOne();

        const io = req.app.get("io");
        if (io) {
            io.to(`conv:${convId}`).emit("group:deleted", { conversationId: String(convId) });
        }

        await recordAudit({
            teamId: req.teamId,
            actor: req.user._id,
            action: "GROUP_DELETED",
            targetType: "Conversation",
            targetId: convId,
            metadata: { name: conv.name },
            correlationId: req.correlationId,
        });

        res.status(200).json({ message: "Group deleted successfully" });
    } catch (error) {
        res.status(500).json({ message: "Failed to delete group", error: error.message });
    }
};

// POST /api/messaging/groups/:id/members
exports.addGroupMembers = async (req, res) => {
    try {
        const { memberIds = [] } = req.body;
        const conv = await Conversation.findOne({
            _id: req.params.id,
            teamId: req.teamId,
            type: "group",
        });
        if (!conv) return res.status(404).json({ message: "Group not found" });
        if (!isGroupAdmin(conv, req.user)) {
            return res.status(403).json({ message: "Only group admins can add members" });
        }

        const validUsers = await User.find({
            _id: { $in: memberIds },
            teamId: req.teamId,
            status: { $ne: "suspended" },
        }).select("_id name");

        const existingIds = new Set(conv.participants.map((p) => String(p.user)));
        const newlyAdded = [];
        for (const u of validUsers) {
            if (!existingIds.has(String(u._id))) {
                conv.participants.push({ user: u._id, role: "member" });
                newlyAdded.push(u);
            }
        }

        if (newlyAdded.length > 0) {
            conv.activityHistory.unshift({
                actor: req.user._id,
                action: `added ${newlyAdded.map((u) => u.name).join(", ")}`,
            });
            await conv.save();
        }

        const populated = await Conversation.findById(conv._id)
            .populate("participants.user", "name email profileImageUrl role designation lastSeen status")
            .lean();

        const io = req.app.get("io");
        if (io && newlyAdded.length > 0) {
            for (const u of newlyAdded) {
                io.in(`user:${u._id}`).socketsJoin(`conv:${conv._id}`);
                io.to(`user:${u._id}`).emit("group:created", populated);
            }
            io.to(`conv:${conv._id}`).emit("group:member-added", {
                conversationId: String(conv._id),
                addedUsers: newlyAdded,
                group: populated,
            });
        }

        await createBulkNotifications({
            io,
            teamId: req.teamId,
            recipients: newlyAdded.map((u) => u._id),
            sender: req.user._id,
            category: "messaging",
            type: "group_added",
            title: `Added to "${conv.name}"`,
            description: `${req.user.name} added you to ${conv.name}.`,
            relatedEntity: { kind: "conversation", id: String(conv._id), link: `/messaging?c=${conv._id}` },
        });

        res.status(200).json({ group: populated });
    } catch (error) {
        res.status(500).json({ message: "Failed to add members", error: error.message });
    }
};

// DELETE /api/messaging/groups/:id/members/:userId
exports.removeGroupMember = async (req, res) => {
    try {
        const { id, userId: targetUserId } = req.params;
        const conv = await Conversation.findOne({
            _id: id,
            teamId: req.teamId,
            type: "group",
        });
        if (!conv) return res.status(404).json({ message: "Group not found" });

        const isSelfLeave = String(targetUserId) === String(req.user._id);
        if (!isSelfLeave && !isGroupAdmin(conv, req.user)) {
            return res.status(403).json({ message: "Only group admins can remove members" });
        }
        if (String(targetUserId) === String(conv.createdBy)) {
            return res.status(400).json({ message: "Transfer group ownership before removing the creator" });
        }

        conv.participants = conv.participants.filter((p) => String(p.user) !== String(targetUserId));
        conv.admins = conv.admins.filter((a) => String(a) !== String(targetUserId));
        conv.activityHistory.unshift({
            actor: req.user._id,
            action: isSelfLeave ? "left the group" : "removed a member",
        });
        await conv.save();

        const io = req.app.get("io");
        if (io) {
            io.in(`user:${targetUserId}`).socketsLeave(`conv:${conv._id}`);
            io.to(`user:${targetUserId}`).emit("group:member-removed", {
                conversationId: String(conv._id),
                userId: targetUserId,
            });
            io.to(`conv:${conv._id}`).emit("group:member-removed", {
                conversationId: String(conv._id),
                userId: targetUserId,
            });
        }

        res.status(200).json({ message: "Member removed" });
    } catch (error) {
        res.status(500).json({ message: "Failed to remove member", error: error.message });
    }
};

// GET /api/messaging/conversations/:id/messages
exports.getMessages = async (req, res) => {
    try {
        const { id } = req.params;
        const { before, limit = 30, q = "", sender = "", hasAttachment = "", from = "", to = "" } = req.query;

        const conv = await Conversation.findOne({
            _id: id,
            teamId: req.teamId,
            "participants.user": req.user._id,
        }).lean();

        if (!conv) {
            return res.status(403).json({ message: "Access denied to this conversation" });
        }

        const filter = {
            teamId: req.teamId,
            conversationId: id,
        };

        // Respect local clear history timestamp
        const clearedEntry = (conv.clearedAtBy || []).find((c) => String(c.user) === String(req.user._id));
        if (clearedEntry?.clearedAt) {
            filter.createdAt = { $gt: clearedEntry.clearedAt };
        }

        if (before && mongoose.isValidObjectId(before)) {
            filter._id = { $lt: new mongoose.Types.ObjectId(before) };
        }
        if (q.trim()) {
            filter.content = { $regex: q.trim(), $options: "i" };
        }
        if (sender && mongoose.isValidObjectId(sender)) {
            filter.sender = sender;
        }
        if (hasAttachment === "true") {
            filter["attachments.0"] = { $exists: true };
        }
        if (from || to) {
            filter.createdAt = {
                ...(filter.createdAt || {}),
                ...(from ? { $gte: new Date(from) } : {}),
                ...(to ? { $lte: new Date(to) } : {}),
            };
        }

        const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);
        const messages = await Message.find(filter)
            .populate("sender", "name email profileImageUrl role")
            .populate({ path: "replyTo", populate: { path: "sender", select: "name profileImageUrl" } })
            .sort({ _id: -1 })
            .limit(safeLimit + 1)
            .lean();

        const hasMore = messages.length > safeLimit;
        const sliced = hasMore ? messages.slice(0, safeLimit) : messages;
        sliced.reverse();

        res.status(200).json({ messages: sliced, hasMore });
    } catch (error) {
        res.status(500).json({ message: "Failed to load messages", error: error.message });
    }
};

// POST /api/messaging/conversations/:id/messages
exports.sendMessageRest = async (req, res) => {
    try {
        const { id } = req.params;
        const { content = "", messageType = "text", attachments = [], replyTo = null, mentions = [], forwardedFrom = null, clientMessageId = null } = req.body;

        const conv = await Conversation.findOne({
            _id: id,
            teamId: req.teamId,
            "participants.user": req.user._id,
        });
        if (!conv) {
            return res.status(403).json({ message: "Access denied to this conversation" });
        }

        if (conv.type === "group" && conv.announcementOnly && !isGroupAdmin(conv, req.user)) {
            return res.status(403).json({ message: "Only group admins can post in announcement mode" });
        }

        if (!content.trim() && (!attachments || attachments.length === 0)) {
            return res.status(400).json({ message: "Message content or attachment is required" });
        }

        if (clientMessageId) {
            const existing = await Message.findOne({ conversationId: id, clientMessageId })
                .populate("sender", "name email profileImageUrl role")
                .populate({ path: "replyTo", populate: { path: "sender", select: "name profileImageUrl" } });
            if (existing) {
                return res.status(200).json({ message: existing });
            }
        }

        const msg = await Message.create({
            teamId: req.teamId,
            conversationId: id,
            sender: req.user._id,
            messageType: attachments.length > 0 && messageType === "text"
                ? (attachments[0].fileType === "image" ? "image" : "file")
                : messageType,
            content: content.trim(),
            text: content.trim(),
            attachments,
            replyTo: replyTo || null,
            forwardedFrom: forwardedFrom || undefined,
            mentions: Array.isArray(mentions) ? mentions : [],
            deliveredTo: [{ user: req.user._id, at: new Date() }],
            readBy: [{ user: req.user._id, at: new Date() }],
            clientMessageId: clientMessageId || null,
        });

        conv.lastMessage = {
            messageId: msg._id,
            content: content.trim() || (attachments[0]?.name ? `Attachment: ${attachments[0].name}` : "Attachment"),
            sender: req.user._id,
            messageType: msg.messageType,
            createdAt: msg.createdAt,
        };
        await conv.save();

        const populated = await Message.findById(msg._id)
            .populate("sender", "name email profileImageUrl role")
            .populate({ path: "replyTo", populate: { path: "sender", select: "name profileImageUrl" } })
            .lean();

        const io = req.app.get("io");
        if (io) {
            io.to(`conv:${id}`).emit("message:new", populated);
            for (const p of conv.participants || []) {
                const pid = String(p.user?._id || p.user);
                if (pid !== String(req.user._id)) {
                    io.to(`user:${pid}`).emit("messaging:new-unread", {
                        conversationId: String(id),
                        senderId: String(req.user._id),
                    });
                }
            }
        }

        res.status(201).json({ message: populated });
    } catch (error) {
        res.status(500).json({ message: "Failed to send message", error: error.message });
    }
};

// POST /api/messaging/upload
exports.uploadChatAttachment = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: "No file uploaded" });
        }

        if (!ALLOWED_MIME_TYPES.has(req.file.mimetype)) {
            return res.status(400).json({ message: "Unsupported or unsafe file type" });
        }

        if (!validateFileMagicBytes(req.file.buffer, req.file.mimetype)) {
            return res.status(400).json({ message: "File signature does not match declared MIME type" });
        }

        const uploaded = await imagekit.upload({
            file: req.file.buffer,
            fileName: `${Date.now()}-${req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`,
            folder: `/collab-flow-chat/${req.teamId}`,
        });

        const fileType = req.file.mimetype.startsWith("image/")
            ? "image"
            : req.file.mimetype === "application/pdf"
                ? "pdf"
                : "document";

        res.status(201).json({
            attachment: {
                url: uploaded.url,
                fileId: uploaded.fileId,
                name: req.file.originalname,
                mimeType: req.file.mimetype,
                size: req.file.size,
                fileType,
            },
        });
    } catch (error) {
        res.status(500).json({ message: "Attachment upload failed", error: error.message });
    }
};

// PATCH /api/messaging/messages/:id
exports.editMessage = async (req, res) => {
    try {
        const { content } = req.body;
        if (!content || !content.trim()) {
            return res.status(400).json({ message: "Updated content is required" });
        }

        const msg = await Message.findOne({ _id: req.params.id, teamId: req.teamId, deletedAt: null });
        if (!msg) return res.status(404).json({ message: "Message not found" });
        if (String(msg.sender) !== String(req.user._id)) {
            return res.status(403).json({ message: "You can only edit your own messages" });
        }

        msg.editHistory.push({ content: msg.content, editedAt: new Date() });
        msg.content = content.trim();
        msg.text = content.trim();
        msg.editedAt = new Date();
        await msg.save();

        // Update conversation lastMessage preview if this is the latest message
        const conv = await Conversation.findOne({ _id: msg.conversationId, teamId: req.teamId });
        let isLatestMessage = false;
        if (conv && String(conv.lastMessage?.messageId || "") === String(msg._id)) {
            conv.lastMessage.content = msg.content;
            await conv.save();
            isLatestMessage = true;
        }

        const populated = await Message.findById(msg._id)
            .populate("sender", "name email profileImageUrl role")
            .populate({ path: "replyTo", populate: { path: "sender", select: "name profileImageUrl" } })
            .lean();

        const io = req.app.get("io");
        if (io) {
            io.to(`conv:${msg.conversationId}`).emit("message:edit", {
                ...populated,
                isLatestMessage,
            });
        }

        res.status(200).json({ message: { ...populated, isLatestMessage } });
    } catch (error) {
        res.status(500).json({ message: "Failed to edit message", error: error.message });
    }
};

// DELETE /api/messaging/messages/:id
exports.deleteMessage = async (req, res) => {
    try {
        const msg = await Message.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!msg) return res.status(404).json({ message: "Message not found" });

        const conv = await Conversation.findOne({ _id: msg.conversationId, teamId: req.teamId });
        const canDelete =
            String(msg.sender) === String(req.user._id) ||
            (conv && isGroupAdmin(conv, req.user));

        if (!canDelete) {
            return res.status(403).json({ message: "Not authorized to delete this message" });
        }

        msg.deletedAt = new Date();
        msg.deletedBy = req.user._id;
        msg.content = "This message was deleted";
        msg.text = "This message was deleted";
        msg.attachments = [];
        await msg.save();

        const io = req.app.get("io");
        if (io) {
            io.to(`conv:${msg.conversationId}`).emit("message:delete", {
                messageId: String(msg._id),
                conversationId: String(msg.conversationId),
                deletedAt: msg.deletedAt,
            });
        }

        res.status(200).json({ message: "Message deleted" });
    } catch (error) {
        res.status(500).json({ message: "Failed to delete message", error: error.message });
    }
};

// POST /api/messaging/messages/:id/reactions
exports.toggleReaction = async (req, res) => {
    try {
        const { emoji } = req.body;
        if (!emoji) return res.status(400).json({ message: "Emoji is required" });

        const msg = await Message.findOne({ _id: req.params.id, teamId: req.teamId, deletedAt: null });
        if (!msg) return res.status(404).json({ message: "Message not found" });

        const conv = await Conversation.findOne({
            _id: msg.conversationId,
            teamId: req.teamId,
            "participants.user": req.user._id,
        });
        if (!conv) return res.status(403).json({ message: "Access denied" });

        const existing = msg.reactions.find((r) => r.emoji === emoji);
        const uid = String(req.user._id);
        if (existing) {
            const idx = existing.users.findIndex((u) => String(u) === uid);
            if (idx >= 0) {
                existing.users.splice(idx, 1);
                if (existing.users.length === 0) {
                    msg.reactions = msg.reactions.filter((r) => r.emoji !== emoji);
                }
            } else {
                existing.users.push(req.user._id);
            }
        } else {
            msg.reactions.push({ emoji, users: [req.user._id] });
        }

        await msg.save();

        const io = req.app.get("io");
        if (io) {
            io.to(`conv:${msg.conversationId}`).emit("message:reaction", {
                messageId: String(msg._id),
                conversationId: String(msg.conversationId),
                reactions: msg.reactions,
            });
        }

        res.status(200).json({ reactions: msg.reactions });
    } catch (error) {
        res.status(500).json({ message: "Failed to update reaction", error: error.message });
    }
};

// POST /api/messaging/messages/:id/pin
exports.togglePinMessage = async (req, res) => {
    try {
        const msg = await Message.findOne({ _id: req.params.id, teamId: req.teamId, deletedAt: null });
        if (!msg) return res.status(404).json({ message: "Message not found" });

        const conv = await Conversation.findOne({
            _id: msg.conversationId,
            teamId: req.teamId,
            "participants.user": req.user._id,
        });
        if (!conv) return res.status(403).json({ message: "Access denied" });

        if (conv.type === "group" && !isGroupAdmin(conv, req.user)) {
            return res.status(403).json({ message: "Only group admins can pin messages" });
        }

        const exists = conv.pinnedMessages.some((id) => String(id) === String(msg._id));
        if (exists) {
            conv.pinnedMessages = conv.pinnedMessages.filter((id) => String(id) !== String(msg._id));
        } else {
            conv.pinnedMessages.unshift(msg._id);
        }
        await conv.save();

        res.status(200).json({ pinned: !exists, pinnedMessages: conv.pinnedMessages });
    } catch (error) {
        res.status(500).json({ message: "Failed to pin message", error: error.message });
    }
};

// POST /api/messaging/messages/:id/bookmark
exports.toggleBookmark = async (req, res) => {
    try {
        const msg = await Message.findOne({ _id: req.params.id, teamId: req.teamId, deletedAt: null });
        if (!msg) return res.status(404).json({ message: "Message not found" });

        const uid = String(req.user._id);
        const exists = msg.bookmarkedBy.some((id) => String(id) === uid);
        if (exists) {
            msg.bookmarkedBy = msg.bookmarkedBy.filter((id) => String(id) !== uid);
        } else {
            msg.bookmarkedBy.push(req.user._id);
        }
        await msg.save();
        res.status(200).json({ bookmarked: !exists });
    } catch (error) {
        res.status(500).json({ message: "Failed to bookmark message", error: error.message });
    }
};

// GET /api/messaging/bookmarks
exports.getBookmarks = async (req, res) => {
    try {
        const bookmarks = await Message.find({
            teamId: req.teamId,
            bookmarkedBy: req.user._id,
            deletedAt: null,
        })
            .populate("sender", "name profileImageUrl")
            .populate("conversationId", "name type")
            .sort({ createdAt: -1 })
            .limit(50)
            .lean();
        res.status(200).json({ bookmarks });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch bookmarks", error: error.message });
    }
};

// PATCH /api/messaging/conversations/:id/read
exports.markConversationRead = async (req, res) => {
    try {
        const conv = await Conversation.findOne({
            _id: req.params.id,
            teamId: req.teamId,
            "participants.user": req.user._id,
        }).select("_id");
        if (!conv) return res.status(403).json({ message: "Access denied" });

        const now = new Date();
        await Message.updateMany(
            { conversationId: conv._id, teamId: req.teamId, "readBy.user": { $ne: req.user._id } },
            { $push: { readBy: { user: req.user._id, at: now } } }
        );

        const io = req.app.get("io");
        if (io) {
            io.to(`conv:${conv._id}`).emit("message:read", {
                conversationId: String(conv._id),
                userId: String(req.user._id),
                readAt: now,
            });
            io.to(`user:${req.user._id}`).emit("messaging:conversation-read", {
                conversationId: String(conv._id),
            });
        }

        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to mark read", error: error.message });
    }
};

// PATCH /api/messaging/conversations/:id/mute
exports.toggleMute = async (req, res) => {
    try {
        const conv = await Conversation.findOne({
            _id: req.params.id,
            teamId: req.teamId,
            "participants.user": req.user._id,
        });
        if (!conv) return res.status(403).json({ message: "Access denied" });

        const uid = String(req.user._id);
        const isMuted = conv.mutedBy.some((id) => String(id) === uid);
        if (isMuted) {
            conv.mutedBy = conv.mutedBy.filter((id) => String(id) !== uid);
        } else {
            conv.mutedBy.push(req.user._id);
        }
        await conv.save();
        res.status(200).json({ muted: !isMuted });
    } catch (error) {
        res.status(500).json({ message: "Failed to toggle mute", error: error.message });
    }
};

// PATCH /api/messaging/conversations/:id/archive
exports.toggleArchive = async (req, res) => {
    try {
        const conv = await Conversation.findOne({
            _id: req.params.id,
            teamId: req.teamId,
            "participants.user": req.user._id,
        });
        if (!conv) return res.status(403).json({ message: "Access denied" });

        const uid = String(req.user._id);
        const isArchived = conv.archivedBy.some((id) => String(id) === uid);
        if (isArchived) {
            conv.archivedBy = conv.archivedBy.filter((id) => String(id) !== uid);
        } else {
            conv.archivedBy.push(req.user._id);
        }
        await conv.save();
        res.status(200).json({ archived: !isArchived });
    } catch (error) {
        res.status(500).json({ message: "Failed to toggle archive", error: error.message });
    }
};

// POST /api/messaging/conversations/:id/clear
exports.clearConversationView = async (req, res) => {
    try {
        const conv = await Conversation.findOne({
            _id: req.params.id,
            teamId: req.teamId,
            "participants.user": req.user._id,
        });
        if (!conv) return res.status(403).json({ message: "Access denied" });

        const uid = String(req.user._id);
        const idx = conv.clearedAtBy.findIndex((c) => String(c.user) === uid);
        if (idx >= 0) {
            conv.clearedAtBy[idx].clearedAt = new Date();
        } else {
            conv.clearedAtBy.push({ user: req.user._id, clearedAt: new Date() });
        }
        await conv.save();
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to clear conversation", error: error.message });
    }
};
