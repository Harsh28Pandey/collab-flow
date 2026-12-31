const mongoose = require("mongoose");

const activityLogSchema = new mongoose.Schema(
    {
        teamId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Team",
            required: true,
            index: true,
        },
        actor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        type: {
            type: String,
            required: true,
            index: true,
        },
        title: {
            type: String,
            required: true,
            maxlength: 200,
        },
        description: {
            type: String,
            default: "",
            maxlength: 500,
        },
        relatedEntity: {
            kind: { type: String, default: "" },
            id: { type: String, default: "" },
            link: { type: String, default: "" },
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

activityLogSchema.index({ teamId: 1, createdAt: -1 });

module.exports = mongoose.model("ActivityLog", activityLogSchema);
