const Notification = require("../models/notification.model.js");

// GET /api/notifications?category=&unreadOnly=
exports.getNotifications = async (req, res) => {
    try {
        const { category = "", unreadOnly = "", limit = 30, page = 1 } = req.query;
        const filter = {
            teamId: req.teamId,
            recipient: req.user._id,
        };
        if (category && category !== "all") {
            filter.category = category;
        }
        if (unreadOnly === "true") {
            filter.readAt = null;
        }

        const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);
        const safePage = Math.max(parseInt(page, 10) || 1, 1);

        const [notifications, total, unreadCount] = await Promise.all([
            Notification.find(filter)
                .populate("sender", "name profileImageUrl")
                .sort({ createdAt: -1 })
                .skip((safePage - 1) * safeLimit)
                .limit(safeLimit)
                .lean(),
            Notification.countDocuments(filter),
            Notification.countDocuments({ teamId: req.teamId, recipient: req.user._id, readAt: null }),
        ]);

        res.status(200).json({ notifications, total, unreadCount });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch notifications", error: error.message });
    }
};

// GET /api/notifications/unread-count
exports.getUnreadCount = async (req, res) => {
    try {
        const unreadCount = await Notification.countDocuments({
            teamId: req.teamId,
            recipient: req.user._id,
            readAt: null,
        });
        res.status(200).json({ unreadCount });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch unread count", error: error.message });
    }
};

// PATCH /api/notifications/:id/read
exports.markAsRead = async (req, res) => {
    try {
        const notification = await Notification.findOneAndUpdate(
            { _id: req.params.id, teamId: req.teamId, recipient: req.user._id },
            { $set: { readAt: new Date() } },
            { new: true }
        );
        if (!notification) {
            return res.status(404).json({ message: "Notification not found" });
        }

        const unreadCount = await Notification.countDocuments({
            teamId: req.teamId,
            recipient: req.user._id,
            readAt: null,
        });

        const io = req.app.get("io");
        if (io) {
            io.to(`user:${req.user._id}`).emit("notification:read", {
                id: String(notification._id),
                unreadCount,
            });
        }

        res.status(200).json({ notification, unreadCount });
    } catch (error) {
        res.status(500).json({ message: "Failed to mark notification read", error: error.message });
    }
};

// PATCH /api/notifications/read-all
exports.markAllAsRead = async (req, res) => {
    try {
        await Notification.updateMany(
            { teamId: req.teamId, recipient: req.user._id, readAt: null },
            { $set: { readAt: new Date() } }
        );

        const io = req.app.get("io");
        if (io) {
            io.to(`user:${req.user._id}`).emit("notification:updated", { unreadCount: 0 });
        }

        res.status(200).json({ ok: true, unreadCount: 0 });
    } catch (error) {
        res.status(500).json({ message: "Failed to mark all notifications read", error: error.message });
    }
};

// DELETE /api/notifications/:id
exports.deleteNotification = async (req, res) => {
    try {
        const deleted = await Notification.findOneAndDelete({
            _id: req.params.id,
            teamId: req.teamId,
            recipient: req.user._id,
        });
        if (!deleted) {
            return res.status(404).json({ message: "Notification not found" });
        }
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to delete notification", error: error.message });
    }
};
