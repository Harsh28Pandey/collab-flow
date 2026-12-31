const crypto = require("crypto");
const mongoose = require("mongoose");
const Meeting = require("../models/meeting.model.js");
const User = require("../models/user.model.js");
const Task = require("../models/task.model.js");
const {
    generateLiveKitToken,
    ensureLiveKitRoom,
    muteLiveKitParticipant,
    removeLiveKitParticipant,
    closeLiveKitRoom,
} = require("../utils/livekitToken.js");
const { createBulkNotifications, createNotification, recordActivity, recordAudit } = require("../services/notificationService.js");

const VALID_MEETING_TYPES = [
    "Team Meeting",
    "Project Discussion",
    "Daily Standup",
    "Client Meeting",
    "Review Meeting",
    "Planning Meeting",
    "One-to-One Meeting",
];

const canAccessMeeting = (meeting, user) => {
    if (String(meeting.teamId) !== String(user.teamId)) return false;
    if (user.role === "admin" || String(meeting.organizer._id || meeting.organizer) === String(user._id)) return true;
    if (meeting.visibility === "team") return true;
    return meeting.participants.some((p) => String(p.user._id || p.user) === String(user._id));
};

const isMeetingHost = (meeting, user) =>
    String(meeting.teamId) === String(user.teamId) &&
    (user.role === "admin" || String(meeting.organizer._id || meeting.organizer) === String(user._id));

const computeLifecycleStatus = (meeting) => {
    if (!meeting) return "scheduled";
    if (meeting.status === "cancelled" || meeting.status === "completed") return meeting.status;
    if (meeting.status === "live") return "live";
    const now = Date.now();
    const start = new Date(meeting.startTime).getTime();
    const end = new Date(meeting.endTime).getTime();
    if (now > end) return "completed";
    if (now >= start - 15 * 60 * 1000 && now <= end) return "starting_soon";
    return "scheduled";
};

const enrichMeeting = (m) => ({
    ...m,
    computedStatus: computeLifecycleStatus(m),
    durationMinutes: Math.max(1, Math.round((new Date(m.endTime) - new Date(m.startTime)) / 60000)),
});

// POST /api/meetings/check-conflicts (Admin only)
exports.checkConflicts = async (req, res) => {
    try {
        const { startTime, endTime, participantIds = [], excludeMeetingId = null } = req.body;
        const start = new Date(startTime);
        const end = new Date(endTime);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || !participantIds.length) {
            return res.status(200).json({ conflicts: [] });
        }

        const filter = {
            teamId: req.teamId,
            status: { $in: ["scheduled", "starting_soon", "live"] },
            startTime: { $lt: end },
            endTime: { $gt: start },
            "participants.user": { $in: participantIds },
        };
        if (excludeMeetingId && mongoose.isValidObjectId(excludeMeetingId)) {
            filter._id = { $ne: excludeMeetingId };
        }

        const overlapping = await Meeting.find(filter)
            .select("title startTime endTime participants")
            .populate("participants.user", "name")
            .lean();

        const targetSet = new Set(participantIds.map(String));
        const conflicts = overlapping.map((m) => ({
            meetingId: m._id,
            title: m.title,
            startTime: m.startTime,
            endTime: m.endTime,
            conflictingUsers: (m.participants || [])
                .filter((p) => targetSet.has(String(p.user?._id || p.user)))
                .map((p) => p.user?.name || "Teammate"),
        }));

        res.status(200).json({ conflicts });
    } catch (error) {
        res.status(500).json({ message: "Failed to check conflicts", error: error.message });
    }
};

