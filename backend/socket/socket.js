const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const User = require("../models/user.model.js");
const Conversation = require("../models/conversation.model.js");
const Message = require("../models/message.model.js");
const Meeting = require("../models/meeting.model.js");
const { resolveOrCreateTeamForUser } = require("../utils/teamHelper.js");
const { createBulkNotifications } = require("../services/notificationService.js");

// In-memory presence tracking: userId -> Set<socketId>, teamId -> Set<userId>
const userSockets = new Map();
const teamOnlineUsers = new Map();

function getOnlineUsersForTeam(teamId) {
    const set = teamOnlineUsers.get(String(teamId));
    return set ? Array.from(set) : [];
}

function initSocket(server, allowedOrigins = []) {
    const io = new Server(server, {
        cors: {
            origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin)),
            credentials: true,
            methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
        },
        maxHttpBufferSize: 1e6, // 1 MB max socket payload
        pingTimeout: 60000,
        pingInterval: 25000,
    });

    // JWT authentication middleware for every socket connection
    io.use(async (socket, next) => {
        try {
            const rawToken =
                socket.handshake.auth?.token ||
                (socket.handshake.headers?.authorization || "").replace(/^Bearer\s+/i, "");

            if (!rawToken) {
                return next(new Error("Authentication token required"));
            }

            const decoded = jwt.verify(rawToken, process.env.JWT_SECRET);
            const user = await User.findById(decoded.id).select("-password");
            if (!user) {
                return next(new Error("User not found"));
            }
            if (decoded.tv !== undefined && decoded.tv !== (user.tokenVersion || 0)) {
                return next(new Error("Session expired"));
            }
            if (user.status === "suspended") {
                return next(new Error("Account suspended"));
            }

            if (!user.teamId && user.teamCode) {
                await resolveOrCreateTeamForUser(user);
            }
            if (!user.teamId) {
                return next(new Error("No verified team associated"));
            }

            socket.user = user;
            socket.userId = String(user._id);
            socket.teamId = String(user.teamId);
            next();
        } catch (err) {
            next(new Error("Unauthorized socket connection"));
        }
    });

    io.on("connection", async (socket) => {
        const { userId, teamId } = socket;

        // Join personal & team rooms
        socket.join(`user:${userId}`);
        socket.join(`team:${teamId}`);

        // Auto-join authorized conversation rooms for this team
        try {
            const conversations = await Conversation.find({
                teamId,
                "participants.user": userId,
                isArchived: { $ne: true },
            }).select("_id");

            for (const conv of conversations) {
                socket.join(`conv:${conv._id}`);
            }
        } catch (err) {
            console.warn("Socket conversation room join warning:", err.message);
        }

        // Update presence maps
        if (!userSockets.has(userId)) {
            userSockets.set(userId, new Set());
        }
        const wasOffline = userSockets.get(userId).size === 0;
        userSockets.get(userId).add(socket.id);

        if (!teamOnlineUsers.has(teamId)) {
            teamOnlineUsers.set(teamId, new Set());
        }
        teamOnlineUsers.get(teamId).add(userId);

        if (wasOffline) {
            io.to(`team:${teamId}`).emit("user:online", { userId, teamId });
        }

        // Send current team presence list to the newly connected socket
        socket.emit("presence:sync", {
            teamId,
            onlineUsers: getOnlineUsersForTeam(teamId),
        });

        socket.on("presence:sync", () => {
            socket.emit("presence:sync", {
                teamId,
                onlineUsers: getOnlineUsersForTeam(teamId),
            });
        });

        // Explicitly join a conversation room (with strict team + membership check)
        socket.on("conversation:join", async (conversationId, ack) => {
            try {
                if (!conversationId) return ack?.({ ok: false, error: "Conversation ID required" });
                const conv = await Conversation.findOne({
                    _id: conversationId,
                    teamId,
                    "participants.user": userId,
                }).select("_id");

                if (!conv) {
                    return ack?.({ ok: false, error: "Unauthorized conversation" });
                }
                socket.join(`conv:${conv._id}`);
                ack?.({ ok: true });
            } catch (err) {
                ack?.({ ok: false, error: "Failed to join conversation" });
            }
        });

        socket.on("conversation:leave", (conversationId) => {
            if (conversationId) {
                socket.leave(`conv:${conversationId}`);
            }
        });

        // Real-time typing indicators
        socket.on("typing:start", async ({ conversationId }) => {
            if (!conversationId) return;
            const conv = await Conversation.findOne({
                _id: conversationId,
                teamId,
                "participants.user": userId,
            }).select("_id");
            if (!conv) return;
            socket.to(`conv:${conversationId}`).emit("typing:start", {
                conversationId,
                userId,
                userName: socket.user.name,
            });
        });

        socket.on("typing:stop", async ({ conversationId }) => {
            if (!conversationId) return;
            socket.to(`conv:${conversationId}`).emit("typing:stop", {
                conversationId,
                userId,
            });
        });

        // Real-time message send with MongoDB persistence & acknowledgement
        socket.on("message:send", async (payload, ack) => {
            try {
                const { conversationId, content = "", messageType = "text", attachments = [], replyTo = null, mentions = [], clientMessageId = null } = payload || {};
                if (!conversationId) {
                    return ack?.({ ok: false, error: "conversationId is required" });
                }
                if (!content.trim() && (!attachments || attachments.length === 0)) {
                    return ack?.({ ok: false, error: "Message content or attachment is required" });
                }

                const conv = await Conversation.findOne({
                    _id: conversationId,
                    teamId,
                    "participants.user": userId,
                });
                if (!conv) {
                    return ack?.({ ok: false, error: "Access denied to this conversation" });
                }

                if (conv.type === "group" && conv.announcementOnly) {
                    const isGroupAdmin =
                        conv.admins.some((a) => String(a) === userId) ||
                        String(conv.createdBy) === userId ||
                        socket.user.role === "admin";
                    if (!isGroupAdmin) {
                        return ack?.({ ok: false, error: "Only group admins can post in announcement mode" });
                    }
                }

                // Prevent duplicate insertion on retries
                if (clientMessageId) {
                    const existing = await Message.findOne({ conversationId, clientMessageId })
                        .populate("sender", "name email profileImageUrl role")
                        .populate({ path: "replyTo", populate: { path: "sender", select: "name profileImageUrl" } });
                    if (existing) {
                        return ack?.({ ok: true, message: existing });
                    }
                }

                const msg = await Message.create({
                    teamId,
                    conversationId,
                    sender: userId,
                    messageType: attachments.length > 0 && messageType === "text"
                        ? (attachments[0].fileType === "image" ? "image" : "file")
                        : messageType,
                    content: content.trim(),
                    text: content.trim(),
                    attachments,
                    replyTo: replyTo || null,
                    mentions: Array.isArray(mentions) ? mentions : [],
                    deliveredTo: [{ user: userId, at: new Date() }],
                    readBy: [{ user: userId, at: new Date() }],
                    clientMessageId: clientMessageId || null,
                });

                conv.lastMessage = {
                    messageId: msg._id,
                    content: content.trim() || (attachments[0]?.name ? `Attachment: ${attachments[0].name}` : "Attachment"),
                    sender: userId,
                    messageType: msg.messageType,
                    createdAt: msg.createdAt,
                };
                await conv.save();

                const populated = await Message.findById(msg._id)
                    .populate("sender", "name email profileImageUrl role")
                    .populate({ path: "replyTo", populate: { path: "sender", select: "name profileImageUrl" } })
                    .lean();

                io.to(`conv:${conversationId}`).emit("message:new", populated);
                for (const p of conv.participants || []) {
                    const pid = String(p.user?._id || p.user);
                    if (pid !== userId) {
                        io.to(`user:${pid}`).emit("messaging:new-unread", {
                            conversationId: String(conversationId),
                            senderId: userId,
                        });
                    }
                }
                ack?.({ ok: true, message: populated });

                // Send persistent notifications to other participants (who haven't muted)
                const mutedSet = new Set((conv.mutedBy || []).map(String));
                const otherParticipants = conv.participants
                    .map((p) => String(p.user))
                    .filter((pid) => pid !== userId && !mutedSet.has(pid));

                if (otherParticipants.length > 0) {
                    const isGroup = conv.type === "group";
                    await createBulkNotifications({
                        io,
                        teamId,
                        recipients: otherParticipants,
                        sender: userId,
                        category: "messaging",
                        type: isGroup ? "group_message" : "direct_message",
                        title: isGroup ? `${socket.user.name} in ${conv.name}` : `New message from ${socket.user.name}`,
                        description: (content.trim() || "Sent an attachment").slice(0, 140),
                        relatedEntity: {
                            kind: "conversation",
                            id: String(conversationId),
                            link: `/messaging?c=${conversationId}`,
                        },
                        dedupeKey: `msg:${msg._id}`,
                    });
                }
            } catch (err) {
                console.error("Socket message:send error:", err.message);
                ack?.({ ok: false, error: "Failed to send message" });
            }
        });

        socket.on("message:delivered", async ({ messageId, conversationId }) => {
            try {
                if (!messageId || !conversationId) return;
                await Message.updateOne(
                    { _id: messageId, conversationId, teamId, "deliveredTo.user": { $ne: userId } },
                    { $push: { deliveredTo: { user: userId, at: new Date() } } }
                );
                io.to(`conv:${conversationId}`).emit("message:delivered", { messageId, conversationId, userId });
            } catch (err) {
                console.warn("message:delivered error:", err.message);
            }
        });

        socket.on("message:read", async ({ conversationId }) => {
            try {
                if (!conversationId) return;
                const conv = await Conversation.findOne({ _id: conversationId, teamId, "participants.user": userId }).select("_id");
                if (!conv) return;
                const now = new Date();
                await Message.updateMany(
                    { conversationId, teamId, "readBy.user": { $ne: userId } },
                    { $push: { readBy: { user: userId, at: now } } }
                );
                io.to(`conv:${conversationId}`).emit("message:read", { conversationId, userId, readAt: now });
                io.to(`user:${userId}`).emit("messaging:conversation-read", { conversationId: String(conversationId) });
            } catch (err) {
                console.warn("message:read error:", err.message);
            }
        });

        // LiveKit Meeting room coordination (hand raise, reactions, room join)
        socket.on("meeting:join-room", async (meetingId, ack) => {
            try {
                if (!meetingId) return ack?.({ ok: false });
                const mtg = await Meeting.findOne({ _id: meetingId, teamId }).select("organizer visibility participants");
                if (!mtg) return ack?.({ ok: false });
                const allowed =
                    socket.user.role === "admin" ||
                    String(mtg.organizer) === userId ||
                    mtg.visibility === "team" ||
                    mtg.participants.some((p) => String(p.user) === userId);
                if (!allowed) return ack?.({ ok: false });
                socket.join(`meeting:${meetingId}`);
                ack?.({ ok: true });
            } catch {
                ack?.({ ok: false });
            }
        });

        socket.on("meeting:leave-room", (meetingId) => {
            if (meetingId) socket.leave(`meeting:${meetingId}`);
        });

        socket.on("meeting:hand-raise", ({ meetingId, raised }) => {
            if (!meetingId) return;
            io.to(`meeting:${meetingId}`).emit("meeting:hand-raise", {
                meetingId,
                userId,
                userName: socket.user.name,
                raised: !!raised,
            });
        });

        socket.on("meeting:reaction", ({ meetingId, emoji }) => {
            if (!meetingId || !emoji) return;
            io.to(`meeting:${meetingId}`).emit("meeting:reaction", {
                meetingId,
                userId,
                userName: socket.user.name,
                emoji: String(emoji).slice(0, 8),
            });
        });

        socket.on("disconnect", async () => {
            const sockets = userSockets.get(userId);
            if (sockets) {
                sockets.delete(socket.id);
                if (sockets.size === 0) {
                    userSockets.delete(userId);
                    const teamSet = teamOnlineUsers.get(teamId);
                    if (teamSet) {
                        teamSet.delete(userId);
                        if (teamSet.size === 0) teamOnlineUsers.delete(teamId);
                    }
                    const lastSeen = new Date();
                    User.updateOne({ _id: userId }, { $set: { lastSeen } }).catch(() => {});
                    io.to(`team:${teamId}`).emit("user:offline", { userId, teamId, lastSeen });
                }
            }
        });
    });

    return io;
}

module.exports = { initSocket, getOnlineUsersForTeam };
