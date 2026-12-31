/**
 * Lightweight in-memory sliding-window rate limiter (zero external dependencies).
 * Intended for single-instance Render deployments to protect auth endpoints.
 */
const createRateLimiter = ({ windowMs = 15 * 60 * 1000, max = 30, message = "Too many requests, please try again later." } = {}) => {
    const hits = new Map();

    // Periodic cleanup to prevent unbounded memory growth
    const cleanup = setInterval(() => {
        const cutoff = Date.now() - windowMs;
        for (const [key, timestamps] of hits.entries()) {
            const recent = timestamps.filter((t) => t > cutoff);
            if (recent.length === 0) hits.delete(key);
            else hits.set(key, recent);
        }
    }, Math.min(windowMs, 5 * 60 * 1000));
    cleanup.unref?.();

    return (req, res, next) => {
        if (process.env.NODE_ENV === "test") return next();
        const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "unknown";
        const key = `${ip}:${req.path}`;
        const now = Date.now();
        const cutoff = now - windowMs;
        const recent = (hits.get(key) || []).filter((t) => t > cutoff);

        if (recent.length >= max) {
            return res.status(429).json({ message });
        }

        recent.push(now);
        hits.set(key, recent);
        next();
    };
};

module.exports = { createRateLimiter };
