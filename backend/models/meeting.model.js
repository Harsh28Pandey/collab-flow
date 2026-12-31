const mongoose = require("mongoose");

const meetingParticipantSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        rsvpStatus: {
            type: String,
            enum: ["pending", "accepted", "declined"],
            default: "pending",
        },
        joinedAt: { type: Date, default: null },
        leftAt: { type: Date, default: null },
        attended: { type: Boolean, default: false },
    },
    { _id: false }
);

const actionItemSchema = new mongoose.Schema(
    {
        text: { type: String, required: true, trim: true, maxlength: 500 },
        assignee: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        dueDate: { type: Date, default: null },
        completed: { type: Boolean, default: false },
        linkedTaskId: { type: mongoose.Schema.Types.ObjectId, ref: "Task", default: null },
    },
    { timestamps: true }
);

const attendanceLogSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        joinedAt: { type: Date, required: true },
        leftAt: { type: Date, default: null },
        durationSeconds: { type: Number, default: 0 },
    },
    { _id: false }
);

const meetingChatSchema = new mongoose.Schema(
    {
        sender: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        senderName: { type: String, required: true },
        text: { type: String, required: true, trim: true, maxlength: 2000 },
        createdAt: { type: Date, default: Date.now },
    },
    { _id: true }
);

const meetingSchema = new mongoose.Schema(
    {
        teamId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Team",
            required: true,
            index: true,
        },
        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
        },
        description: {
            type: String,
            trim: true,
            maxlength: 2000,
            default: "",
        },
        agenda: {
            type: String,
            trim: true,
            maxlength: 3000,
            default: "",
        },
        preparationNotes: {
            type: String,
            trim: true,
            maxlength: 2000,
            default: "",
        },
        organizer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        participants: [meetingParticipantSchema],
        startTime: {
            type: Date,
            required: true,
            index: true,
        },
        endTime: {
            type: Date,
            required: true,
        },
        timezone: {
            type: String,
            default: "UTC",
        },
        meetingRoomId: {
            type: String,
            required: true,
            unique: true,
        },
        meetingProvider: {
            type: String,
            enum: ["livekit"],
            default: "livekit",
        },
        isLocked: {
            type: Boolean,
            default: false,
        },
        meetingType: {
            type: String,
            enum: [
                "Team Meeting",
                "Project Discussion",
                "Daily Standup",
                "Client Meeting",
                "Review Meeting",
                "Planning Meeting",
                "One-to-One Meeting",
            ],
            default: "Team Meeting",
        },
        waitingRoomEnabled: {
            type: Boolean,
            default: false,
        },
        recurrence: {
            type: String,
            enum: ["none", "daily", "weekly", "monthly"],
            default: "none",
        },
        parentMeetingId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Meeting",
            default: null,
        },
        visibility: {
            type: String,
            enum: ["team", "selected"],
            default: "selected",
        },
        status: {
            type: String,
            enum: ["scheduled", "starting_soon", "live", "completed", "cancelled"],
            default: "scheduled",
            index: true,
        },
        notes: {
            type: String,
            default: "",
            maxlength: 10000,
        },
        actionItems: [actionItemSchema],
        attendanceLogs: [attendanceLogSchema],
        chatMessages: [meetingChatSchema],
        attachments: [
            {
                name: String,
                url: String,
                fileType: String,
            },
        ],
        reminderSent: {
            type: Boolean,
            default: false,
        },
        reminder24hSent: {
            type: Boolean,
            default: false,
        },
        reminder15mSent: {
            type: Boolean,
            default: false,
        },
        startingNotificationSent: {
            type: Boolean,
            default: false,
        },
        readBy: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            },
        ],
    },
    { timestamps: true }
);

meetingSchema.index({ teamId: 1, startTime: 1 });
meetingSchema.index({ teamId: 1, "participants.user": 1, startTime: 1 });

module.exports = mongoose.model("Meeting", meetingSchema);
