const express = require("express");
const router = express.Router();
const { protect, adminOnly } = require("../middlewares/auth.middleware.js");
const { requireTeam } = require("../middlewares/team.middleware.js");
const ctrl = require("../controllers/meeting.controller.js");

router.use(protect, requireTeam);

router.post("/check-conflicts", adminOnly, ctrl.checkConflicts);
router.get("/unread-count", ctrl.getUnreadMeetingsCount);
router.post("/mark-all-read", ctrl.markAllMeetingsRead);
router.post("/:id/read", ctrl.markMeetingRead);
router.post("/", adminOnly, ctrl.createMeeting);
router.get("/", ctrl.getMeetings);
router.get("/:id", ctrl.getMeetingById);
router.get("/:id/ics", ctrl.downloadIcs);
router.patch("/:id", ctrl.updateMeeting);
router.delete("/:id", ctrl.deleteMeeting);
router.post("/:id/rsvp", ctrl.rsvpMeeting);
router.post("/:id/token", ctrl.joinMeeting);
router.post("/:id/join", ctrl.joinMeeting);
router.post("/:id/attendance", ctrl.recordAttendance);
router.post("/:id/leave", ctrl.leaveMeeting);
router.post("/:id/end", ctrl.endMeeting);
router.post("/:id/lock", ctrl.toggleLockMeeting);
router.post("/:id/mute-participant", ctrl.muteParticipant);
router.post("/:id/remove-participant", ctrl.removeParticipant);
router.get("/:id/chat", ctrl.getMeetingChat);
router.post("/:id/chat", ctrl.sendMeetingChat);
router.post("/:id/action-items/:itemId/to-task", adminOnly, ctrl.convertActionItemToTask);

module.exports = router;