// POST /api/meetings (Admin only)
exports.createMeeting = async (req, res) => {
    try {
        const {
            title,
            description = "",
            agenda = "",
            preparationNotes = "",
            startTime,
            endTime,
            timezone = "UTC",
            visibility = "selected",
            participantIds = [],
            meetingType = "Team Meeting",
            waitingRoomEnabled = false,
            recurrence = "none",
            isInstant = false,
            attachments = [],
        } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({ message: "Meeting title is required" });
        }

        const start = isInstant ? new Date() : new Date(startTime);
        const end = isInstant ? new Date(Date.now() + 60 * 60 * 1000) : new Date(endTime);

        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
            return res.status(400).json({ message: "End time must be after start time" });
        }

        let targetUsers = [];
        if (visibility === "team") {
            targetUsers = await User.find({ teamId: req.teamId, status: { $ne: "suspended" } }).select("_id");
        } else {
            targetUsers = await User.find({
                _id: { $in: participantIds },
                teamId: req.teamId,
                status: { $ne: "suspended" },
            }).select("_id");
        }

        const participantMap = new Map();
        participantMap.set(String(req.user._id), { user: req.user._id, rsvpStatus: "accepted" });
        for (const u of targetUsers) {
            if (!participantMap.has(String(u._id))) {
                participantMap.set(String(u._id), { user: u._id, rsvpStatus: "pending" });
            }
        }

        const safeType = VALID_MEETING_TYPES.includes(meetingType) ? meetingType : "Team Meeting";
        const safeRecurrence = ["none", "daily", "weekly", "monthly"].includes(recurrence) ? recurrence : "none";
        const providerType = "livekit";

        const createInstance = async (instStart, instEnd, parentId = null) => {
            const roomToken = crypto.randomBytes(8).toString("hex");
            const meetingRoomId = `CollabFlow-${String(req.teamId).slice(-6)}-${roomToken}`;
            return Meeting.create({
                teamId: req.teamId,
                title: title.trim(),
                description: description.trim(),
                agenda: agenda.trim(),
                preparationNotes: preparationNotes.trim(),
                organizer: req.user._id,
                participants: Array.from(participantMap.values()),
                startTime: instStart,
                endTime: instEnd,
                timezone,
                meetingRoomId,
                meetingProvider: providerType,
                meetingType: safeType,
                waitingRoomEnabled: !!waitingRoomEnabled,
                recurrence: safeRecurrence,
                parentMeetingId: parentId,
                visibility,
                status: isInstant && !parentId ? "live" : "scheduled",
                attachments,
                readBy: [req.user._id],
            });
        };

        const meeting = await createInstance(start, end, null);

        // Safely generate up to 5 recurring follow-up instances (bounded)
        if (!isInstant && safeRecurrence !== "none") {
            const durationMs = end.getTime() - start.getTime();
            for (let i = 1; i <= 5; i++) {
                const nextStart = new Date(start);
                if (safeRecurrence === "daily") nextStart.setDate(nextStart.getDate() + i);
                if (safeRecurrence === "weekly") nextStart.setDate(nextStart.getDate() + i * 7);
                if (safeRecurrence === "monthly") nextStart.setMonth(nextStart.getMonth() + i);
                const nextEnd = new Date(nextStart.getTime() + durationMs);
                await createInstance(nextStart, nextEnd, meeting._id);
            }
        }

        const populated = await Meeting.findById(meeting._id)
            .populate("organizer", "name email profileImageUrl")
            .populate("participants.user", "name email profileImageUrl role")
            .lean();

        const io = req.app.get("io");
        const invitedIds = populated.participants
            .map((p) => String(p.user._id))
            .filter((id) => id !== String(req.user._id));

        if (io) {
            for (const uid of [...invitedIds, String(req.user._id)]) {
                io.to(`user:${uid}`).emit("meeting:created", enrichMeeting(populated));
            }
        }

        await createBulkNotifications({
            io,
            teamId: req.teamId,
            recipients: invitedIds,
            sender: req.user._id,
            category: "meeting",
            type: isInstant ? "meeting_started" : "meeting_scheduled",
            title: isInstant ? `Instant ${safeType}: ${meeting.title}` : `Meeting invited: ${meeting.title}`,
            description: `${req.user.name} scheduled "${meeting.title}" for ${start.toLocaleString()}.`,
            relatedEntity: { kind: "meeting", id: String(meeting._id), link: `/team-meetings?m=${meeting._id}` },
            dedupeKey: `mtg:${meeting._id}`,
            sendEmail: true,
        });

        await recordActivity({
            io,
            teamId: req.teamId,
            actor: req.user._id,
            type: "meeting_scheduled",
            title: `Scheduled ${safeType}: "${meeting.title}"`,
            description: `${start.toLocaleString()}`,
            relatedEntity: { kind: "meeting", id: String(meeting._id), link: `/team-meetings?m=${meeting._id}` },
        });

        await recordAudit({
            teamId: req.teamId,
            actor: req.user._id,
            action: "MEETING_CREATED",
            targetType: "Meeting",
            targetId: meeting._id,
            metadata: { title: meeting.title, meetingType: safeType, visibility, recurrence: safeRecurrence },
            correlationId: req.correlationId,
        });

        res.status(201).json({ meeting: enrichMeeting(populated) });
    } catch (error) {
        res.status(500).json({ message: "Failed to create meeting", error: error.message });
    }
};

