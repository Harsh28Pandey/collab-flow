const mongoose = require("mongoose");

const announcementSchema = new mongoose.Schema(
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
        content: {
            type: String,
            required: true,
            trim: true,
            maxlength: 5000,
        },
        author: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        pinned: {
            type: Boolean,
            default: false,
        },
        priority: {
            type: String,
            enum: ["normal", "important", "urgent"],
            default: "normal",
            index: true,
        },
        category: {
            type: String,
            enum: ["General", "Important Update", "Policy", "Project Update", "Event", "Urgent Notice"],
            default: "General",
            index: true,
        },
        acknowledgedBy: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            },
        ],
        reactions: [
            {
                emoji: { type: String, required: true },
                users: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
            },
        ],
        comments: [
            {
                author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
                text: { type: String, required: true, trim: true, maxlength: 1000 },
                createdAt: { type: Date, default: Date.now },
            },
        ],
        targetType: {
            type: String,
            enum: ["all", "selected"],
            default: "all",
        },
        recipients: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            },
        ],
        readBy: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            },
        ],
        attachments: [
            {
                name: String,
                url: String,
                fileType: String,
            },
        ],
        scheduledFor: {
            type: Date,
            default: null,
        },
        status: {
            type: String,
            enum: ["published", "scheduled"],
            default: "published",
            index: true,
        },
        publishedAt: {
            type: Date,
            default: Date.now,
        },
    },
    { timestamps: true }
);

announcementSchema.index({ teamId: 1, pinned: -1, publishedAt: -1 });

module.exports = mongoose.model("Announcement", announcementSchema);
