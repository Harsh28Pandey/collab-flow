const mongoose = require("mongoose");

const attachmentSchema = new mongoose.Schema(
    {
        url: { type: String, required: true },
        fileId: { type: String, default: "" },
        name: { type: String, required: true },
        mimeType: { type: String, default: "application/octet-stream" },
        size: { type: Number, default: 0 },
        fileType: { type: String, enum: ["image", "video", "pdf", "document"], default: "document" },
    },
    { _id: false }
);

const reactionSchema = new mongoose.Schema(
    {
        emoji: { type: String, required: true },
        users: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    },
    { _id: false }
);

const messageSchema = new mongoose.Schema(
    {
        teamId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Team",
            required: true,
            index: true,
        },
        conversationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Conversation",
            index: true,
        },
        // Legacy compatibility field
        group: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Group",
            default: null,
        },
        sender: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        messageType: {
            type: String,
            enum: ["text", "image", "file", "system"],
            default: "text",
        },
        content: {
            type: String,
            default: "",
            maxlength: 10000,
        },
        // Legacy compatibility alias
        text: {
            type: String,
            default: "",
        },
        attachments: [attachmentSchema],
        replyTo: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Message",
            default: null,
        },
        forwardedFrom: {
            messageId: { type: mongoose.Schema.Types.ObjectId, ref: "Message", default: null },
            senderName: { type: String, default: "" },
        },
        reactions: [reactionSchema],
        mentions: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
        bookmarkedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
        editHistory: [
            {
                content: { type: String },
                editedAt: { type: Date, default: Date.now },
            },
        ],
        editedAt: {
            type: Date,
            default: null,
        },
        deletedAt: {
            type: Date,
            default: null,
        },
        deletedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        deliveredTo: [
            {
                user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
                at: { type: Date, default: Date.now },
            },
        ],
        readBy: [
            {
                user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
                at: { type: Date, default: Date.now },
            },
        ],
        clientMessageId: {
            type: String,
            default: null,
        },
    },
    { timestamps: true }
);

messageSchema.index({ conversationId: 1, createdAt: -1 });
messageSchema.index({ teamId: 1, conversationId: 1, _id: -1 });
messageSchema.index({ conversationId: 1, clientMessageId: 1 }, { unique: true, sparse: true });
messageSchema.index({ content: "text" });

module.exports = mongoose.model("Message", messageSchema);