// GET /api/meetings
exports.getMeetings = async (req, res) => {
    try {
        const filter = { teamId: req.teamId };
        if (req.user.role !== "admin") {
            filter.$or = [
                { organizer: req.user._id },
                { visibility: "team" },
                { "participants.user": req.user._id },
            ];
        }
        if (req.query.status && ["scheduled", "starting_soon", "live", "completed", "cancelled"].includes(req.query.status)) {
            filter.status = req.query.status;
        }

        const meetings = await Meeting.find(filter)
            .populate("organizer", "name email profileImageUrl")
            .populate("participants.user", "name email profileImageUrl role")
            .populate("actionItems.assignee", "name email profileImageUrl")
            .sort({ startTime: 1 })
            .lean();

        res.status(200).json({ meetings: meetings.map(enrichMeeting) });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch meetings", error: error.message });
    }
};

// GET /api/meetings/unread-count
exports.getUnreadMeetingsCount = async (req, res) => {
    try {
        const filter = {
            teamId: req.teamId,
            status: { $in: ["scheduled", "starting_soon", "live"] },
            organizer: { $ne: req.user._id },
            readBy: { $ne: req.user._id },
        };
        if (req.user.role !== "admin") {
            filter.$or = [
                { visibility: "team" },
                { "participants.user": req.user._id },
            ];
        }
        const unread = await Meeting.find(filter).select("_id").lean();
        const meetingIds = unread.map((m) => String(m._id));
        res.status(200).json({ count: meetingIds.length, meetingIds });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch unread meetings count", error: error.message });
    }
};

// POST /api/meetings/:id/read
exports.markMeetingRead = async (req, res) => {
    try {
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!meeting || !canAccessMeeting(meeting, req.user)) {
            return res.status(403).json({ message: "Access denied to this meeting" });
        }
        await Meeting.updateOne(
            { _id: meeting._id, readBy: { $ne: req.user._id } },
            { $addToSet: { readBy: req.user._id } }
        );
        const io = req.app.get("io");
        if (io) {
            io.to(`user:${req.user._id}`).emit("meetings:read", { meetingId: String(meeting._id) });
        }
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to mark meeting read", error: error.message });
    }
};

// POST /api/meetings/mark-all-read
exports.markAllMeetingsRead = async (req, res) => {
    try {
        const filter = {
            teamId: req.teamId,
            status: { $in: ["scheduled", "starting_soon", "live"] },
            readBy: { $ne: req.user._id },
        };
        if (req.user.role !== "admin") {
            filter.$or = [
                { organizer: req.user._id },
                { visibility: "team" },
                { "participants.user": req.user._id },
            ];
        }
        await Meeting.updateMany(filter, { $addToSet: { readBy: req.user._id } });
        const io = req.app.get("io");
        if (io) {
            io.to(`user:${req.user._id}`).emit("meetings:read", { meetingId: null });
        }
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to mark meetings read", error: error.message });
    }
};

