const express = require("express");
const router = express.Router();
const { protect, adminOnly } = require("../middlewares/auth.middleware.js");
const { requireTeam } = require("../middlewares/team.middleware.js");
const ctrl = require("../controllers/workspace.controller.js");
const dashboardCtrl = require("../controllers/dashboard.controller.js");

router.use(protect, requireTeam);

// Dashboards
router.get("/dashboard/admin", adminOnly, dashboardCtrl.getAdminDashboard);
router.get("/dashboard/user", dashboardCtrl.getUserDashboard);
router.patch("/dashboard/preferences", dashboardCtrl.updateDashboardPreferences);

// Announcements
router.get("/announcements", ctrl.getAnnouncements);
router.post("/announcements", adminOnly, ctrl.createAnnouncement);
router.patch("/announcements/:id", adminOnly, ctrl.updateAnnouncement);
router.delete("/announcements/:id", adminOnly, ctrl.deleteAnnouncement);
router.post("/announcements/:id/read", ctrl.markAnnouncementRead);
router.post("/announcements/:id/acknowledge", ctrl.acknowledgeAnnouncement);
router.post("/announcements/:id/react", ctrl.reactAnnouncement);
router.post("/announcements/:id/comments", ctrl.addAnnouncementComment);

// Activity feed
router.get("/activity", ctrl.getActivityFeed);
router.post("/activity/read", ctrl.markActivityRead);
router.get("/unread-counts", ctrl.getWorkspaceUnreadCounts);

// Audit logs (admin only)
router.get("/audit-logs", adminOnly, ctrl.getAuditLogs);

// Global search
router.get("/search", ctrl.globalSearch);

// Personal preferences
router.patch("/preferences", ctrl.updateMyPreferences);

module.exports = router;
