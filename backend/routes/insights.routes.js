const express = require("express");
const router = express.Router();
const { protect, adminOnly } = require("../middlewares/auth.middleware.js");
const { getAdminInsights, getMyInsights } = require("../controllers/insights.controller.js");

// GET /api/insights/admin?range=7|30|90|all   -> full insights payload (team-scoped)
router.get("/admin", protect, adminOnly, getAdminInsights);

// GET /api/insights/me?range=7|30|90|all           -> logged-in user's OWN insights only
router.get("/me", protect, getMyInsights);

module.exports = router;