// GET /api/meetings/:id
exports.getMeetingById = async (req, res) => {
    try {
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId })
            .populate("organizer", "name email profileImageUrl")
            .populate("participants.user", "name email profileImageUrl role")
            .populate("actionItems.assignee", "name email profileImageUrl")
            .populate("attendanceLogs.user", "name email profileImageUrl")
            .lean();

        if (!meeting || !canAccessMeeting(meeting, req.user)) {
            return res.status(403).json({ message: "Access denied to this meeting" });
        }

        res.status(200).json({ meeting: enrichMeeting(meeting) });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch meeting", error: error.message });
    }
};

// PATCH /api/meetings/:id
exports.updateMeeting = async (req, res) => {
    try {
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!meeting) return res.status(404).json({ message: "Meeting not found" });
        if (!isMeetingHost(meeting, req.user)) {
            return res.status(403).json({ message: "Only the organizer or admin can update this meeting" });
        }

        const {
            title,
            description,
            agenda,
            preparationNotes,
            startTime,
            endTime,
            timezone,
            visibility,
            participantIds,
            status,
            notes,
            actionItems,
            meetingType,
            waitingRoomEnabled,
        } = req.body;

        const scheduleChanged =
            (startTime && new Date(startTime).getTime() !== new Date(meeting.startTime).getTime()) ||
            (endTime && new Date(endTime).getTime() !== new Date(meeting.endTime).getTime());

        if (title !== undefined && title.trim()) meeting.title = title.trim();
        if (description !== undefined) meeting.description = description.trim();
        if (agenda !== undefined) meeting.agenda = agenda.trim();
        if (preparationNotes !== undefined) meeting.preparationNotes = preparationNotes.trim();
        if (timezone !== undefined) meeting.timezone = timezone;
        if (notes !== undefined) meeting.notes = notes;
        if (Array.isArray(actionItems)) meeting.actionItems = actionItems;
        if (meetingType && VALID_MEETING_TYPES.includes(meetingType)) meeting.meetingType = meetingType;
        if (waitingRoomEnabled !== undefined) meeting.waitingRoomEnabled = !!waitingRoomEnabled;

        if (startTime && endTime) {
            const s = new Date(startTime);
            const e = new Date(endTime);
            if (e <= s) return res.status(400).json({ message: "End time must be after start time" });
            meeting.startTime = s;
            meeting.endTime = e;
            meeting.reminder24hSent = false;
            meeting.reminder15mSent = false;
            meeting.startingNotificationSent = false;
        }

        if (visibility && ["team", "selected"].includes(visibility)) {
            meeting.visibility = visibility;
        }

        let participantsChanged = false;
        if (Array.isArray(participantIds)) {
            participantsChanged = true;
            const validUsers = await User.find({
                _id: { $in: participantIds },
                teamId: req.teamId,
                status: { $ne: "suspended" },
            }).select("_id");

            const existingMap = new Map(meeting.participants.map((p) => [String(p.user), p]));
            const nextParticipants = [{ user: meeting.organizer, rsvpStatus: "accepted" }];
            for (const u of validUsers) {
                if (String(u._id) === String(meeting.organizer)) continue;
                const prev = existingMap.get(String(u._id));
                nextParticipants.push(prev || { user: u._id, rsvpStatus: "pending" });
            }
            meeting.participants = nextParticipants;
        }

        const wasCancelled = meeting.status !== "cancelled" && status === "cancelled";
        if (status && ["scheduled", "starting_soon", "live", "completed", "cancelled"].includes(status)) {
            meeting.status = status;
        }
        if (wasCancelled || scheduleChanged || participantsChanged) {
            meeting.readBy = [req.user._id];
        }

        await meeting.save();

        const populated = await Meeting.findById(meeting._id)
            .populate("organizer", "name email profileImageUrl")
            .populate("participants.user", "name email profileImageUrl role")
            .populate("actionItems.assignee", "name email profileImageUrl")
            .lean();

        const io = req.app.get("io");
        const notifyIds = populated.participants
            .map((p) => String(p.user._id))
            .filter((id) => id !== String(req.user._id));

        if (io) {
            io.to(`team:${req.teamId}`).emit("meeting:updated", enrichMeeting(populated));
        }

        if (wasCancelled || scheduleChanged || participantsChanged) {
            await createBulkNotifications({
                io,
                teamId: req.teamId,
                recipients: notifyIds,
                sender: req.user._id,
                category: "meeting",
                type: wasCancelled ? "meeting_cancelled" : "meeting_updated",
                title: wasCancelled ? `Meeting cancelled: ${meeting.title}` : `Meeting updated: ${meeting.title}`,
                description: wasCancelled
                    ? `${req.user.name} cancelled "${meeting.title}".`
                    : `${req.user.name} updated the schedule or participants for "${meeting.title}".`,
                relatedEntity: { kind: "meeting", id: String(meeting._id), link: `/team-meetings?m=${meeting._id}` },
            });

            await recordActivity({
                io,
                teamId: req.teamId,
                actor: req.user._id,
                type: wasCancelled ? "meeting_cancelled" : "meeting_updated",
                title: wasCancelled ? `Cancelled meeting "${meeting.title}"` : `Updated meeting "${meeting.title}"`,
                relatedEntity: { kind: "meeting", id: String(meeting._id), link: `/team-meetings?m=${meeting._id}` },
            });
        }

        res.status(200).json({ meeting: enrichMeeting(populated) });
    } catch (error) {
        res.status(500).json({ message: "Failed to update meeting", error: error.message });
    }
};

