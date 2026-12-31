const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const http = require("http");
const crypto = require("crypto");
const cors = require("cors");
const mongoose = require("mongoose");
const connectDB = require("./config/db.js");
const { initSocket } = require("./socket/socket.js");
const { runTeamMigration } = require("./utils/teamHelper.js");
const { startScheduler } = require("./jobs/scheduler.js");

const authRoutes = require("./routes/auth.routes.js");
const userRoutes = require("./routes/user.routes.js");
const taskRoutes = require("./routes/task.routes.js");
const reportRoutes = require("./routes/report.routes.js");
const groupRoutes = require("./routes/group.routes.js");
const messageRoutes = require("./routes/message.routes.js");
const pollRoutes = require("./routes/poll.routes.js");
const fileRoutes = require("./routes/file.routes.js");
const eventRoutes = require("./routes/event.routes.js");
const settingsRoutes = require("./routes/setting.routes.js");
const timesheetRoutes = require("./routes/timesheet.routes.js");
const expenseRoutes = require("./routes/expense.routes.js");
const budgetRoutes = require("./routes/budget.routes.js");
const holidayRoutes = require("./routes/holiday.routes.js");
const projectRoutes = require("./routes/project.routes.js");
const insightsRoutes = require("./routes/insights.routes.js");

// New production modules
const messagingRoutes = require("./routes/messaging.routes.js");
const teammatesRoutes = require("./routes/teammates.routes.js");
const notificationRoutes = require("./routes/notification.routes.js");
const meetingRoutes = require("./routes/meeting.routes.js");
const workspaceRoutes = require("./routes/workspace.routes.js");

const app = express();
const server = http.createServer(app);
app.set("trust proxy", 1);

// Startup environment validation
if (process.env.NODE_ENV !== "test") {
    const missingEnv = ["MONGO_URI", "JWT_SECRET"].filter((k) => !process.env[k]);
    if (missingEnv.length > 0) {
        console.error(`Missing required environment variable(s): ${missingEnv.join(", ")}`);
        process.exit(1);
    }
}

// CORS allowlist
const allowedOrigins = [
    "https://collaspace.netlify.app",
    "http://localhost:5173",
    "http://localhost:5174",
    process.env.CLIENT_URL,
]
    .filter(Boolean)
    .map((o) => o.replace(/\/$/, ""));

const corsOptions = {
    origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin)),
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Correlation-Id"],
};

app.use(cors(corsOptions));
app.options(/(.*)/, cors(corsOptions));
app.use(express.json({ limit: "10mb" }));

// Request correlation ID middleware
app.use((req, res, next) => {
    req.correlationId = req.headers["x-correlation-id"] || crypto.randomUUID();
    res.setHeader("X-Correlation-Id", req.correlationId);
    next();
});

// Initialize Socket.IO with JWT auth & team-scoped rooms
const io = initSocket(server, allowedOrigins);
app.set("io", io);

// Connect to DB, run idempotent team migration, and start background scheduler
connectDB().then(async () => {
    await runTeamMigration();
    if (process.env.NODE_ENV !== "test") {
        startScheduler(io);
    }
});

// Health Check Endpoints (for Render & monitoring)
app.get("/health", (req, res) => {
    res.status(200).json({
        status: "ok",
        uptime: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
    });
});

app.get("/health/ready", (req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    const socketReady = Boolean(io);
    const ready = dbReady && socketReady;
    res.status(ready ? 200 : 503).json({
        status: ready ? "ready" : "not_ready",
        database: dbReady ? "connected" : "disconnected",
        socket: socketReady ? "ready" : "unavailable",
        uptime: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
    });
});

app.get("/api/health", (req, res) => {
    const dbState = mongoose.connection.readyState; // 1 = connected
    const status = dbState === 1 ? "ok" : "degraded";
    res.status(dbState === 1 ? 200 : 503).json({
        status,
        uptime: Math.round(process.uptime()),
        database: dbState === 1 ? "connected" : "disconnected",
        socket: io ? "ready" : "unavailable",
        timestamp: new Date().toISOString(),
    });
});

app.get("/", (req, res) => {
    res.json({ name: "Collab Flow API", status: "running" });
});

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/groups", groupRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/polls", pollRoutes);
app.use("/api/files", fileRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/timesheets", timesheetRoutes);
app.use("/api/expenses", expenseRoutes);
app.use("/api/budgets", budgetRoutes);
app.use("/api/holidays", holidayRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/insights", insightsRoutes);

// New modular routes
app.use("/api/messaging", messagingRoutes);
app.use("/api/team", teammatesRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/meetings", meetingRoutes);
app.use("/api/workspace", workspaceRoutes);

// Centralized error middleware
app.use((err, req, res, next) => {
    console.error(`[${req.correlationId || "no-id"}] Error:`, err.message);
    if (err.name === "MulterError") {
        return res.status(400).json({ message: err.message, correlationId: req.correlationId });
    }
    res.status(err.status || 500).json({
        message: err.message || "Internal server error",
        correlationId: req.correlationId,
    });
});

if (require.main === module) {
    const PORT = process.env.PORT || 8000;
    server.listen(PORT, "0.0.0.0", () => {
        console.log(`Collab Flow server running on port: ${PORT}`);
    });

    const shutdown = async (signal) => {
        console.log(`${signal} received: shutting down gracefully...`);
        server.close(async () => {
            try {
                if (io) io.close();
                if (mongoose.connection.readyState !== 0) {
                    await mongoose.connection.close();
                }
            } catch (err) {
                console.error("Shutdown cleanup error:", err.message);
            } finally {
                process.exit(0);
            }
        });
        setTimeout(() => process.exit(1), 10000).unref();
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("unhandledRejection", (reason) => {
        console.error("Unhandled Promise Rejection:", reason?.message || reason);
    });
    process.on("uncaughtException", (err) => {
        console.error("Uncaught Exception:", err.message);
        shutdown("uncaughtException");
    });
}

module.exports = { app, server, io };
