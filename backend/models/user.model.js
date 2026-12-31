const mongoose = require("mongoose")

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },
    email: {
        type: String,
        required: true,
        unique: true
    },
    password: {
        type: String,
        required: true
    },
    profileImageUrl: {
        type: String,
        default: null
    },
    role: {  //* role based access control
        type: String,
        enum: ["admin", "member"],
        default: "member"
    },
    teamName: {
        type: String,
        default: null
    },
    teamCode: {
        type: String,
        default: null,
        index: true
    },
    teamId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Team",
        default: null,
        index: true
    },
    designation: {
        type: String,
        default: ""
    },
    status: {
        type: String,
        enum: ["active", "suspended"],
        default: "active"
    },
    lastSeen: {
        type: Date,
        default: null
    },
    teamHubActivityReadAt: {
        type: Date,
        default: null
    },
    dashboardPreferences: {
        hiddenWidgets: { type: [String], default: [] },
        widgetOrder: { type: [String], default: [] },
        dateRange: { type: String, default: "30d" }
    },
    tokenVersion: {
        type: Number,
        default: 0
    },
    notificationPreferences: {
        directMessages: { type: Boolean, default: true },
        groupMessages: { type: Boolean, default: true },
        taskAssignments: { type: Boolean, default: true },
        meetingReminders: { type: Boolean, default: true },
        announcements: { type: Boolean, default: true },
        emailNotifications: { type: Boolean, default: false },
        soundEnabled: { type: Boolean, default: true }
    },
    uiPreferences: {
        density: { type: String, enum: ["compact", "comfortable"], default: "comfortable" },
        defaultMessagingView: { type: String, enum: ["all", "groups", "direct"], default: "all" },
        timezone: { type: String, default: "UTC" },
        language: { type: String, default: "en" }
    },
    bio: {
        type: String,
        default: ""
    },
    skills: {
        type: [String],
        default: []
    },
    experienceLevel: {
        type: String,
        enum: ["Beginner", "Intermediate", "Advanced", "Expert"],
        default: "Beginner"
    },
    githubUrl: {
        type: String,
        default: ""
    },
    linkedinUrl: {
        type: String,
        default: ""
    },
    isVerified: {
        type: Boolean,
        default: false
    },
    isLoggedIn: {
        type: Boolean,
        default: false
    },
    otp: {
        type: String,
        default: null
    },
    otpExpiry: {
        type: Date,
        default: null
    },
    verificationToken: {
        type: String,
        default: null
    }
}, { timestamps: true });

module.exports = mongoose.model("User", userSchema);