// DELETE /api/meetings/:id
exports.deleteMeeting = async (req, res) => {
    try {
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!meeting) return res.status(404).json({ message: "Meeting not found" });
        if (!isMeetingHost(meeting, req.user)) {
            return res.status(403).json({ message: "Only the organizer or admin can delete this meeting" });
        }

        const notifyIds = meeting.participants
            .map((p) => String(p.user))
            .filter((id) => id !== String(req.user._id));
        const title = meeting.title;
        const meetingId = meeting._id;

        await meeting.deleteOne();

        const io = req.app.get("io");
        if (io) {
            io.to(`team:${req.teamId}`).emit("meeting:deleted", { meetingId: String(meetingId) });
        }

        await createBulkNotifications({
            io,
            teamId: req.teamId,
            recipients: notifyIds,
            sender: req.user._id,
            category: "meeting",
            type: "meeting_cancelled",
            title: `Meeting cancelled: ${title}`,
            description: `${req.user.name} cancelled "${title}".`,
            relatedEntity: { kind: "meeting", id: String(meetingId), link: "/team-meetings" },
        });

        await recordActivity({
            io,
            teamId: req.teamId,
            actor: req.user._id,
            type: "meeting_cancelled",
            title: `Cancelled meeting "${title}"`,
            relatedEntity: { kind: "meeting", id: String(meetingId), link: "/team-meetings" },
        });

        await recordAudit({
            teamId: req.teamId,
            actor: req.user._id,
            action: "MEETING_DELETED",
            targetType: "Meeting",
            targetId: meetingId,
            metadata: { title },
            correlationId: req.correlationId,
        });

        res.status(200).json({ message: "Meeting deleted" });
    } catch (error) {
        res.status(500).json({ message: "Failed to delete meeting", error: error.message });
    }
};

// POST /api/meetings/:id/rsvp
exports.rsvpMeeting = async (req, res) => {
    try {
        const { rsvpStatus } = req.body;
        if (!["accepted", "declined"].includes(rsvpStatus)) {
            return res.status(400).json({ message: "Invalid RSVP status" });
        }
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!meeting || !canAccessMeeting(meeting, req.user)) {
            return res.status(403).json({ message: "Access denied" });
        }

        const participant = meeting.participants.find((p) => String(p.user) === String(req.user._id));
        if (participant) {
            participant.rsvpStatus = rsvpStatus;
        } else {
            meeting.participants.push({ user: req.user._id, rsvpStatus });
        }
        await meeting.save();

        res.status(200).json({ rsvpStatus });
    } catch (error) {
        res.status(500).json({ message: "Failed to update RSVP", error: error.message });
    }
};

