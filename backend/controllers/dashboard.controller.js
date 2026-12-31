const Task = require("../models/task.model.js");
const User = require("../models/user.model.js");
const Conversation = require("../models/conversation.model.js");
const Message = require("../models/message.model.js");
const Meeting = require("../models/meeting.model.js");
const Poll = require("../models/poll.model.js");
const Expense = require("../models/expense.model.js");
const Budget = require("../models/budget.model.js");
const Timesheet = require("../models/timesheet.model.js");
const Holiday = require("../models/holiday.model.js");
const Announcement = require("../models/announcement.model.js");
const ActivityLog = require("../models/activityLog.model.js");
const Notification = require("../models/notification.model.js");
const File = require("../models/file.model.js");
const Event = require("../models/event.model.js");

const getDateWindow = (range = "30d", customFrom = "", customTo = "") => {
    const now = new Date();
    const end = customTo ? new Date(customTo) : new Date(now);
    if (customTo) end.setHours(23, 59, 59, 999);

    let start;
    if (range === "custom" && customFrom) {
        start = new Date(customFrom);
        start.setHours(0, 0, 0, 0);
    } else if (range === "today") {
        start = new Date(now);
        start.setHours(0, 0, 0, 0);
    } else if (range === "7d") {
        start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (range === "90d") {
        start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    } else {
        start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }

    const spanMs = Math.max(end.getTime() - start.getTime(), 24 * 60 * 60 * 1000);
    const prevEnd = new Date(start.getTime() - 1);
    const prevStart = new Date(prevEnd.getTime() - spanMs);

    return { start, end, prevStart, prevEnd };
};

const calcDeltaPct = (curr, prev) => {
    if (!prev && !curr) return 0;
    if (!prev) return 100;
    return Math.round(((curr - prev) / prev) * 100);
};

const getUnreadConversationsCount = async (teamId, userId) => {
    const convs = await Conversation.find({
        teamId,
        archivedBy: { $ne: userId },
        "participants.user": userId,
    })
        .select("_id participants")
        .lean();

    if (!convs.length) return 0;

    const results = await Promise.all(
        convs.map(async (c) => {
            const me = c.participants.find((p) => String(p.user) === String(userId));
            const lastRead = me?.lastReadAt || new Date(0);
            const hasUnread = await Message.exists({
                conversationId: c._id,
                sender: { $ne: userId },
                deletedAt: null,
                createdAt: { $gt: lastRead },
            });
            return hasUnread ? 1 : 0;
        })
    );
    return results.reduce((sum, v) => sum + v, 0);
};

const getSmartNotificationSummary = async (teamId, user) => {
    const userId = user._id;
    const unreadSince =
        user.teamHubActivityReadAt ||
        user.createdAt ||
        new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [unreadNotifications, unreadConversations, unreadAnnouncements, unreadActivities] =
        await Promise.all([
            Notification.countDocuments({ teamId, recipient: userId, isRead: false }),
            getUnreadConversationsCount(teamId, userId),
            Announcement.countDocuments({
                teamId,
                status: "published",
                $or: [{ targetType: "all" }, { recipients: userId }],
                readBy: { $ne: userId },
            }),
            ActivityLog.countDocuments({
                teamId,
                actor: { $ne: userId },
                readBy: { $ne: userId },
                createdAt: { $gt: unreadSince },
            }),
        ]);

    return {
        unreadNotifications,
        unreadConversations,
        unreadAnnouncements,
        unreadActivities,
    };
};

// ==================== ADMIN DASHBOARD ====================
exports.getAdminDashboard = async (req, res) => {
    try {
        const teamId = req.teamId;
        const range = req.query.range || req.user?.dashboardPreferences?.dateRange || "30d";
        const { start, end, prevStart, prevEnd } = getDateWindow(range, req.query.from, req.query.to);
        const now = new Date();
        const activeThreshold = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        const monthNum = now.getMonth() + 1;
        const yearNum = now.getFullYear();
        const monthStart = new Date(yearNum, now.getMonth(), 1);
        const monthEnd = new Date(yearNum, now.getMonth() + 1, 0, 23, 59, 59, 999);

        const [
            members,
            allTasks,
            activeGroupsCount,
            activePollsCount,
            upcomingMeetings,
            expensesInRange,
            prevExpensesAgg,
            monthExpenses,
            monthBudgets,
            pendingTimesheets,
            pendingHolidays,
            scheduledAnnouncements,
            recentActivities,
            totalFiles,
            smartNotifications,
        ] = await Promise.all([
            User.find({ teamId })
                .select("name email profileImageUrl role status isVerified isLoggedIn lastSeen createdAt")
                .lean(),
            Task.find({ teamId })
                .populate("assignedTo", "name email profileImageUrl")
                .populate("project", "name")
                .sort({ createdAt: -1 })
                .lean(),
            Conversation.countDocuments({ teamId, type: "group" }),
            Poll.countDocuments({ teamId, status: "active" }),
            Meeting.find({
                teamId,
                status: { $in: ["scheduled", "starting", "ongoing"] },
                startTime: { $gte: new Date(now.getTime() - 2 * 60 * 60 * 1000) },
            })
                .populate("organizer", "name profileImageUrl")
                .sort({ startTime: 1 })
                .limit(10)
                .lean(),
            Expense.find({ teamId, date: { $gte: start, $lte: end } })
                .sort({ date: -1 })
                .lean(),
            Expense.aggregate([
                { $match: { teamId, date: { $gte: prevStart, $lte: prevEnd } } },
                { $group: { _id: null, total: { $sum: "$amount" } } },
            ]),
            Expense.find({ teamId, date: { $gte: monthStart, $lte: monthEnd } }).lean(),
            Budget.find({ teamId, month: monthNum, year: yearNum }).lean(),
            Timesheet.find({ teamId, status: "Pending", isDeleted: { $ne: true } })
                .populate("employee", "name email profileImageUrl")
                .sort({ date: -1 })
                .limit(10)
                .lean(),
            Holiday.find({ teamId, status: "Pending" })
                .populate("user", "name email profileImageUrl")
                .sort({ fromDate: 1 })
                .limit(10)
                .lean(),
            Announcement.find({ teamId, status: "scheduled", scheduledFor: { $gte: now } })
                .sort({ scheduledFor: 1 })
                .limit(6)
                .lean(),
            ActivityLog.find({ teamId })
                .populate("actor", "name email profileImageUrl role")
                .sort({ createdAt: -1 })
                .limit(15)
                .lean(),
            File.countDocuments({ teamId }),
            getSmartNotificationSummary(teamId, req.user),
        ]);

        // Members breakdown
        const verifiedMembers = members.filter((m) => m.isVerified !== false && m.status !== "suspended");
        const pendingInvitations = members.filter((m) => m.isVerified === false).length;
        const activeMembers = verifiedMembers.filter(
            (m) => m.isLoggedIn || (m.lastSeen && new Date(m.lastSeen) >= activeThreshold)
        ).length;
        const inactiveMembers = Math.max(0, verifiedMembers.length - activeMembers);

        // Tasks in range + previous period comparison
        const tasksInRange = allTasks.filter((t) => {
            const d = new Date(t.createdAt);
            return d >= start && d <= end;
        });
        const prevTasks = allTasks.filter((t) => {
            const d = new Date(t.createdAt);
            return d >= prevStart && d <= prevEnd;
        });

        const completedTasks = allTasks.filter((t) => t.status === "Completed").length;
        const pendingTasks = allTasks.filter((t) => t.status === "Pending").length;
        const inProgressTasks = allTasks.filter((t) => t.status === "In Progress").length;
        const overdueTasksList = allTasks.filter(
            (t) => t.status !== "Completed" && t.dueDate && new Date(t.dueDate) < now
        );
        const overdueTasks = overdueTasksList.length;

        const completedInRange = allTasks.filter(
            (t) => t.status === "Completed" && new Date(t.updatedAt) >= start && new Date(t.updatedAt) <= end
        ).length;
        const prevCompleted = allTasks.filter(
            (t) => t.status === "Completed" && new Date(t.updatedAt) >= prevStart && new Date(t.updatedAt) <= prevEnd
        ).length;

        const totalExpenses = expensesInRange.reduce((s, e) => s + (e.amount || 0), 0);
        const prevExpenses = prevExpensesAgg[0]?.total || 0;

        // Productivity & trends (daily/bucketed over window, max 12 points)
        const bucketCount = range === "today" ? 6 : range === "7d" ? 7 : 8;
        const spanMs = Math.max(end.getTime() - start.getTime(), 6 * 60 * 60 * 1000);
        const stepMs = spanMs / bucketCount;
        const trend = Array.from({ length: bucketCount }, (_, i) => {
            const bStart = new Date(start.getTime() + i * stepMs);
            const bEnd = new Date(start.getTime() + (i + 1) * stepMs);
            const created = allTasks.filter((t) => {
                const d = new Date(t.createdAt);
                return d >= bStart && d <= bEnd;
            }).length;
            const completed = allTasks.filter((t) => {
                const d = new Date(t.updatedAt);
                return t.status === "Completed" && d >= bStart && d <= bEnd;
            }).length;
            const label =
                range === "today"
                    ? bStart.toLocaleTimeString("en-US", { hour: "numeric" })
                    : bStart.toLocaleDateString("en-US", { month: "short", day: "numeric" });
            return { label, created, completed };
        });

        // Member productivity & Leaderboard
        const memberStatsMap = new Map();
        for (const m of verifiedMembers) {
            memberStatsMap.set(String(m._id), {
                _id: m._id,
                name: m.name,
                email: m.email,
                profileImageUrl: m.profileImageUrl || "",
                role: m.role,
                completedTasks: 0,
                pendingTasks: 0,
                inProgressTasks: 0,
                overdueTasks: 0,
                onTimeCompleted: 0,
            });
        }

        for (const t of allTasks) {
            const assignees = Array.isArray(t.assignedTo) ? t.assignedTo : [];
            const isOverdue = t.status !== "Completed" && t.dueDate && new Date(t.dueDate) < now;
            const isOnTime =
                t.status === "Completed" && (!t.dueDate || new Date(t.updatedAt) <= new Date(t.dueDate));
            for (const a of assignees) {
                const key = String(a._id || a);
                const entry = memberStatsMap.get(key);
                if (!entry) continue;
                if (t.status === "Completed") {
                    entry.completedTasks += 1;
                    if (isOnTime) entry.onTimeCompleted += 1;
                } else if (t.status === "In Progress") {
                    entry.inProgressTasks += 1;
                } else {
                    entry.pendingTasks += 1;
                }
                if (isOverdue) entry.overdueTasks += 1;
            }
        }

        const rawMembersList = Array.from(memberStatsMap.values());
        const maxCompleted = Math.max(1, ...rawMembersList.map((m) => m.completedTasks));
        const leaderboard = rawMembersList
            .map((m) => {
                const totalAssigned = m.completedTasks + m.pendingTasks + m.inProgressTasks;
                const onTimeRate =
                    m.completedTasks > 0 ? Math.round((m.onTimeCompleted / m.completedTasks) * 100) : 0;
                const volumeScore = Math.round((m.completedTasks / maxCompleted) * 30);
                const completionRatio =
                    totalAssigned > 0 ? Math.round((m.completedTasks / totalAssigned) * 20) : 0;
                const score = Math.min(100, Math.round(onTimeRate * 0.5) + volumeScore + completionRatio);
                return {
                    ...m,
                    totalAssigned,
                    onTimeRate,
                    score,
                };
            })
            .sort((a, b) => b.score - a.score || b.completedTasks - a.completedTasks);

        // Overdue distribution by priority
        const overdueDistribution = ["High", "Medium", "Low"].map((priority) => ({
            priority,
            count: overdueTasksList.filter((t) => t.priority === priority).length,
        }));

        // Completion & health metrics
        const completionRate = allTasks.length
            ? Math.round((completedTasks / allTasks.length) * 100)
            : 0;
        const overdueRate = allTasks.length
            ? Math.round((overdueTasks / allTasks.length) * 100)
            : 0;
        const totalCompletedAll = allTasks.filter((t) => t.status === "Completed");
        const onTimeAll = totalCompletedAll.filter(
            (t) => !t.dueDate || new Date(t.updatedAt) <= new Date(t.dueDate)
        ).length;
        const teamOnTimeRate = totalCompletedAll.length
            ? Math.round((onTimeAll / totalCompletedAll.length) * 100)
            : 0;

        const next7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
        const upcomingTaskDeadlines = allTasks
            .filter(
                (t) =>
                    t.status !== "Completed" &&
                    t.dueDate &&
                    new Date(t.dueDate) >= now &&
                    new Date(t.dueDate) <= next7Days
            )
            .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
            .slice(0, 8);

        const healthAlerts = [];
        if (overdueRate >= 20) {
            healthAlerts.push({
                level: "warning",
                message: `${overdueRate}% of team tasks are overdue (${overdueTasks} tasks).`,
                link: "/admin/tasks",
            });
        }
        if (pendingTimesheets.length + pendingHolidays.length > 0) {
            healthAlerts.push({
                level: "info",
                message: `${pendingTimesheets.length + pendingHolidays.length} approval request(s) awaiting review.`,
                link: "/admin/timesheet",
            });
        }
        if (inactiveMembers > 0) {
            healthAlerts.push({
                level: "neutral",
                message: `${inactiveMembers} verified member(s) have not been active in the last 7 days.`,
                link: "/admin/teammates",
            });
        }

        // Upcoming events merged
        const upcomingEvents = [
            ...upcomingMeetings.map((m) => ({
                id: m._id,
                type: "meeting",
                title: m.title,
                date: m.startTime,
                meta: m.status,
                link: `/admin/team-meetings?m=${m._id}`,
            })),
            ...upcomingTaskDeadlines.map((t) => ({
                id: t._id,
                type: "deadline",
                title: t.title,
                date: t.dueDate,
                meta: `${t.priority} priority`,
                link: `/admin/tasks`,
            })),
            ...scheduledAnnouncements.map((a) => ({
                id: a._id,
                type: "announcement",
                title: a.title,
                date: a.scheduledFor,
                meta: a.priority,
                link: `/admin/team-hub?tab=announcements`,
            })),
        ]
            .sort((a, b) => new Date(a.date) - new Date(b.date))
            .slice(0, 12);

        // Finance & budget
        const budgetTotal = monthBudgets.reduce((s, b) => s + (b.amount || 0), 0);
        const monthSpent = monthExpenses.reduce((s, e) => s + (e.amount || 0), 0);
        const remainingBudget = Math.max(0, budgetTotal - monthSpent);
        const utilizationPct = budgetTotal > 0 ? Math.min(100, Math.round((monthSpent / budgetTotal) * 100)) : 0;

        const categoryMap = new Map();
        for (const e of expensesInRange) {
            categoryMap.set(e.category, (categoryMap.get(e.category) || 0) + (e.amount || 0));
        }
        const categoryBreakdown = Array.from(categoryMap.entries())
            .map(([category, amount]) => ({ category, amount }))
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 6);

        res.status(200).json({
            range,
            overview: {
                totalMembers: verifiedMembers.length,
                activeMembers,
                pendingInvitations,
                totalTasks: allTasks.length,
                tasksInRange: tasksInRange.length,
                completedTasks,
                pendingTasks,
                inProgressTasks,
                overdueTasks,
                activeGroups: activeGroupsCount,
                activePolls: activePollsCount,
                upcomingMeetings: upcomingMeetings.length,
                totalExpenses,
                pendingTimesheets: pendingTimesheets.length,
                pendingHolidays: pendingHolidays.length,
                totalFiles,
                deltas: {
                    tasksPct: calcDeltaPct(tasksInRange.length, prevTasks.length),
                    completedPct: calcDeltaPct(completedInRange, prevCompleted),
                    expensesPct: calcDeltaPct(totalExpenses, prevExpenses),
                },
            },
            productivity: {
                completionRate,
                onTimeRate: teamOnTimeRate,
                trend,
                statusDistribution: [
                    { status: "Pending", count: pendingTasks },
                    { status: "In Progress", count: inProgressTasks },
                    { status: "Completed", count: completedTasks },
                ],
                priorityDistribution: ["Low", "Medium", "High"].map((p) => ({
                    priority: p,
                    count: allTasks.filter((t) => t.priority === p).length,
                })),
                memberBreakdown: leaderboard.slice(0, 8).map((m) => ({
                    name: m.name.split(" ")[0],
                    completed: m.completedTasks,
                    pending: m.pendingTasks + m.inProgressTasks,
                })),
                overdueDistribution,
            },
            leaderboard,
            leaderboardFormula:
                "Score (0–100) = 50% On-Time Rate + 30% Completed Volume (relative to team max) + 20% Personal Completion Ratio.",
            recentActivities,
            health: {
                activeMembers,
                inactiveMembers,
                backlogCount: pendingTasks + inProgressTasks,
                overdueRate,
                pendingApprovals: pendingTimesheets.length + pendingHolidays.length,
                upcomingDeadlinesCount: upcomingTaskDeadlines.length,
                recentEngagementCount: recentActivities.length,
                alerts: healthAlerts,
            },
            upcomingEvents,
            approvals: {
                timesheets: pendingTimesheets,
                holidays: pendingHolidays,
            },
            finance: {
                totalExpenses,
                monthSpent,
                budgetTotal,
                remainingBudget,
                utilizationPct,
                categoryBreakdown,
                recentTransactions: expensesInRange.slice(0, 5),
            },
            smartNotifications,
            recentTasks: allTasks.slice(0, 8),
            preferences: req.user?.dashboardPreferences || {
                hiddenWidgets: [],
                widgetOrder: [],
                dateRange: "30d",
            },
        });
    } catch (error) {
        res.status(500).json({ message: "Failed to load admin dashboard", error: error.message });
    }
};

