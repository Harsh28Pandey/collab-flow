const { buildAdminInsights, buildUserInsights } = require("../utils/insightsEngine.js");

const parseRange = (rangeParam) => {
    if (rangeParam === "all") return null;
    const n = parseInt(rangeParam, 10);
    if ([7, 30, 90].includes(n)) return n;
    return 30; // default
};

exports.getAdminInsights = async (req, res) => {
    try {
        const teamCode = req.user.teamCode;
        if (!teamCode) {
            return res.status(400).json({ message: "No team associated with this account" });
        }

        const rangeDays = parseRange(req.query.range);
        const data = await buildAdminInsights(teamCode, rangeDays);

        return res.status(200).json({
            teamName: req.user.teamName || null,
            teamCode,
            ...data,
        });
    } catch (error) {
        console.error("Admin insights error:", error);
        return res.status(500).json({ message: "Failed to build insights", error: error.message });
    }
};

exports.getMyInsights = async (req, res) => {
    try {
        const teamCode = req.user.teamCode;
        if (!teamCode) {
            return res.status(400).json({ message: "No team associated with this account" });
        }

        const rangeDays = parseRange(req.query.range);
        const data = await buildUserInsights(teamCode, req.user._id, rangeDays);

        return res.status(200).json(data);
    } catch (error) {
        console.error("User insights error:", error);
        return res.status(500).json({ message: "Failed to build insights", error: error.message });
    }
};