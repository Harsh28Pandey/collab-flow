const express = require("express");
const router = express.Router();
const multer = require("multer");
const { protect, adminOnly } = require("../middlewares/auth.middleware.js");
const { requireTeam } = require("../middlewares/team.middleware.js");
const ctrl = require("../controllers/messaging.controller.js");

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB
});

router.use(protect, requireTeam);

router.get("/unread-conversations", ctrl.getUnreadConversations);
router.get("/conversations", ctrl.getConversations);
router.post("/conversations", ctrl.createOrGetDirectConversation);
router.get("/conversations/:id/messages", ctrl.getMessages);
router.post("/conversations/:id/messages", ctrl.sendMessageRest);
router.patch("/conversations/:id/read", ctrl.markConversationRead);
router.patch("/conversations/:id/mute", ctrl.toggleMute);
router.patch("/conversations/:id/archive", ctrl.toggleArchive);
router.post("/conversations/:id/clear", ctrl.clearConversationView);

router.post("/upload", upload.single("file"), ctrl.uploadChatAttachment);

router.patch("/messages/:id", ctrl.editMessage);
router.delete("/messages/:id", ctrl.deleteMessage);
router.post("/messages/:id/reactions", ctrl.toggleReaction);
router.post("/messages/:id/pin", ctrl.togglePinMessage);
router.post("/messages/:id/bookmark", ctrl.toggleBookmark);
router.get("/bookmarks", ctrl.getBookmarks);

router.post("/groups", adminOnly, ctrl.createGroup);
router.get("/groups", ctrl.getGroups);
router.get("/groups/:id", ctrl.getGroupDetails);
router.patch("/groups/:id", ctrl.updateGroup);
router.delete("/groups/:id", ctrl.deleteGroup);
router.post("/groups/:id/members", ctrl.addGroupMembers);
router.delete("/groups/:id/members/:userId", ctrl.removeGroupMember);

module.exports = router;
