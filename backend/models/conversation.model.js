const mongoose = require("mongoose");

const participantSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        role: {
            type: String,
            enum: ["creator", "admin", "member"],
            default: "member",
        },
        joinedAt: {
            type: Date,
            default: Date.now,
        },
    },
    { _id: false }
);

const conversationSchema = new mongoose.Schema(
    {
        teamId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Team",
            required: true,
            index: true,
        },
        type: {
            type: String,
            enum: ["direct", "group"],
            required: true,
            index: true,
        },
        // Deterministic key "<teamId>:<minUserId>:<maxUserId>" for direct chats to prevent duplicates
        directPairKey: {
            type: String,
            default: null,
        },
        name: {
            type: String,
            trim: true,
            default: "",
        },
        description: {
            type: String,
            trim: true,
            default: "",
        },
        guidelines: {
            type: String,
            trim: true,
            default: "",
        },
        avatar: {
            type: String,
            default: null,
        },
        participants: [participantSchema],
        admins: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            },
        ],
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        announcementOnly: {
            type: Boolean,
            default: false,
        },
        isArchived: {
            type: Boolean,
            default: false,
        },
        mutedBy: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            },
        ],
        archivedBy: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            },
        ],
        clearedAtBy: [
            {
                user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
                clearedAt: { type: Date, default: Date.now },
            },
        ],
        pinnedMessages: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Message",
            },
        ],
        lastMessage: {
            messageId: { type: mongoose.Schema.Types.ObjectId, ref: "Message", default: null },
            content: { type: String, default: "" },
            sender: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
            messageType: { type: String, default: "text" },
            createdAt: { type: Date, default: null },
        },
        activityHistory: [
            {
                actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
                action: { type: String, required: true },
                createdAt: { type: Date, default: Date.now },
            },
        ],
    },
    { timestamps: true }
);

conversationSchema.index({ teamId: 1, type: 1, updatedAt: -1 });
conversationSchema.index({ "participants.user": 1, teamId: 1 });
conversationSchema.index({ directPairKey: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("Conversation", conversationSchema);
