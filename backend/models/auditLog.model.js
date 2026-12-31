const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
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
        action: {
            type: String,
            required: true,
            index: true,
        },
        targetType: {
            type: String,
            required: true,
        },
        targetId: {
            type: String,
            default: "",
        },
        metadata: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
        correlationId: {
            type: String,
            default: "",
        },
    },
    { timestamps: true }
);

auditLogSchema.index({ teamId: 1, createdAt: -1 });
auditLogSchema.index({ teamId: 1, actor: 1, action: 1 });

module.exports = mongoose.model("AuditLog", auditLogSchema);
