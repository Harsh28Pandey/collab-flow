const jwt = require("jsonwebtoken");
const User = require("../models/user.model.js");

//* middleware to protect routes
const protect = async (req, res, next) => {
    try {
        let token = req.headers.authorization;

        if (token && token.startsWith("Bearer")) {
            token = token.split(" ")[1];  //* extract token
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const user = await User.findById(decoded.id).select("-password");
            if (!user) {
                return res.status(401).json({ message: "Not authorized, user not found" });
            }
            if (decoded.tv !== undefined && decoded.tv !== (user.tokenVersion || 0)) {
                return res.status(401).json({ message: "Session expired. Please log in again." });
            }
            if (user.status === "suspended") {
                return res.status(403).json({ message: "Your team access has been suspended." });
            }
            req.user = user;
            next();
        } else {
            res.status(401).json({
                message: "Not authorized, no token"
            })
        }
    } catch (error) {
        res.status(401).json({
            message: "Token failed",
            error: error.message
        })
    }
};

//* middleware for Admin-only access
const adminOnly = (req, res, next) => {
    if (req.user && req.user.role === "admin") {
        next();
    } else {
        res.status(403).json({
            message: "Access denied, admin only"
        });
    }
};

module.exports = { protect, adminOnly };