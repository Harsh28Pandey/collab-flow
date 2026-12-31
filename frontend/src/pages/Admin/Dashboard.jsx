import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import moment from "moment";
import toast from "react-hot-toast";
import {
    Users, UserCheck, UserPlus, CheckSquare, CheckCircle2, Clock, AlertTriangle,
    Hash, BarChart3, Video, Wallet, FileCheck2, RefreshCw, SlidersHorizontal,
    TrendingUp, TrendingDown, Award, Activity, HeartPulse, CalendarClock,
    ShieldCheck, ArrowUp, ArrowDown,
    RotateCcw, X, Check, XCircle, Loader2, Info
} from "lucide-react";
import DashboardLayout from "../../components/layouts/DashboardLayout.jsx";
import { useUserAuth } from "../../hooks/useUserAuth.jsx";
import { UserContext } from "../../context/userContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { addThousandSeparator } from "../../utils/helper.js";
import CustomPieChart from "../../components/Charts/CustomPieChart.jsx";
import TaskListTable from "../../components/TaskListTable.jsx";
import DashboardWidget from "../../components/Dashboard/DashboardWidget.jsx";
import GlobalDashboardSearch from "../../components/Dashboard/GlobalDashboardSearch.jsx";
import SmartNotificationSummary from "../../components/Dashboard/SmartNotificationSummary.jsx";
import {
    ProductivityTrendChart,
    MemberBreakdownBarChart,
} from "../../components/Dashboard/ProductivityTrendChart.jsx";

const PIE_COLORS = ["#f59e0b", "#8b5cf6", "#10b981"];

const DEFAULT_WIDGETS = [
    { id: "productivity", label: "Team Productivity Analytics" },
    { id: "leaderboard", label: "Team Performance Leaderboard" },
    { id: "activity", label: "Recent Team Activity" },
    { id: "health", label: "Team Health Overview" },
    { id: "events", label: "Upcoming Events & Deadlines" },
    { id: "approvals", label: "Administrative Approval Center" },
    { id: "finance", label: "Expense & Budget Overview" },
    { id: "recentTasks", label: "Recent Tasks" },
];

