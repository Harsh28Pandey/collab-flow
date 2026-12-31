const mongoose = require("mongoose");

const fileSchema = new mongoose.Schema(
    {
        title: {
            type: String,
            required: true,
        },

        originalName: {
            type: String,
            required: true,
        },

        fileUrl: {
            type: String,
            required: true,
        },

        publicId: {
            type: String,
            required: true,
        },

        fileType: {
            type: String,
            required: true,
        },

        mimeType: {
            type: String,
            required: true,
        },

        size: {
            type: Number,
            required: true,
        },

        project: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Project",
        },

        uploadedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },

        teamId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Team",
            index: true,
        },

        teamCode: {
            type: String,
            index: true,
        },

        sharedWith: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            },
        ],

        sharedGroups: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Conversation",
            },
        ],
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model("File", fileSchema);