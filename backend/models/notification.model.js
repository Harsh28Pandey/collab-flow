const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
    {
        teamId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Team",
            required: true,
            index: true,
        },
        recipient: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        sender: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        category: {
            type: String,
            enum: ["task", "messaging", "meeting", "team", "poll", "expense", "timesheet", "file", "announcement"],
            required: true,
            index: true,
        },
        type: {
            type: String,
            required: true,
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
            maxlength: 600,
            default: "",
        },
        relatedEntity: {
            kind: { type: String, default: "" },
            id: { type: String, default: "" },
            link: { type: String, default: "" },
        },
        readAt: {
            type: Date,
            default: null,
            index: true,
        },
        deliveredAt: {
            type: Date,
            default: null,
        },
        dedupeKey: {
            type: String,
            default: null,
        },
    },
    { timestamps: true }
);

notificationSchema.index({ teamId: 1, recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, readAt: 1 });
notificationSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });
// Auto-expire notifications after 90 days
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

module.exports = mongoose.model("Notification", notificationSchema);
