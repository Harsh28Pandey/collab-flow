const Team = require("../models/team.model.js");
const User = require("../models/user.model.js");
const Task = require("../models/task.model.js");
const Project = require("../models/project.model.js");
const Group = require("../models/group.model.js");
const Poll = require("../models/poll.model.js");
const Event = require("../models/event.model.js");
const Expense = require("../models/expense.model.js");
const Budget = require("../models/budget.model.js");
const File = require("../models/file.model.js");
const Holiday = require("../models/holiday.model.js");
const Timesheet = require("../models/timesheet.model.js");
const Message = require("../models/message.model.js");

/**
 * Resolve or create a Team document for a user based on their teamId / teamCode.
 * Ensures every authenticated user has a verified teamId.
 */
async function resolveOrCreateTeamForUser(user) {
    if (!user) return null;
    if (user.teamId) {
        const existing = await Team.findById(user.teamId);
        if (existing) return existing;
    }

    if (!user.teamCode) return null;

    let team = await Team.findOne({ code: user.teamCode });
    if (!team) {
        const adminUser =
            user.role === "admin"
                ? user
                : await User.findOne({ teamCode: user.teamCode, role: "admin" });

        const teamUsers = await User.find({ teamCode: user.teamCode }).select("_id");
        team = await Team.create({
            name: user.teamName || adminUser?.teamName || `Team ${user.teamCode}`,
            code: user.teamCode,
            admin: adminUser ? adminUser._id : user._id,
            members: teamUsers.map((u) => u._id),
        });
    } else if (!team.members.some((m) => String(m) === String(user._id))) {
        team.members.push(user._id);
        await team.save();
    }

    if (!user.teamId || String(user.teamId) !== String(team._id)) {
        await User.updateOne({ _id: user._id }, { $set: { teamId: team._id } });
        user.teamId = team._id;
    }

    return team;
}

/**
 * Idempotent startup migration: backfills Team documents and teamId on all
 * existing records so legacy data remains accessible and strictly isolated.
 */
async function runTeamMigration() {
    try {
        const usersWithoutTeamId = await User.find({
            teamCode: { $ne: null },
            $or: [{ teamId: null }, { teamId: { $exists: false } }],
        });

        for (const u of usersWithoutTeamId) {
            await resolveOrCreateTeamForUser(u);
        }

        const teams = await Team.find().lean();
        const codeToTeamId = new Map(teams.map((t) => [t.code, t._id]));

        // Backfill models that already have teamCode
        for (const [code, teamId] of codeToTeamId.entries()) {
            await Promise.all([
                Task.updateMany({ teamCode: code, $or: [{ teamId: null }, { teamId: { $exists: false } }] }, { $set: { teamId } }),
                Project.updateMany({ teamCode: code, $or: [{ teamId: null }, { teamId: { $exists: false } }] }, { $set: { teamId } }),
                Group.updateMany({ teamCode: code, $or: [{ teamId: null }, { teamId: { $exists: false } }] }, { $set: { teamId } }),
                Poll.updateMany({ teamCode: code, $or: [{ teamId: null }, { teamId: { $exists: false } }] }, { $set: { teamId } }),
            ]);
        }

        // Backfill models that only had user/creator references
        const allUsers = await User.find({ teamId: { $ne: null } }).select("_id teamId teamCode").lean();
        const userTeamMap = new Map(allUsers.map((u) => [String(u._id), { teamId: u.teamId, teamCode: u.teamCode }]));

        const backfillByUserField = async (Model, field) => {
            const docs = await Model.find({ $or: [{ teamId: null }, { teamId: { $exists: false } }] }).select(`_id ${field}`).lean();
            for (const doc of docs) {
                const ownerId = doc[field] ? String(doc[field]) : null;
                const info = ownerId ? userTeamMap.get(ownerId) : null;
                if (info) {
                    await Model.updateOne({ _id: doc._id }, { $set: { teamId: info.teamId, teamCode: info.teamCode } });
                }
            }
        };

        await Promise.all([
            backfillByUserField(Event, "createdBy"),
            backfillByUserField(Expense, "createdBy"),
            backfillByUserField(Budget, "createdBy"),
            backfillByUserField(File, "uploadedBy"),
            backfillByUserField(Holiday, "user"),
            backfillByUserField(Timesheet, "employee"),
        ]);

        // Backfill legacy Messages from Group
        const msgsWithoutTeam = await Message.find({ $or: [{ teamId: null }, { teamId: { $exists: false } }] }).select("_id group sender").lean();
        if (msgsWithoutTeam.length > 0) {
            const groups = await Group.find().select("_id teamId teamCode").lean();
            const groupMap = new Map(groups.map((g) => [String(g._id), { teamId: g.teamId, teamCode: g.teamCode }]));
            for (const m of msgsWithoutTeam) {
                const info = (m.group && groupMap.get(String(m.group))) || (m.sender && userTeamMap.get(String(m.sender)));
                if (info && info.teamId) {
                    await Message.updateOne({ _id: m._id }, { $set: { teamId: info.teamId } });
                }
            }
        }
    } catch (err) {
        console.error("Team migration warning:", err.message);
    }
}

module.exports = { resolveOrCreateTeamForUser, runTeamMigration };