const Dashboard = () => {
    useUserAuth();
    const { user } = useContext(UserContext);
    const { socket } = useSocket() || {};
    const navigate = useNavigate();

    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");

    const [range, setRange] = useState("30d");
    const [customFrom, setCustomFrom] = useState("");
    const [customTo, setCustomTo] = useState("");

    const [actFilter, setActFilter] = useState("all");
    const [leaderSort, setLeaderSort] = useState("score");
    const [processingApproval, setProcessingApproval] = useState(null);

    // Customization state
    const [customizeOpen, setCustomizeOpen] = useState(false);
    const [hiddenWidgets, setHiddenWidgets] = useState([]);
    const [widgetOrder, setWidgetOrder] = useState(DEFAULT_WIDGETS.map((w) => w.id));
    const [savingPrefs, setSavingPrefs] = useState(false);

    const refreshTimerRef = useRef(null);

    const fetchAdminDashboard = useCallback(
        async (silent = false) => {
            try {
                if (silent) setRefreshing(true);
                else setLoading(true);
                setError("");
                const res = await axiosInstance.get(API_PATHS.WORKSPACE.DASHBOARD_ADMIN, {
                    params: {
                        range,
                        from: range === "custom" ? customFrom || undefined : undefined,
                        to: range === "custom" ? customTo || undefined : undefined,
                    },
                });
                setData(res.data);
                if (res.data?.preferences) {
                    const prefs = res.data.preferences;
                    if (Array.isArray(prefs.hiddenWidgets)) setHiddenWidgets(prefs.hiddenWidgets);
                    if (Array.isArray(prefs.widgetOrder) && prefs.widgetOrder.length > 0) {
                        const validIds = DEFAULT_WIDGETS.map((w) => w.id);
                        const merged = [
                            ...prefs.widgetOrder.filter((id) => validIds.includes(id)),
                            ...validIds.filter((id) => !prefs.widgetOrder.includes(id)),
                        ];
                        setWidgetOrder(merged);
                    }
                }
            } catch (err) {
                setError(err.response?.data?.message || "Failed to load admin dashboard");
            } finally {
                setLoading(false);
                setRefreshing(false);
            }
        },
        [range, customFrom, customTo]
    );

    useEffect(() => {
        fetchAdminDashboard(false);
    }, [fetchAdminDashboard]);

    useEffect(() => {
        if (!socket) return;
        const scheduleRefresh = () => {
            clearTimeout(refreshTimerRef.current);
            refreshTimerRef.current = setTimeout(() => fetchAdminDashboard(true), 800);
        };
        socket.on("activity:new", scheduleRefresh);
        socket.on("announcement:new", scheduleRefresh);
        socket.on("notification:new", scheduleRefresh);
        return () => {
            clearTimeout(refreshTimerRef.current);
            socket.off("activity:new", scheduleRefresh);
            socket.off("announcement:new", scheduleRefresh);
            socket.off("notification:new", scheduleRefresh);
        };
    }, [socket, fetchAdminDashboard]);

    const handleApprovalAction = async (kind, id, action) => {
        try {
            setProcessingApproval(`${kind}-${id}`);
            if (kind === "timesheet") {
                const url =
                    action === "approve"
                        ? `/api/timesheets/approve/${id}`
                        : `/api/timesheets/reject/${id}`;
                await axiosInstance.put(url, {
                    adminRemark: action === "approve" ? "Approved from Dashboard" : "Rejected from Dashboard",
                });
            } else {
                await axiosInstance.put(API_PATHS.HOLIDAYS.REVIEW(id), {
                    status: action === "approve" ? "Approved" : "Rejected",
                    adminRemarks: action === "approve" ? "Approved from Dashboard" : "Rejected from Dashboard",
                });
            }
            toast.success(`Request ${action === "approve" ? "approved" : "rejected"}`);
            fetchAdminDashboard(true);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to process approval");
        } finally {
            setProcessingApproval(null);
        }
    };

    const handleSavePreferences = async () => {
        try {
            setSavingPrefs(true);
            await axiosInstance.patch(API_PATHS.WORKSPACE.DASHBOARD_PREFERENCES, {
                hiddenWidgets,
                widgetOrder,
                dateRange: range === "custom" ? "30d" : range,
            });
            toast.success("Dashboard layout saved");
            setCustomizeOpen(false);
        } catch {
            toast.error("Failed to save dashboard preferences");
        } finally {
            setSavingPrefs(false);
        }
    };

    const handleResetPreferences = async () => {
        const defaultOrder = DEFAULT_WIDGETS.map((w) => w.id);
        setHiddenWidgets([]);
        setWidgetOrder(defaultOrder);
        try {
            await axiosInstance.patch(API_PATHS.WORKSPACE.DASHBOARD_PREFERENCES, {
                hiddenWidgets: [],
                widgetOrder: defaultOrder,
                dateRange: "30d",
            });
            toast.success("Restored default layout");
            setCustomizeOpen(false);
        } catch {
            toast.error("Failed to reset preferences");
        }
    };

    const moveWidget = (id, dir) => {
        const idx = widgetOrder.indexOf(id);
        if (idx < 0) return;
        const target = idx + dir;
        if (target < 0 || target >= widgetOrder.length) return;
        const next = [...widgetOrder];
        [next[idx], next[target]] = [next[target], next[idx]];
        setWidgetOrder(next);
    };

    const sortedLeaderboard = useMemo(() => {
        const list = [...(data?.leaderboard || [])];
        if (leaderSort === "completed") return list.sort((a, b) => b.completedTasks - a.completedTasks);
        if (leaderSort === "ontime") return list.sort((a, b) => b.onTimeRate - a.onTimeRate);
        return list.sort((a, b) => b.score - a.score);
    }, [data?.leaderboard, leaderSort]);

    const filteredActivities = useMemo(() => {
        const list = data?.recentActivities || [];
        if (actFilter === "all") return list;
        return list.filter((a) => (a.type || "").toLowerCase().startsWith(actFilter));
    }, [data?.recentActivities, actFilter]);

    const ov = data?.overview || {};
    const kpiCards = [
        { label: "Team Members", value: ov.totalMembers || 0, icon: Users, accent: "text-cyan-400 bg-cyan-500/10" },
        { label: "Active Members", value: ov.activeMembers || 0, icon: UserCheck, accent: "text-emerald-400 bg-emerald-500/10" },
        { label: "Pending Invites", value: ov.pendingInvitations || 0, icon: UserPlus, accent: "text-amber-400 bg-amber-500/10" },
        { label: "Total Tasks", value: ov.totalTasks || 0, delta: ov.deltas?.tasksPct, icon: CheckSquare, accent: "text-blue-400 bg-blue-500/10" },
        { label: "Completed Tasks", value: ov.completedTasks || 0, delta: ov.deltas?.completedPct, icon: CheckCircle2, accent: "text-emerald-400 bg-emerald-500/10" },
        { label: "Pending Tasks", value: (ov.pendingTasks || 0) + (ov.inProgressTasks || 0), icon: Clock, accent: "text-purple-400 bg-purple-500/10" },
        { label: "Overdue Tasks", value: ov.overdueTasks || 0, icon: AlertTriangle, accent: "text-rose-400 bg-rose-500/10" },
        { label: "Active Groups", value: ov.activeGroups || 0, icon: Hash, accent: "text-cyan-400 bg-cyan-500/10" },
        { label: "Active Polls", value: ov.activePolls || 0, icon: BarChart3, accent: "text-indigo-400 bg-indigo-500/10" },
        { label: "Upcoming Meetings", value: ov.upcomingMeetings || 0, icon: Video, accent: "text-purple-400 bg-purple-500/10" },
        { label: "Team Expenses", value: `$${addThousandSeparator(Math.round(ov.totalExpenses || 0))}`, delta: ov.deltas?.expensesPct, icon: Wallet, accent: "text-amber-400 bg-amber-500/10" },
        { label: "Pending Approvals", value: (ov.pendingTimesheets || 0) + (ov.pendingHolidays || 0), icon: FileCheck2, accent: "text-rose-400 bg-rose-500/10" },
    ];

    const isVisible = (id) => !hiddenWidgets.includes(id);

    const renderWidget = (id) => {
        if (!isVisible(id)) return null;

        if (id === "productivity") {
            return (
                <DashboardWidget
                    key={id}
                    title="Team Productivity Analytics"
                    subtitle={`Overall completion ${data?.productivity?.completionRate || 0}% • On-time rate ${data?.productivity?.onTimeRate || 0}%`}
                    icon={TrendingUp}
                    actionLabel="Manage Tasks"
                    onAction={() => navigate("/admin/tasks")}
                    className="lg:col-span-2"
                >
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                        <div className="lg:col-span-2 space-y-2">
                            <p className="text-xs font-semibold text-zinc-300">Task Creation vs Completion Trend</p>
                            <ProductivityTrendChart data={data?.productivity?.trend || []} height={230} />
                        </div>
                        <div className="space-y-2">
                            <p className="text-xs font-semibold text-zinc-300">Status Distribution</p>
                            <CustomPieChart data={data?.productivity?.statusDistribution || []} colors={PIE_COLORS} />
                        </div>
                    </div>

                    <div className="mt-6 pt-5 border-t border-white/5">
                        <p className="text-xs font-semibold text-zinc-300 mb-2">
                            Tasks Completed vs Pending by Member (click bar to inspect tasks)
                        </p>
                        <MemberBreakdownBarChart
                            data={data?.productivity?.memberBreakdown || []}
                            height={210}
                            onBarClick={() => navigate("/admin/tasks")}
                        />
                    </div>
                </DashboardWidget>
            );
        }

        if (id === "leaderboard") {
            return (
                <DashboardWidget
                    key={id}
                    title="Team Performance Leaderboard"
                    subtitle="Transparent multi-factor contribution score"
                    icon={Award}
                    empty={sortedLeaderboard.length === 0}
                    emptyMessage="No verified team members yet."
                    headerRight={
                        <select
                            value={leaderSort}
                            onChange={(e) => setLeaderSort(e.target.value)}
                            className="px-2.5 py-1.5 rounded-xl bg-zinc-900 border border-white/10 text-[11px] text-zinc-200 outline-none cursor-pointer"
                        >
                            <option value="score">Sort: Score</option>
                            <option value="completed">Sort: Completed</option>
                            <option value="ontime">Sort: On-Time %</option>
                        </select>
                    }
                >
                    <div className="space-y-2.5">
                        {sortedLeaderboard.slice(0, 6).map((m, idx) => (
                            <div
                                key={m._id}
                                onClick={() => navigate("/admin/teammates")}
                                className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-zinc-900/50 hover:bg-zinc-900 transition-colors cursor-pointer"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <span className="w-6 text-xs font-mono font-bold text-cyan-400 text-center">
                                        #{idx + 1}
                                    </span>
                                    {m.profileImageUrl ? (
                                        <img src={m.profileImageUrl} alt="" className="w-9 h-9 rounded-2xl object-cover flex-shrink-0" />
                                    ) : (
                                        <div className="w-9 h-9 rounded-2xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center font-bold text-xs flex-shrink-0">
                                            {m.name?.charAt(0)}
                                        </div>
                                    )}
                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold text-white truncate">{m.name}</p>
                                        <p className="text-[10px] text-zinc-400">
                                            {m.completedTasks} done • {m.pendingTasks + m.inProgressTasks} pending • {m.onTimeRate}% on-time
                                        </p>
                                    </div>
                                </div>
                                <span className="px-2.5 py-1 rounded-full bg-cyan-500/15 text-cyan-300 text-xs font-bold flex-shrink-0">
                                    {m.score} pts
                                </span>
                            </div>
                        ))}
                        {data?.leaderboardFormula && (
                            <p className="text-[10px] text-zinc-500 flex items-start gap-1.5 pt-2 border-t border-white/5">
                                <Info className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0 mt-0.5" />
                                <span>{data.leaderboardFormula}</span>
                            </p>
                        )}
                    </div>
                </DashboardWidget>
            );
        }

        if (id === "activity") {
            return (
                <DashboardWidget
                    key={id}
                    title="Recent Team Activity"
                    subtitle="Live updates across tasks, meetings & announcements"
                    icon={Activity}
                    actionLabel="View All"
                    onAction={() => navigate("/admin/team-hub?tab=activity")}
                    empty={filteredActivities.length === 0}
                    emptyMessage="No recent activities for this filter."
                    headerRight={
                        <select
                            value={actFilter}
                            onChange={(e) => setActFilter(e.target.value)}
                            className="px-2.5 py-1.5 rounded-xl bg-zinc-900 border border-white/10 text-[11px] text-zinc-200 outline-none cursor-pointer"
                        >
                            <option value="all">All</option>
                            <option value="task">Tasks</option>
                            <option value="meeting">Meetings</option>
                            <option value="announcement">Announcements</option>
                            <option value="member">Members</option>
                        </select>
                    }
                >
                    <div className="divide-y divide-white/5 max-h-80 overflow-y-auto">
                        {filteredActivities.slice(0, 8).map((act) => (
                            <div key={act._id} className="py-2.5 flex items-start gap-3">
                                {act.actor?.profileImageUrl ? (
                                    <img src={act.actor.profileImageUrl} alt="" className="w-8 h-8 rounded-xl object-cover flex-shrink-0" />
                                ) : (
                                    <div className="w-8 h-8 rounded-xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center text-xs font-bold flex-shrink-0">
                                        {act.actor?.name?.charAt(0) || "?"}
                                    </div>
                                )}
                                <div className="min-w-0 flex-1">
                                    <p className="text-xs text-white font-medium break-words">{act.title}</p>
                                    <p className="text-[10px] text-zinc-400 mt-0.5">
                                        {act.actor?.name || "Teammate"} • {moment(act.createdAt).fromNow()}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                </DashboardWidget>
            );
        }

        if (id === "health") {
            const h = data?.health || {};
            return (
                <DashboardWidget
                    key={id}
                    title="Team Health Overview"
                    subtitle="Workload balance, overdue risk & engagement"
                    icon={HeartPulse}
                >
                    <div className="grid grid-cols-2 gap-3 mb-4">
                        <div className="p-3 rounded-2xl bg-zinc-900/60">
                            <p className="text-[10px] text-zinc-400 uppercase font-mono">Active / Inactive</p>
                            <p className="text-base font-bold text-white mt-0.5">
                                {h.activeMembers || 0} <span className="text-zinc-500 text-xs">/ {h.inactiveMembers || 0}</span>
                            </p>
                        </div>
                        <div className="p-3 rounded-2xl bg-zinc-900/60">
                            <p className="text-[10px] text-zinc-400 uppercase font-mono">Overdue Rate</p>
                            <p className={`text-base font-bold mt-0.5 ${(h.overdueRate || 0) >= 20 ? "text-rose-400" : "text-emerald-400"}`}>
                                {h.overdueRate || 0}%
                            </p>
                        </div>
                        <div className="p-3 rounded-2xl bg-zinc-900/60">
                            <p className="text-[10px] text-zinc-400 uppercase font-mono">Task Backlog</p>
                            <p className="text-base font-bold text-white mt-0.5">{h.backlogCount || 0}</p>
                        </div>
                        <div className="p-3 rounded-2xl bg-zinc-900/60">
                            <p className="text-[10px] text-zinc-400 uppercase font-mono">Deadlines (7d)</p>
                            <p className="text-base font-bold text-amber-300 mt-0.5">{h.upcomingDeadlinesCount || 0}</p>
                        </div>
                    </div>
                    <div className="space-y-2">
                        {(h.alerts || []).length === 0 ? (
                            <p className="text-xs text-emerald-400 bg-emerald-500/10 rounded-2xl px-3.5 py-2.5">
                                Team health is nominal. No urgent administrative warnings.
                            </p>
                        ) : (
                            h.alerts.map((al, i) => (
                                <button
                                    key={i}
                                    type="button"
                                    onClick={() => al.link && navigate(al.link)}
                                    className={`w-full text-left px-3.5 py-2.5 rounded-2xl text-xs flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90 ${
                                        al.level === "warning"
                                            ? "bg-rose-500/10 text-rose-300"
                                            : "bg-amber-500/10 text-amber-200"
                                    }`}
                                >
                                    <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                                    <span>{al.message}</span>
                                </button>
                            ))
                        )}
                    </div>
                </DashboardWidget>
            );
        }

        if (id === "events") {
            const events = data?.upcomingEvents || [];
            return (
                <DashboardWidget
                    key={id}
                    title="Upcoming Events & Deadlines"
                    subtitle="Meetings, task due dates & scheduled updates"
                    icon={CalendarClock}
                    actionLabel="Calendar"
                    onAction={() => navigate("/admin/calendar")}
                    empty={events.length === 0}
                    emptyMessage="No upcoming meetings or deadlines scheduled."
                >
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                        {events.map((ev) => (
                            <button
                                key={`${ev.type}-${ev.id}`}
                                type="button"
                                onClick={() => ev.link && navigate(ev.link)}
                                className="w-full text-left p-3 rounded-2xl bg-zinc-900/50 hover:bg-zinc-900 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                            >
                                <div className="min-w-0">
                                    <p className="text-xs font-semibold text-white truncate">{ev.title}</p>
                                    <p className="text-[10px] text-zinc-400 mt-0.5 capitalize">
                                        {ev.type} • {ev.meta}
                                    </p>
                                </div>
                                <span className="text-[11px] font-mono text-cyan-300 flex-shrink-0">
                                    {moment(ev.date).format("MMM D")}
                                </span>
                            </button>
                        ))}
                    </div>
                </DashboardWidget>
            );
        }

        if (id === "approvals") {
            const ts = data?.approvals?.timesheets || [];
            const hol = data?.approvals?.holidays || [];
            const totalPending = ts.length + hol.length;
            return (
                <DashboardWidget
                    key={id}
                    title="Administrative Approval Center"
                    subtitle={`${totalPending} pending request(s)`}
                    icon={ShieldCheck}
                    actionLabel="Timesheets"
                    onAction={() => navigate("/admin/timesheet")}
                    empty={totalPending === 0}
                    emptyMessage="All timesheet and leave requests are reviewed."
                >
                    <div className="space-y-2.5 max-h-72 overflow-y-auto">
                        {ts.map((item) => {
                            const busy = processingApproval === `timesheet-${item._id}`;
                            return (
                                <div
                                    key={item._id}
                                    className="p-3 rounded-2xl bg-zinc-900/50 flex items-center justify-between gap-2"
                                >
                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold text-white truncate">
                                            {item.employee?.name || item.employeeName || "Member"}
                                        </p>
                                        <p className="text-[10px] text-zinc-400">
                                            Timesheet • {moment(item.date).format("MMM D, YYYY")}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-shrink-0">
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => handleApprovalAction("timesheet", item._id, "approve")}
                                            className="p-1.5 rounded-xl bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 cursor-pointer disabled:opacity-50"
                                            title="Approve"
                                        >
                                            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => handleApprovalAction("timesheet", item._id, "reject")}
                                            className="p-1.5 rounded-xl bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 cursor-pointer disabled:opacity-50"
                                            title="Reject"
                                        >
                                            <XCircle className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}

                        {hol.map((item) => {
                            const busy = processingApproval === `holiday-${item._id}`;
                            return (
                                <div
                                    key={item._id}
                                    className="p-3 rounded-2xl bg-zinc-900/50 flex items-center justify-between gap-2"
                                >
                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold text-white truncate">
                                            {item.user?.name || "Member"} — {item.leaveType}
                                        </p>
                                        <p className="text-[10px] text-zinc-400">
                                            {moment(item.fromDate).format("MMM D")} – {moment(item.toDate).format("MMM D")} ({item.totalDays}d)
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-shrink-0">
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => handleApprovalAction("holiday", item._id, "approve")}
                                            className="p-1.5 rounded-xl bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 cursor-pointer disabled:opacity-50"
                                            title="Approve"
                                        >
                                            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => handleApprovalAction("holiday", item._id, "reject")}
                                            className="p-1.5 rounded-xl bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 cursor-pointer disabled:opacity-50"
                                            title="Reject"
                                        >
                                            <XCircle className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </DashboardWidget>
            );
        }

        if (id === "finance") {
            const f = data?.finance || {};
            return (
                <DashboardWidget
                    key={id}
                    title="Expense & Budget Overview"
                    subtitle="Monthly budget utilization & category spend"
                    icon={Wallet}
                    actionLabel="Expenses"
                    onAction={() => navigate("/admin/expenses")}
                >
                    <div className="space-y-4">
                        <div className="grid grid-cols-3 gap-2.5">
                            <div className="p-3 rounded-2xl bg-zinc-900/60">
                                <p className="text-[10px] text-zinc-400 font-mono uppercase">Spent (Mo)</p>
                                <p className="text-sm font-bold text-white mt-0.5">
                                    ${addThousandSeparator(Math.round(f.monthSpent || 0))}
                                </p>
                            </div>
                            <div className="p-3 rounded-2xl bg-zinc-900/60">
                                <p className="text-[10px] text-zinc-400 font-mono uppercase">Budget</p>
                                <p className="text-sm font-bold text-cyan-300 mt-0.5">
                                    ${addThousandSeparator(Math.round(f.budgetTotal || 0))}
                                </p>
                            </div>
                            <div className="p-3 rounded-2xl bg-zinc-900/60">
                                <p className="text-[10px] text-zinc-400 font-mono uppercase">Remaining</p>
                                <p className="text-sm font-bold text-emerald-400 mt-0.5">
                                    ${addThousandSeparator(Math.round(f.remainingBudget || 0))}
                                </p>
                            </div>
                        </div>

                        <div>
                            <div className="flex justify-between text-[11px] text-zinc-400 mb-1.5">
                                <span>Budget Utilization</span>
                                <span className="font-semibold text-white">{f.utilizationPct || 0}%</span>
                            </div>
                            <div className="h-2 rounded-full bg-zinc-900 overflow-hidden">
                                <div
                                    className={`h-full rounded-full transition-all ${
                                        (f.utilizationPct || 0) >= 90 ? "bg-rose-500" : "bg-cyan-500"
                                    }`}
                                    style={{ width: `${f.utilizationPct || 0}%` }}
                                />
                            </div>
                        </div>

                        {(f.recentTransactions || []).length > 0 && (
                            <div className="space-y-1.5 pt-2 border-t border-white/5">
                                {f.recentTransactions.slice(0, 3).map((tx) => (
                                    <div key={tx._id} className="flex items-center justify-between text-xs py-1">
                                        <span className="text-zinc-300 truncate">{tx.title}</span>
                                        <span className="font-mono font-semibold text-white flex-shrink-0">
                                            ${addThousandSeparator(tx.amount)}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </DashboardWidget>
            );
        }

        if (id === "recentTasks") {
            return (
                <DashboardWidget
                    key={id}
                    title="Recent Tasks"
                    subtitle="Latest team task assignments"
                    icon={CheckSquare}
                    actionLabel="See All"
                    onAction={() => navigate("/admin/tasks")}
                    className="lg:col-span-2"
                    empty={(data?.recentTasks || []).length === 0}
                    emptyMessage="No tasks created yet."
                >
                    <div className="rounded-2xl overflow-hidden">
                        <TaskListTable tableData={data?.recentTasks || []} />
                    </div>
                </DashboardWidget>
            );
        }

        return null;
    };

    return (
        <DashboardLayout activeMenu="Dashboard">
            <div className="space-y-6">
                {/* Welcome & Controls Header */}
                <div className="bg-zinc-950/60 backdrop-blur-2xl border border-white/10 rounded-3xl p-5 sm:p-6 space-y-5">
                    <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                        <div className="min-w-0">
                            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight truncate">
                                Welcome back, {user?.name}
                            </h1>
                            <p className="text-xs text-zinc-400 mt-1 font-mono">
                                {moment().format("ddd, DD MMM YYYY")} {user?.teamName ? `• ${user.teamName} (${user.teamCode})` : ""}
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                            <GlobalDashboardSearch isAdmin />

                            <select
                                value={range}
                                onChange={(e) => setRange(e.target.value)}
                                className="h-11 px-3.5 rounded-3xl border border-white/10 bg-zinc-950/80 text-xs font-medium text-zinc-200 outline-none cursor-pointer"
                            >
                                <option value="today">Today</option>
                                <option value="7d">Last 7 Days</option>
                                <option value="30d">Last 30 Days</option>
                                <option value="90d">Last 90 Days</option>
                                <option value="custom">Custom Range</option>
                            </select>

                            <button
                                type="button"
                                onClick={() => fetchAdminDashboard(true)}
                                disabled={refreshing}
                                className="h-11 px-3.5 rounded-3xl border border-white/10 bg-zinc-950/80 hover:bg-zinc-900 text-xs text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                                title="Refresh dashboard"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${refreshing ? "animate-spin" : ""}`} />
                                <span className="hidden sm:inline">Refresh</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setCustomizeOpen(true)}
                                className="h-11 px-3.5 rounded-3xl border border-white/10 bg-zinc-950/80 hover:bg-zinc-900 text-xs text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                            >
                                <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
                                <span className="hidden sm:inline">Customize</span>
                            </button>
                        </div>
                    </div>

                    {range === "custom" && (
                        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-white/5">
                            <input
                                type="date"
                                value={customFrom}
                                onChange={(e) => setCustomFrom(e.target.value)}
                                className="h-10 px-3.5 rounded-2xl border border-white/10 bg-zinc-900 text-xs text-zinc-200 outline-none"
                            />
                            <span className="text-xs text-zinc-500">to</span>
                            <input
                                type="date"
                                value={customTo}
                                onChange={(e) => setCustomTo(e.target.value)}
                                className="h-10 px-3.5 rounded-2xl border border-white/10 bg-zinc-900 text-xs text-zinc-200 outline-none"
                            />
                        </div>
                    )}
                </div>

                {error && !loading && (
                    <div className="bg-zinc-950/70 border border-rose-500/30 rounded-3xl p-6 text-center space-y-2">
                        <p className="text-xs text-rose-300">{error}</p>
                        <button
                            type="button"
                            onClick={() => fetchAdminDashboard(false)}
                            className="px-4 py-2 rounded-2xl bg-zinc-900 text-xs text-cyan-300 cursor-pointer"
                        >
                            Retry
                        </button>
                    </div>
                )}

                {/* Smart Notification Summary */}
                <SmartNotificationSummary summary={data?.smartNotifications} isAdmin />

                {/* Key Analytics Cards */}
                {loading ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
                        {Array.from({ length: 12 }).map((_, i) => (
                            <div key={i} className="h-24 rounded-3xl bg-zinc-900/60 animate-pulse" />
                        ))}
                    </div>
                ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
                        {kpiCards.map((kpi) => {
                            const Icon = kpi.icon;
                            return (
                                <div
                                    key={kpi.label}
                                    className="bg-zinc-950/60 backdrop-blur-xl border border-white/10 rounded-3xl p-4 flex flex-col justify-between gap-2"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div className={`w-8 h-8 rounded-2xl flex items-center justify-center ${kpi.accent}`}>
                                            <Icon className="w-4 h-4" />
                                        </div>
                                        {typeof kpi.delta === "number" && (
                                            <span
                                                className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                                    kpi.delta >= 0
                                                        ? "bg-emerald-500/15 text-emerald-300"
                                                        : "bg-rose-500/15 text-rose-300"
                                                }`}
                                            >
                                                {kpi.delta >= 0 ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
                                                {kpi.delta > 0 ? `+${kpi.delta}%` : `${kpi.delta}%`}
                                            </span>
                                        )}
                                    </div>
                                    <div>
                                        <p className="text-lg sm:text-xl font-bold text-white">{kpi.value}</p>
                                        <p className="text-[11px] text-zinc-400 truncate">{kpi.label}</p>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Customizable Widget Grid */}
                {!loading && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {widgetOrder.map((id) => renderWidget(id))}
                    </div>
                )}
            </div>

            {/* Customize Dashboard Modal */}
            {customizeOpen &&
                createPortal(
                    <div
                        className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
                        onClick={() => setCustomizeOpen(false)}
                    >
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="bg-zinc-950 border border-white/15 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl"
                        >
                            <div className="flex items-center justify-between pb-3 border-b border-white/10">
                                <h3 className="text-base font-bold text-white">Customize Dashboard</h3>
                                <button
                                    type="button"
                                    onClick={() => setCustomizeOpen(false)}
                                    className="p-1.5 rounded-xl bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <div className="space-y-2 max-h-80 overflow-y-auto">
                                {widgetOrder.map((id, idx) => {
                                    const meta = DEFAULT_WIDGETS.find((w) => w.id === id);
                                    if (!meta) return null;
                                    const visible = !hiddenWidgets.includes(id);
                                    return (
                                        <div
                                            key={id}
                                            className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-zinc-900/70"
                                        >
                                            <label className="flex items-center gap-2.5 text-xs text-zinc-200 cursor-pointer flex-1 min-w-0">
                                                <input
                                                    type="checkbox"
                                                    checked={visible}
                                                    onChange={() =>
                                                        setHiddenWidgets((prev) =>
                                                            prev.includes(id)
                                                                ? prev.filter((x) => x !== id)
                                                                : [...prev, id]
                                                        )
                                                    }
                                                    className="accent-cyan-500"
                                                />
                                                <span className="truncate">{meta.label}</span>
                                            </label>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    disabled={idx === 0}
                                                    onClick={() => moveWidget(id, -1)}
                                                    className="p-1 rounded-lg bg-zinc-800 text-zinc-300 disabled:opacity-30 cursor-pointer"
                                                >
                                                    <ArrowUp className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={idx === widgetOrder.length - 1}
                                                    onClick={() => moveWidget(id, 1)}
                                                    className="p-1 rounded-lg bg-zinc-800 text-zinc-300 disabled:opacity-30 cursor-pointer"
                                                >
                                                    <ArrowDown className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="flex items-center justify-between pt-3 border-t border-white/10">
                                <button
                                    type="button"
                                    onClick={handleResetPreferences}
                                    className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    Restore Default
                                </button>
                                <button
                                    type="button"
                                    disabled={savingPrefs}
                                    onClick={handleSavePreferences}
                                    className="px-4 py-2 rounded-2xl bg-cyan-500 text-zinc-950 font-semibold text-xs hover:bg-cyan-400 cursor-pointer disabled:opacity-50"
                                >
                                    {savingPrefs ? "Saving..." : "Save Layout"}
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </DashboardLayout>
    );
};

export default Dashboard;
