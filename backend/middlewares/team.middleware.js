const { resolveOrCreateTeamForUser } = require("../utils/teamHelper.js");

/**
 * Centralized team authorization middleware.
 * Ensures the authenticated user is active, belongs to a verified team,
 * and attaches req.teamId and req.teamCode from the DB user (never from client input).
 */
const requireTeam = async (req, res, next) => {
    try {
        if (!req.user) {
            return res.status(401).json({ message: "Not authorized" });
        }

        if (req.user.status === "suspended") {
            return res.status(403).json({
                message: "Your team access has been suspended. Contact your team administrator.",
                code: "ACCOUNT_SUSPENDED",
            });
        }

        if (!req.user.teamId && req.user.teamCode) {
            await resolveOrCreateTeamForUser(req.user);
        }

        if (!req.user.teamId) {
            return res.status(403).json({
                message: "No verified team associated with this account",
                code: "NO_TEAM",
            });
        }

        req.teamId = req.user.teamId;
        req.teamCode = req.user.teamCode;
        next();
    } catch (error) {
        return res.status(500).json({ message: "Team authorization failed", error: error.message });
    }
};

/**
 * Build a team-scoped MongoDB filter using the authenticated user's teamId.
 */
const teamScopeFilter = (req, extra = {}) => ({
    teamId: req.teamId,
    ...extra,
});

/**
 * Verify a document belongs to the authenticated user's team.
 */
const isSameTeam = (doc, req) => {
    if (!doc || !req.teamId) return false;
    if (doc.teamId) {
        return String(doc.teamId) === String(req.teamId);
    }
    if (doc.teamCode && req.teamCode) {
        return doc.teamCode === req.teamCode;
    }
    return false;
};

module.exports = { requireTeam, teamScopeFilter, isSameTeam };