// POST /api/meetings/:id/join
exports.joinMeeting = async (req, res) => {
    try {
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId })
            .populate("organizer", "name email profileImageUrl")
            .populate("participants.user", "name email profileImageUrl role");

        if (!meeting || !canAccessMeeting(meeting, req.user)) {
            return res.status(403).json({ message: "You are not authorized to join this meeting" });
        }
        if (meeting.status === "cancelled") {
            return res.status(400).json({ message: "This meeting has been cancelled", code: "MEETING_CANCELLED" });
        }
        if (meeting.status === "completed") {
            return res.status(400).json({ message: "This meeting has already ended", code: "MEETING_COMPLETED" });
        }

        const now = Date.now();
        const startMs = new Date(meeting.startTime).getTime();
        const endMs = new Date(meeting.endTime).getTime();
        const joinWindowOpenMs = startMs - 15 * 60 * 1000;
        const host = isMeetingHost(meeting, req.user);

        if (meeting.status !== "live" && !host && now < joinWindowOpenMs) {
            return res.status(403).json({
                message: "Meeting room opens 15 minutes before the scheduled start time.",
                code: "OUTSIDE_JOIN_WINDOW",
                startTime: meeting.startTime,
            });
        }
        if (meeting.status !== "live" && now > endMs + 30 * 60 * 1000) {
            return res.status(400).json({ message: "This meeting's scheduled window has passed", code: "MEETING_EXPIRED" });
        }

        if (meeting.isLocked && !host) {
            return res.status(403).json({ message: "This meeting is locked by the host", code: "MEETING_LOCKED" });
        }

        if (host && meeting.status !== "live") {
            meeting.status = "live";
            await meeting.save();
            const io = req.app.get("io");
            if (io) {
                io.to(`team:${req.teamId}`).emit("meeting:updated", enrichMeeting(meeting.toObject()));
            }
        }

        await ensureLiveKitRoom(meeting.meetingRoomId);
        const livekitConfig = await generateLiveKitToken({ user: req.user, meeting, isHost: host });

        res.status(200).json({
            ...livekitConfig,
            meetingRoomId: meeting.meetingRoomId,
            displayName: req.user.name,
            email: req.user.email,
            isHost: host,
            waitingRoomEnabled: !!meeting.waitingRoomEnabled,
            meeting: enrichMeeting(meeting.toObject()),
        });
    } catch (error) {
        res.status(500).json({ message: error.message || "Failed to join meeting", error: error.message });
    }
};

// POST /api/meetings/:id/attendance (called from verified LiveKit room events)
exports.recordAttendance = async (req, res) => {
    try {
        const { event } = req.body; // "joined" | "left"
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!meeting || !canAccessMeeting(meeting, req.user)) {
            return res.status(403).json({ message: "Access denied" });
        }

        const now = new Date();
        const participant = meeting.participants.find((p) => String(p.user) === String(req.user._id));

        if (event === "joined") {
            if (participant) {
                participant.joinedAt = participant.joinedAt || now;
                participant.attended = true;
            } else {
                meeting.participants.push({ user: req.user._id, rsvpStatus: "accepted", joinedAt: now, attended: true });
            }
            meeting.attendanceLogs.push({ user: req.user._id, joinedAt: now });
        } else if (event === "left") {
            if (participant) {
                participant.leftAt = now;
            }
            const openLog = [...meeting.attendanceLogs]
                .reverse()
                .find((l) => String(l.user) === String(req.user._id) && !l.leftAt);
            if (openLog) {
                openLog.leftAt = now;
                openLog.durationSeconds = Math.max(0, Math.round((now - openLog.joinedAt) / 1000));
            }
        }

        await meeting.save();
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to record attendance", error: error.message });
    }
};

// POST /api/meetings/:id/leave
exports.leaveMeeting = async (req, res) => {
    req.body.event = "left";
    return exports.recordAttendance(req, res);
};

