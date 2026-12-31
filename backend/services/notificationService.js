const Notification = require("../models/notification.model.js");
const ActivityLog = require("../models/activityLog.model.js");
const AuditLog = require("../models/auditLog.model.js");
const User = require("../models/user.model.js");
const nodemailer = require("nodemailer");

let mailTransporter = null;
const getTransporter = () => {
    if (mailTransporter) return mailTransporter;
    if (!process.env.MAIL_USER || !process.env.MAIL_PASS) return null;
    mailTransporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
            user: process.env.MAIL_USER,
            pass: process.env.MAIL_PASS,
        },
    });
    return mailTransporter;
};

/**
 * Persist a notification (idempotent via dedupeKey) and deliver in real time via Socket.IO.
 * Never throws so callers' main operations are never broken by notification delivery.
 */
async function createNotification({
    io = null,
    teamId,
    recipient,
    sender = null,
    category,
    type,
    title,
    description = "",
    relatedEntity = {},
    dedupeKey = null,
    sendEmail = false,
}) {
    try {
        if (!teamId || !recipient) return null;
        if (sender && String(sender) === String(recipient)) return null;

        const user = await User.findById(recipient).select("email name teamId status notificationPreferences");
        if (!user || user.status === "suspended") return null;
        if (String(user.teamId) !== String(teamId)) return null;

        // Check user notification preferences
        const prefs = user.notificationPreferences || {};
        if (category === "messaging" && type === "direct_message" && prefs.directMessages === false) return null;
        if (category === "messaging" && type === "group_message" && prefs.groupMessages === false) return null;
        if (category === "task" && prefs.taskAssignments === false) return null;
        if (category === "meeting" && prefs.meetingReminders === false) return null;
        if (category === "announcement" && prefs.announcements === false) return null;

        let notification;
        if (dedupeKey) {
            notification = await Notification.findOneAndUpdate(
                { dedupeKey },
                {
                    $setOnInsert: {
                        teamId,
                        recipient,
                        sender,
                        category,
                        type,
                        title,
                        description,
                        relatedEntity,
                        dedupeKey,
                    },
                },
                { new: true, upsert: true }
            );
        } else {
            notification = await Notification.create({
                teamId,
                recipient,
                sender,
                category,
                type,
                title,
                description,
                relatedEntity,
            });
        }

        if (io && notification) {
            io.to(`user:${recipient}`).emit("notification:new", notification);
            await Notification.updateOne({ _id: notification._id }, { $set: { deliveredAt: new Date() } });
        }

        if (sendEmail && prefs.emailNotifications && user.email) {
            const transporter = getTransporter();
            if (transporter) {
                transporter
                    .sendMail({
                        from: process.env.MAIL_USER,
                        to: user.email,
                        subject: `[Collab Flow] ${title}`,
                        html: `<div style="font-family:sans-serif;padding:16px"><h3>${title}</h3><p>${description}</p></div>`,
                    })
                    .catch((err) => console.warn("Notification email warning:", err.message));
            }
        }

        return notification;
    } catch (err) {
        if (err.code !== 11000) {
            console.warn("createNotification warning:", err.message);
        }
        return null;
    }
}

async function createBulkNotifications({ io = null, teamId, recipients = [], ...rest }) {
    const uniqueIds = [...new Set(recipients.map((r) => String(r)))];
    return Promise.all(
        uniqueIds.map((recipient) =>
            createNotification({
                io,
                teamId,
                recipient,
                dedupeKey: rest.dedupeKey ? `${rest.dedupeKey}:${recipient}` : null,
                ...rest,
            })
        )
    );
}

async function recordActivity({ io = null, teamId, actor, type, title, description = "", relatedEntity = {} }) {
    try {
        if (!teamId || !actor) return null;
        const activity = await ActivityLog.create({
            teamId,
            actor,
            type,
            title,
            description,
            relatedEntity,
        });
        const populated = await ActivityLog.findById(activity._id)
            .populate("actor", "name email profileImageUrl role")
            .lean();
        if (io && populated) {
            io.to(`team:${teamId}`).emit("activity:new", populated);
        }
        return populated;
    } catch (err) {
        console.warn("recordActivity warning:", err.message);
        return null;
    }
}

async function recordAudit({ teamId, actor, action, targetType, targetId = "", metadata = {}, correlationId = "" }) {
    try {
        if (!teamId || !actor) return null;
        return await AuditLog.create({
            teamId,
            actor,
            action,
            targetType,
            targetId: String(targetId || ""),
            metadata,
            correlationId,
        });
    } catch (err) {
        console.warn("recordAudit warning:", err.message);
        return null;
    }
}

module.exports = {
    createNotification,
    createBulkNotifications,
    recordActivity,
    recordAudit,
};
