require("dotenv").config();
const express = require("express");
// const http = require("http");
// const https = require("https");
const cors = require("cors");
// const path = require("path");
const connectDB = require("./config/db.js");

const authRoutes = require('./routes/auth.routes.js');
const userRoutes = require("./routes/user.routes.js");
const taskRoutes = require('./routes/task.routes.js');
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
const collabAiRoutes = require("./routes/collabai.routes.js");
const insightsRoutes = require("./routes/insights.routes.js");

// const { Server } = require("socket.io");
// const Message = require("./models/message.model.js");

const app = express();
// const server = http.createServer(app);

//* middleware to handle CORS
const allowedOrigins = [
    "https://collaspace.netlify.app",
    "http://localhost:5173",
    process.env.CLIENT_URL,
].filter(Boolean).map((o) => o.replace(/\/$/, ""));

const corsOptions = {
    origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin)),
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));
app.options(/(.*)/, cors(corsOptions));

// app.use(cors({
//     origin: [
//         "https://collaspace.netlify.app",
//         "http://localhost:5173"
//     ],
//     credentials: true,
//     methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
//     allowedHeaders: ["Content-Type", "Authorization"]
// }));

// app.options(/(.*)/, cors());

//* connect to database
connectDB();

//* middleware to parse JSON bodies
app.use(express.json());


//* routes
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
app.use("/api/collab-ai", collabAiRoutes);

// const io = new Server(server, {
//     cors: {
//         origin: [
//             "https://collaspace.netlify.app",
//             "http://localhost:5173"
//         ]
//     }
// });

// io.on("connection", (socket) => {
//     console.log("User connected:", socket.id);

//     socket.on("join_group", (groupId) => {
//         socket.join(groupId);
//     });

//     socket.on("send_message", async (data) => {
//         try {
//             const message = await Message.create({
//                 group: data.groupId,
//                 sender: data.senderId,
//                 text: data.text
//             });

//             io.to(data.groupId).emit("receive_message", message);

//             io.to(data.groupId).emit("notification", {
//                 text: "New message"
//             });

//         } catch (err) {
//             console.error(err);
//         }
//     });

//     socket.on("disconnect", () => {
//         console.log("User disconnected");
//     });
// });

//* serve uploads folder (works only on localhost, not production ready)
// app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.get("/", (req, res) => {
    res.send("API is running...");
});

//* start server
if (process.env.NODE_ENV !== "production") {
    const PORT = process.env.PORT || 8000;

    app.listen(PORT, () => {
        console.log(`Server running on port: ${PORT}`);
    });
}

module.exports = app;

// setInterval(() => {
//     https.get(process.env.RENDER_URL, (res) => {
//         console.log("Server pinged — status:", res.statusCode)
//     }).on("error", (err) => {
//         console.error("Ping error:", err.message)
//     })
// }, 14 * 60 * 1000)