// POST /api/meetings/:id/end (Host/Admin ends meeting for everyone)
exports.endMeeting = async (req, res) => {
    try {
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!meeting) return res.status(404).json({ message: "Meeting not found" });
        if (!isMeetingHost(meeting, req.user)) {
            return res.status(403).json({ message: "Only the meeting host or admin can end the meeting" });
        }

        const now = new Date();
        meeting.status = "completed";
        for (const log of meeting.attendanceLogs) {
            if (!log.leftAt) {
                log.leftAt = now;
                log.durationSeconds = Math.max(0, Math.round((now - log.joinedAt) / 1000));
            }
        }
        await meeting.save();
        await closeLiveKitRoom(meeting.meetingRoomId);

        const io = req.app.get("io");
        if (io) {
            io.to(`team:${req.teamId}`).emit("meeting:ended", { meetingId: String(meeting._id) });
            io.to(`meeting:${meeting._id}`).emit("meeting:ended", { meetingId: String(meeting._id) });
        }

        res.status(200).json({ ok: true, status: "completed" });
    } catch (error) {
        res.status(500).json({ message: "Failed to end meeting", error: error.message });
    }
};

// POST /api/meetings/:id/lock (Host/Admin toggles meeting lock)
exports.toggleLockMeeting = async (req, res) => {
    try {
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!meeting) return res.status(404).json({ message: "Meeting not found" });
        if (!isMeetingHost(meeting, req.user)) {
            return res.status(403).json({ message: "Only the host or admin can lock/unlock this meeting" });
        }
        meeting.isLocked = req.body.isLocked !== undefined ? !!req.body.isLocked : !meeting.isLocked;
        await meeting.save();

        const io = req.app.get("io");
        if (io) {
            io.to(`meeting:${meeting._id}`).emit("meeting:locked", {
                meetingId: String(meeting._id),
                isLocked: meeting.isLocked,
            });
        }
        res.status(200).json({ isLocked: meeting.isLocked });
    } catch (error) {
        res.status(500).json({ message: "Failed to toggle lock", error: error.message });
    }
};

// POST /api/meetings/:id/mute-participant (Host/Admin mutes participant audio)
exports.muteParticipant = async (req, res) => {
    try {
        const { participantId } = req.body;
        if (!participantId) return res.status(400).json({ message: "participantId is required" });
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!meeting) return res.status(404).json({ message: "Meeting not found" });
        if (!isMeetingHost(meeting, req.user)) {
            return res.status(403).json({ message: "Only the host or admin can mute participants" });
        }

        await muteLiveKitParticipant(meeting.meetingRoomId, participantId, true);
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to mute participant", error: error.message });
    }
};

// POST /api/meetings/:id/remove-participant (Host/Admin removes participant)
exports.removeParticipant = async (req, res) => {
    try {
        const { participantId } = req.body;
        if (!participantId) return res.status(400).json({ message: "participantId is required" });
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!meeting) return res.status(404).json({ message: "Meeting not found" });
        if (!isMeetingHost(meeting, req.user)) {
            return res.status(403).json({ message: "Only the host or admin can remove participants" });
        }
        if (String(participantId) === String(meeting.organizer)) {
            return res.status(400).json({ message: "Cannot remove the meeting organizer" });
        }

        await removeLiveKitParticipant(meeting.meetingRoomId, participantId);
        const io = req.app.get("io");
        if (io) {
            io.to(`user:${participantId}`).emit("meeting:kicked", { meetingId: String(meeting._id) });
        }
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to remove participant", error: error.message });
    }
};

// GET /api/meetings/:id/chat
exports.getMeetingChat = async (req, res) => {
    try {
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId })
            .select("teamId organizer visibility participants chatMessages")
            .lean();
        if (!meeting || !canAccessMeeting(meeting, req.user)) {
            return res.status(403).json({ message: "Access denied" });
        }
        res.status(200).json({ messages: meeting.chatMessages || [] });
    } catch (error) {
        res.status(500).json({ message: "Failed to fetch meeting chat", error: error.message });
    }
};

