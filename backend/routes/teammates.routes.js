const express = require("express");
const router = express.Router();
const { protect, adminOnly } = require("../middlewares/auth.middleware.js");
const { requireTeam } = require("../middlewares/team.middleware.js");
const ctrl = require("../controllers/teammates.controller.js");

router.use(protect, requireTeam);

router.get("/teammates", ctrl.getTeammates);
router.get("/teammates/:userId", ctrl.getTeammateProfile);
router.patch("/teammates/:userId/role", adminOnly, ctrl.updateMemberRole);
router.patch("/teammates/:userId/status", adminOnly, ctrl.updateMemberStatus);
router.delete("/teammates/:userId", adminOnly, ctrl.removeTeammate);

module.exports = router;