// ==================== USER DASHBOARD ====================
exports.getUserDashboard = async (req, res) => {
    try {
        const teamId = req.teamId;
        const userId = req.user._id;
        const range = req.query.range || "30d";
        const { start, end, prevStart, prevEnd } = getDateWindow(range, req.query.from, req.query.to);
        const now = new Date();
        const todayStart = new Date(now);
        todayStart.setHours(0, 0, 0, 0);
        const todayEnd = new Date(now);
        todayEnd.setHours(23, 59, 59, 999);
        const weekEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

        const [
            myTasks,
            myGroups,
            teamMembersCount,
            activePolls,
            recentFiles,
            upcomingMeetings,
            recentAnnouncements,
            teamEvents,
            personalActivities,
            smartNotifications,
        ] = await Promise.all([
            Task.find({ teamId, assignedTo: userId })
                .populate("project", "name")
                .sort({ dueDate: 1 })
                .lean(),
            Conversation.find({ teamId, type: "group", "participants.user": userId })
                .select("name description avatar participants updatedAt")
                .sort({ updatedAt: -1 })
                .limit(6)
                .lean(),
            User.countDocuments({ teamId, status: { $ne: "suspended" }, isVerified: { $ne: false } }),
            Poll.find({ teamId, status: "active" })
                .select("question expiry options")
                .sort({ createdAt: -1 })
                .limit(4)
                .lean(),
            File.find({ teamId })
                .select("name fileType size createdAt")
                .sort({ createdAt: -1 })
                .limit(5)
                .lean(),
            Meeting.find({
                teamId,
                status: { $in: ["scheduled", "starting", "ongoing"] },
                $or: [{ visibility: "team" }, { "participants.user": userId }, { organizer: userId }],
                startTime: { $gte: new Date(now.getTime() - 2 * 60 * 60 * 1000) },
            })
                .select("title startTime durationMinutes status meetingType")
                .sort({ startTime: 1 })
                .limit(8)
                .lean(),
            Announcement.find({
                teamId,
                status: "published",
                $or: [{ targetType: "all" }, { recipients: userId }],
            })
                .populate("author", "name profileImageUrl")
                .sort({ pinned: -1, publishedAt: -1 })
                .limit(5)
                .lean(),
            Event.find({ teamId, date: { $gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) } })
                .sort({ date: 1 })
                .limit(20)
                .lean(),
            ActivityLog.find({ teamId, actor: userId })
                .populate("actor", "name profileImageUrl role")
                .sort({ createdAt: -1 })
                .limit(20)
                .lean(),
            getSmartNotificationSummary(teamId, req.user),
        ]);

        const completedTasksList = myTasks.filter((t) => t.status === "Completed");
        const pendingTasksList = myTasks.filter((t) => t.status === "Pending");
        const inProgressTasksList = myTasks.filter((t) => t.status === "In Progress");
        const overdueTasksList = myTasks.filter(
            (t) => t.status !== "Completed" && t.dueDate && new Date(t.dueDate) < now
        );
        const dueTodayCount = myTasks.filter(
            (t) =>
                t.status !== "Completed" &&
                t.dueDate &&
                new Date(t.dueDate) >= todayStart &&
                new Date(t.dueDate) <= todayEnd
        ).length;
        const dueThisWeekCount = myTasks.filter(
            (t) =>
                t.status !== "Completed" &&
                t.dueDate &&
                new Date(t.dueDate) >= todayStart &&
                new Date(t.dueDate) <= weekEnd
        ).length;

        const completedInRange = completedTasksList.filter(
            (t) => new Date(t.updatedAt) >= start && new Date(t.updatedAt) <= end
        ).length;
        const prevCompleted = completedTasksList.filter(
            (t) => new Date(t.updatedAt) >= prevStart && new Date(t.updatedAt) <= prevEnd
        ).length;

        const completionRate = myTasks.length
            ? Math.round((completedTasksList.length / myTasks.length) * 100)
            : 0;

        // Weekly completion trend (last 6 weeks)
        const weeklyTrend = Array.from({ length: 6 }, (_, idx) => {
            const wEnd = new Date(now.getTime() - (5 - idx) * 7 * 24 * 60 * 60 * 1000);
            const wStart = new Date(wEnd.getTime() - 7 * 24 * 60 * 60 * 1000);
            const completed = completedTasksList.filter((t) => {
                const d = new Date(t.updatedAt);
                return d >= wStart && d <= wEnd;
            }).length;
            const assigned = myTasks.filter((t) => {
                const d = new Date(t.createdAt);
                return d >= wStart && d <= wEnd;
            }).length;
            return {
                label: wStart.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
                completed,
                created: assigned,
            };
        });

        // Workload grouping
        const workload = {
            byPriority: {
                High: myTasks.filter((t) => t.status !== "Completed" && t.priority === "High").length,
                Medium: myTasks.filter((t) => t.status !== "Completed" && t.priority === "Medium").length,
                Low: myTasks.filter((t) => t.status !== "Completed" && t.priority === "Low").length,
            },
            byDeadline: {
                overdue: overdueTasksList.length,
                dueToday: dueTodayCount,
                thisWeek: Math.max(0, dueThisWeekCount - dueTodayCount),
                later: myTasks.filter(
                    (t) => t.status !== "Completed" && (!t.dueDate || new Date(t.dueDate) > weekEnd)
                ).length,
            },
        };

        // Upcoming deadlines
        const upcomingDeadlines = myTasks
            .filter((t) => t.status !== "Completed" && t.dueDate)
            .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
            .slice(0, 8)
            .map((t) => ({
                _id: t._id,
                title: t.title,
                priority: t.priority,
                status: t.status,
                dueDate: t.dueDate,
                projectName: t.project?.name || "",
                isOverdue: new Date(t.dueDate) < now,
            }));

        // Calendar events (user-relevant only)
        const calendarEvents = [
            ...myTasks
                .filter((t) => t.dueDate)
                .map((t) => ({
                    id: `task-${t._id}`,
                    title: t.title,
                    type: "task",
                    date: t.dueDate,
                    status: t.status,
                    priority: t.priority,
                    link: `/user/task-details/${t._id}`,
                })),
            ...upcomingMeetings.map((m) => ({
                id: `meeting-${m._id}`,
                title: m.title,
                type: "meeting",
                date: m.startTime,
                status: m.status,
                link: `/user/team-meetings?m=${m._id}`,
            })),
            ...recentAnnouncements.map((a) => ({
                id: `ann-${a._id}`,
                title: a.title,
                type: "announcement",
                date: a.publishedAt || a.createdAt,
                status: a.priority,
                link: `/user/team-hub?tab=announcements`,
            })),
            ...teamEvents.map((ev) => ({
                id: `event-${ev._id}`,
                title: ev.title,
                type: (ev.type || "event").toLowerCase(),
                date: ev.date,
                time: ev.time,
                link: `/user/calendar`,
            })),
        ];

        // Real persistent achievements calculated from actual DB state
        const sortedCompleted = [...completedTasksList].sort(
            (a, b) => new Date(a.updatedAt) - new Date(b.updatedAt)
        );
        const onTimeCount = completedTasksList.filter(
            (t) => !t.dueDate || new Date(t.updatedAt) <= new Date(t.dueDate)
        ).length;

        const achievements = [
            {
                id: "first_task",
                title: "First Task Completed",
                description: "Complete your first assigned task.",
                current: Math.min(1, sortedCompleted.length),
                target: 1,
                unlocked: sortedCompleted.length >= 1,
                unlockedAt: sortedCompleted[0]?.updatedAt || null,
            },
            {
                id: "ten_tasks",
                title: "Momentum Builder",
                description: "Complete 10 assigned tasks.",
                current: Math.min(10, sortedCompleted.length),
                target: 10,
                unlocked: sortedCompleted.length >= 10,
                unlockedAt: sortedCompleted[9]?.updatedAt || null,
            },
            {
                id: "fifty_tasks",
                title: "Execution Veteran",
                description: "Complete 50 assigned tasks.",
                current: Math.min(50, sortedCompleted.length),
                target: 50,
                unlocked: sortedCompleted.length >= 50,
                unlockedAt: sortedCompleted[49]?.updatedAt || null,
            },
            {
                id: "ontime_streak",
                title: "On-Time Finisher",
                description: "Complete 5 tasks on or before their due date.",
                current: Math.min(5, onTimeCount),
                target: 5,
                unlocked: onTimeCount >= 5,
                unlockedAt: onTimeCount >= 5 ? sortedCompleted[4]?.updatedAt || null : null,
            },
            {
                id: "group_member",
                title: "Team Collaborator",
                description: "Participate in at least 1 team group.",
                current: Math.min(1, myGroups.length),
                target: 1,
                unlocked: myGroups.length >= 1,
                unlockedAt: myGroups[0]?.updatedAt || null,
            },
            {
                id: "active_contributor",
                title: "Active Contributor",
                description: "Record 15 workspace activities.",
                current: Math.min(15, personalActivities.length),
                target: 15,
                unlocked: personalActivities.length >= 15,
                unlockedAt: personalActivities[14]?.createdAt || null,
            },
        ];

        res.status(200).json({
            range,
            overview: {
                totalAssigned: myTasks.length,
                completedTasks: completedTasksList.length,
                pendingTasks: pendingTasksList.length,
                inProgressTasks: inProgressTasksList.length,
                overdueTasks: overdueTasksList.length,
                completionRate,
                dueToday: dueTodayCount,
                dueThisWeek: dueThisWeekCount,
                completedDeltaPct: calcDeltaPct(completedInRange, prevCompleted),
            },
            progress: {
                statusDistribution: [
                    { status: "Pending", count: pendingTasksList.length },
                    { status: "In Progress", count: inProgressTasksList.length },
                    { status: "Completed", count: completedTasksList.length },
                ],
                priorityDistribution: ["Low", "Medium", "High"].map((p) => ({
                    priority: p,
                    count: myTasks.filter((t) => t.priority === p).length,
                })),
                weeklyTrend,
            },
            upcomingDeadlines,
            workload,
            workspace: {
                myGroups,
                teamMembersCount,
                activePolls,
                recentFiles,
                upcomingMeetings,
                recentAnnouncements,
            },
            calendarEvents,
            personalActivities,
            achievements,
            smartNotifications,
            recentTasks: myTasks.slice(0, 8),
        });
    } catch (error) {
        res.status(500).json({ message: "Failed to load user dashboard", error: error.message });
    }
};

exports.updateDashboardPreferences = async (req, res) => {
    try {
        const { hiddenWidgets, widgetOrder, dateRange } = req.body || {};
        const update = {};
        if (Array.isArray(hiddenWidgets)) update["dashboardPreferences.hiddenWidgets"] = hiddenWidgets;
        if (Array.isArray(widgetOrder)) update["dashboardPreferences.widgetOrder"] = widgetOrder;
        if (["today", "7d", "30d", "90d"].includes(dateRange)) {
            update["dashboardPreferences.dateRange"] = dateRange;
        }
        const user = await User.findByIdAndUpdate(req.user._id, { $set: update }, { new: true }).select(
            "dashboardPreferences"
        );
        res.status(200).json({ preferences: user.dashboardPreferences });
    } catch (error) {
        res.status(500).json({ message: "Failed to update dashboard preferences", error: error.message });
    }
};
