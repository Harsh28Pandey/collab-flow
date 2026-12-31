const Meeting = require("../models/meeting.model.js");
const Task = require("../models/task.model.js");
const Announcement = require("../models/announcement.model.js");
const User = require("../models/user.model.js");
const { createBulkNotifications } = require("../services/notificationService.js");

let intervalHandle = null;

async function runScheduledTick(io) {
    const now = new Date();
    try {
        // 1A. 24-hour meeting reminders
        const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        const meetings24h = await Meeting.find({
            status: "scheduled",
            reminder24hSent: { $ne: true },
            startTime: { $gt: new Date(now.getTime() + 20 * 60 * 1000), $lte: in24h },
        }).lean();

        for (const mtg of meetings24h) {
            const claimed = await Meeting.findOneAndUpdate(
                { _id: mtg._id, reminder24hSent: { $ne: true } },
                { $set: { reminder24hSent: true } }
            );
            if (!claimed) continue;

            await createBulkNotifications({
                io,
                teamId: mtg.teamId,
                recipients: (mtg.participants || []).map((p) => p.user),
                category: "meeting",
                type: "meeting_reminder_24h",
                title: `Meeting tomorrow: ${mtg.title}`,
                description: `Scheduled for ${new Date(mtg.startTime).toLocaleString()}`,
                relatedEntity: { kind: "meeting", id: String(mtg._id), link: `/team-meetings?m=${mtg._id}` },
                dedupeKey: `mtg24h:${mtg._id}`,
            });
        }

        // 1B. Upcoming 15-minute meeting reminders
        const in15Min = new Date(now.getTime() + 15 * 60 * 1000);
        const upcomingMeetings = await Meeting.find({
            status: { $in: ["scheduled", "starting_soon"] },
            reminder15mSent: { $ne: true },
            startTime: { $gt: now, $lte: in15Min },
        }).lean();

        for (const mtg of upcomingMeetings) {
            const claimed = await Meeting.findOneAndUpdate(
                { _id: mtg._id, reminder15mSent: { $ne: true } },
                { $set: { reminder15mSent: true, reminderSent: true } },
                { new: true }
            );
            if (!claimed) continue;

            await createBulkNotifications({
                io,
                teamId: mtg.teamId,
                recipients: (mtg.participants || []).map((p) => p.user),
                category: "meeting",
                type: "meeting_reminder",
                title: `Meeting starting in 15 min: ${mtg.title}`,
                description: `Starts at ${new Date(mtg.startTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
                relatedEntity: { kind: "meeting", id: String(mtg._id), link: `/team-meetings?m=${mtg._id}` },
                dedupeKey: `mtgrem:${mtg._id}`,
            });
        }

        // 1C. Meeting starting right now notification
        const startingNow = await Meeting.find({
            status: { $in: ["scheduled", "starting_soon"] },
            startingNotificationSent: { $ne: true },
            startTime: { $lte: now },
            endTime: { $gt: now },
        }).lean();

        for (const mtg of startingNow) {
            const claimed = await Meeting.findOneAndUpdate(
                { _id: mtg._id, startingNotificationSent: { $ne: true } },
                { $set: { startingNotificationSent: true } }
            );
            if (!claimed) continue;

            await createBulkNotifications({
                io,
                teamId: mtg.teamId,
                recipients: (mtg.participants || []).map((p) => p.user),
                category: "meeting",
                type: "meeting_starting",
                title: `Meeting starting now: ${mtg.title}`,
                description: `Join the meeting room now.`,
                relatedEntity: { kind: "meeting", id: String(mtg._id), link: `/team-meetings?m=${mtg._id}` },
                dedupeKey: `mtgstart:${mtg._id}`,
            });
        }

        // 2. Task deadline reminders (due within next 24 hours)
        const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        const dueTasks = await Task.find({
            status: { $ne: "Completed" },
            deadlineReminderSent: { $ne: true },
            dueDate: { $gte: now, $lte: in24Hours },
            teamId: { $ne: null },
        }).lean();

        for (const t of dueTasks) {
            const claimed = await Task.findOneAndUpdate(
                { _id: t._id, deadlineReminderSent: { $ne: true } },
                { $set: { deadlineReminderSent: true } }
            );
            if (!claimed) continue;

            await createBulkNotifications({
                io,
                teamId: t.teamId,
                recipients: t.assignedTo || [],
                category: "task",
                type: "task_deadline",
                title: `Task deadline approaching: ${t.title}`,
                description: `Due ${new Date(t.dueDate).toLocaleDateString()}`,
                relatedEntity: { kind: "task", id: String(t._id), link: `/user/task-details/${t._id}` },
                dedupeKey: `taskdue:${t._id}`,
            });
        }

        // 3. Publish scheduled announcements
        const dueAnnouncements = await Announcement.find({
            status: "scheduled",
            scheduledFor: { $lte: now },
        }).lean();

        for (const ann of dueAnnouncements) {
            const claimed = await Announcement.findOneAndUpdate(
                { _id: ann._id, status: "scheduled" },
                { $set: { status: "published", publishedAt: now } },
                { new: true }
            ).populate("author", "name profileImageUrl role");

            if (!claimed) continue;

            const recipients =
                ann.targetType === "selected" && ann.recipients?.length > 0
                    ? ann.recipients
                    : (await User.find({ teamId: ann.teamId, status: { $ne: "suspended" } }).select("_id")).map((u) => u._id);

            await createBulkNotifications({
                io,
                teamId: ann.teamId,
                recipients,
                sender: ann.author,
                category: "announcement",
                type: "team_announcement",
                title: `Announcement: ${ann.title}`,
                description: ann.content.slice(0, 140),
                relatedEntity: { kind: "announcement", id: String(ann._id), link: "/dashboard" },
                dedupeKey: `ann:${ann._id}`,
            });

            if (io) {
                io.to(`team:${ann.teamId}`).emit("announcement:new", claimed);
            }
        }
    } catch (err) {
        console.warn("Scheduler tick warning:", err.message);
    }
}

function startScheduler(io) {
    if (intervalHandle) return;
    // Run every 60 seconds
    intervalHandle = setInterval(() => runScheduledTick(io), 60 * 1000);
    // Initial run 10s after startup
    setTimeout(() => runScheduledTick(io), 10 * 1000);
}

function stopScheduler() {
    if (intervalHandle) {
        clearInterval(intervalHandle);
        intervalHandle = null;
    }
}

module.exports = { startScheduler, stopScheduler, runScheduledTick };
