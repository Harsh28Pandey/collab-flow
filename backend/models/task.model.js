const mongoose = require("mongoose")

const todoSchema = new mongoose.Schema({
    text: {
        type: String,
        required: true
    },
    completed: {
        type: Boolean,
        default: false
    }
});

const taskSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true
    },
    description: {
        type: String
    },
    priority: {
        type: String,
        enum: ["Low", "Medium", "High"],
        default: "Medium"
    },
    status: {
        type: String,
        enum: ["Pending", "In Progress", "Completed"],
        default: "Pending"
    },
    dueDate: {
        type: Date,
        required: true
    },
    assignedTo: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
    }],
    createdBy: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
    }],
    teamCode: {
        type: String,
        required: true,
        index: true
    },
    teamId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Team",
        index: true
    },
    attachments: [{
        type: String
    }],
    todoChecklist: [todoSchema],
    progress: {
        type: Number,
        default: 0
    },
    project: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Project",
        default: null,
        index: true
    },
    watchers: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
    }],
    comments: [{
        author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        text: { type: String, required: true, trim: true, maxlength: 2000 },
        mentions: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
        replyTo: { type: mongoose.Schema.Types.ObjectId, default: null },
        attachments: [{ name: String, url: String, fileType: String }],
        createdAt: { type: Date, default: Date.now },
        editedAt: { type: Date, default: null }
    }],
    deadlineReminderSent: {
        type: Boolean,
        default: false
    }
}, { timestamps: true });

taskSchema.index({ teamId: 1, status: 1, dueDate: 1 });

module.exports = mongoose.model("Task", taskSchema);