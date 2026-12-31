const express = require("express");
const router = express.Router();
const { protect } = require("../middlewares/auth.middleware.js");
const { requireTeam } = require("../middlewares/team.middleware.js");
const ctrl = require("../controllers/notification.controller.js");

router.use(protect, requireTeam);

router.get("/", ctrl.getNotifications);
router.get("/unread-count", ctrl.getUnreadCount);
router.patch("/read-all", ctrl.markAllAsRead);
router.patch("/:id/read", ctrl.markAsRead);
router.delete("/:id", ctrl.deleteNotification);

module.exports = router;