// POST /api/meetings/:id/chat
exports.sendMeetingChat = async (req, res) => {
    try {
        const { text } = req.body;
        if (!text || !text.trim()) return res.status(400).json({ message: "Message text is required" });
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId });
        if (!meeting || !canAccessMeeting(meeting, req.user)) {
            return res.status(403).json({ message: "Access denied" });
        }

        meeting.chatMessages.push({
            sender: req.user._id,
            senderName: req.user.name,
            text: text.trim(),
        });
        await meeting.save();

        const newMsg = meeting.chatMessages[meeting.chatMessages.length - 1];
        const io = req.app.get("io");
        if (io) {
            io.to(`meeting:${meeting._id}`).emit("meeting:chat", {
                meetingId: String(meeting._id),
                message: newMsg,
            });
        }
        res.status(201).json({ message: newMsg });
    } catch (error) {
        res.status(500).json({ message: "Failed to send chat message", error: error.message });
    }
};

// GET /api/meetings/:id/ics (Downloadable RFC 5545 .ics calendar invite)
exports.downloadIcs = async (req, res) => {
    try {
        const meeting = await Meeting.findOne({ _id: req.params.id, teamId: req.teamId }).lean();
        if (!meeting || !canAccessMeeting(meeting, req.user)) {
            return res.status(403).json({ message: "Access denied" });
        }

        const fmtIcsDate = (d) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
        const safeText = (s = "") => String(s).replace(/\r?\n/g, "\\n").replace(/,/g, "\\,");

        const ics = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Collab Flow//Team Meetings//EN",
            "BEGIN:VEVENT",
            `UID:${meeting._id}@collabflow`,
            `DTSTAMP:${fmtIcsDate(new Date())}`,
            `DTSTART:${fmtIcsDate(meeting.startTime)}`,
            `DTEND:${fmtIcsDate(meeting.endTime)}`,
            `SUMMARY:${safeText(meeting.title)}`,
            `DESCRIPTION:${safeText(meeting.agenda || meeting.description || "Collab Flow Team Meeting")}`,
            "END:VEVENT",
            "END:VCALENDAR",
        ].join("\r\n");

        res.setHeader("Content-Type", "text/calendar; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="meeting-${meeting._id}.ics"`);
        res.send(ics);
    } catch (error) {
        res.status(500).json({ message: "Failed to export ICS", error: error.message });
    }
};

// POST /api/meetings/:id/action-items/:itemId/to-task (Admin only)
exports.convertActionItemToTask = async (req, res) => {
    try {
        const { id, itemId } = req.params;
        const meeting = await Meeting.findOne({ _id: id, teamId: req.teamId });
        if (!meeting) return res.status(404).json({ message: "Meeting not found" });

        const item = meeting.actionItems.id(itemId);
        if (!item) return res.status(404).json({ message: "Action item not found" });
        if (item.linkedTaskId) {
            return res.status(400).json({ message: "Action item already converted to a task" });
        }

        const task = await Task.create({
            title: item.text,
            description: `Follow-up action item from meeting: ${meeting.title}`,
            priority: "Medium",
            status: "Pending",
            dueDate: item.dueDate || new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
            assignedTo: item.assignee ? [item.assignee] : [],
            createdBy: [req.user._id],
            teamId: req.teamId,
            teamCode: req.user.teamCode,
        });

        item.linkedTaskId = task._id;
        await meeting.save();

        const io = req.app.get("io");
        if (item.assignee) {
            await createNotification({
                io,
                teamId: req.teamId,
                recipient: item.assignee,
                sender: req.user._id,
                category: "task",
                type: "task_assigned",
                title: `New follow-up task: ${task.title}`,
                description: `Assigned from meeting "${meeting.title}"`,
                relatedEntity: { kind: "task", id: String(task._id), link: `/user/task-details/${task._id}` },
                dedupeKey: `taskassign:${task._id}:${item.assignee}`,
            });
        }

        res.status(201).json({ task, meeting });
    } catch (error) {
        res.status(500).json({ message: "Failed to convert action item", error: error.message });
    }
};
