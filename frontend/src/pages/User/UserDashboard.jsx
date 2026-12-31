import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import moment from "moment";
import {
    CheckSquare, CheckCircle2, Clock, Loader, AlertTriangle, CalendarCheck,
    CalendarDays, TrendingUp, Activity, FolderKanban, Users, Hash, BarChart3,
    FileText, Video, Megaphone, Award, Layers, RefreshCw, ArrowUpRight,
    Lock, Unlock
} from "lucide-react";
import DashboardLayout from "../../components/layouts/DashboardLayout.jsx";
import { useUserAuth } from "../../hooks/useUserAuth.jsx";
import { UserContext } from "../../context/userContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import CustomPieChart from "../../components/Charts/CustomPieChart.jsx";
import DashboardWidget from "../../components/Dashboard/DashboardWidget.jsx";
import GlobalDashboardSearch from "../../components/Dashboard/GlobalDashboardSearch.jsx";
import SmartNotificationSummary from "../../components/Dashboard/SmartNotificationSummary.jsx";
import ProductivityTrendChart from "../../components/Dashboard/ProductivityTrendChart.jsx";
import PersonalCalendarWidget from "../../components/Dashboard/PersonalCalendarWidget.jsx";

const PIE_COLORS = ["#f59e0b", "#8b5cf6", "#10b981"];

const PRIORITY_BADGE = {
    High: "bg-rose-500/15 text-rose-300",
    Medium: "bg-amber-500/15 text-amber-300",
    Low: "bg-emerald-500/15 text-emerald-300",
};

const UserDashboard = () => {
    useUserAuth();
    const { user } = useContext(UserContext);
    const { socket } = useSocket() || {};
    const navigate = useNavigate();

    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");
    const [range, setRange] = useState("30d");
    const [actFilter, setActFilter] = useState("all");
    const refreshTimerRef = useRef(null);

    const fetchUserDashboard = useCallback(
        async (silent = false) => {
            try {
                if (silent) setRefreshing(true);
                else setLoading(true);
                setError("");
                const res = await axiosInstance.get(API_PATHS.WORKSPACE.DASHBOARD_USER, {
                    params: { range },
                });
                setData(res.data);
            } catch (err) {
                setError(err.response?.data?.message || "Failed to load your dashboard");
            } finally {
                setLoading(false);
                setRefreshing(false);
            }
        },
        [range]
    );

    useEffect(() => {
        fetchUserDashboard(false);
    }, [fetchUserDashboard]);

    useEffect(() => {
        if (!socket) return;
        const scheduleRefresh = () => {
            clearTimeout(refreshTimerRef.current);
            refreshTimerRef.current = setTimeout(() => fetchUserDashboard(true), 800);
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
    }, [socket, fetchUserDashboard]);

    const filteredActivities = useMemo(() => {
        const list = data?.personalActivities || [];
        if (actFilter === "all") return list;
        return list.filter((a) => (a.type || "").toLowerCase().includes(actFilter));
    }, [data?.personalActivities, actFilter]);

    const ov = data?.overview || {};
    const kpiCards = [
        { label: "Assigned Tasks", value: ov.totalAssigned || 0, icon: CheckSquare, accent: "text-cyan-400 bg-cyan-500/10" },
        { label: "Completed", value: ov.completedTasks || 0, icon: CheckCircle2, accent: "text-emerald-400 bg-emerald-500/10" },
        { label: "Pending", value: ov.pendingTasks || 0, icon: Clock, accent: "text-amber-400 bg-amber-500/10" },
        { label: "In Progress", value: ov.inProgressTasks || 0, icon: Loader, accent: "text-purple-400 bg-purple-500/10" },
        { label: "Overdue", value: ov.overdueTasks || 0, icon: AlertTriangle, accent: "text-rose-400 bg-rose-500/10" },
        { label: "Completion Rate", value: `${ov.completionRate || 0}%`, icon: TrendingUp, accent: "text-emerald-400 bg-emerald-500/10" },
        { label: "Due Today", value: ov.dueToday || 0, icon: CalendarCheck, accent: "text-cyan-400 bg-cyan-500/10" },
        { label: "Due This Week", value: ov.dueThisWeek || 0, icon: CalendarDays, accent: "text-blue-400 bg-blue-500/10" },
    ];

    const ws = data?.workspace || {};
    const wl = data?.workload || { byPriority: {}, byDeadline: {} };

    return (
        <DashboardLayout activeMenu="Dashboard">
            <div className="space-y-6">
                {/* Personalized Welcome Header */}
                <div className="bg-zinc-950/60 backdrop-blur-2xl border border-white/10 rounded-3xl p-5 sm:p-6">
                    <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                        <div className="flex items-center gap-4 min-w-0">
                            {user?.profileImageUrl ? (
                                <img
                                    src={user.profileImageUrl}
                                    alt={user.name}
                                    className="w-12 h-12 rounded-2xl object-cover flex-shrink-0 border border-white/10"
                                />
                            ) : (
                                <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 font-bold text-lg flex-shrink-0">
                                    {user?.name?.charAt(0) || "U"}
                                </div>
                            )}
                            <div className="min-w-0">
                                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight truncate">
                                    Welcome back, {user?.name}
                                </h1>
                                <p className="text-xs text-zinc-400 mt-0.5 font-mono truncate">
                                    {moment().format("ddd, DD MMM YYYY")}
                                    {user?.teamName ? ` • ${user.teamName}` : ""}
                                    {` • ${ov.completionRate || 0}% tasks completed • ${ov.dueToday || 0} due today`}
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                            <GlobalDashboardSearch />

                            <select
                                value={range}
                                onChange={(e) => setRange(e.target.value)}
                                className="h-11 px-3.5 rounded-3xl border border-white/10 bg-zinc-950/80 text-xs font-medium text-zinc-200 outline-none cursor-pointer"
                            >
                                <option value="today">Today</option>
                                <option value="7d">Last 7 Days</option>
                                <option value="30d">Last 30 Days</option>
                                <option value="90d">Last 90 Days</option>
                            </select>

                            <button
                                type="button"
                                onClick={() => fetchUserDashboard(true)}
                                disabled={refreshing}
                                className="h-11 px-3.5 rounded-3xl border border-white/10 bg-zinc-950/80 hover:bg-zinc-900 text-xs text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                                title="Refresh dashboard"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${refreshing ? "animate-spin" : ""}`} />
                                <span className="hidden sm:inline">Refresh</span>
                            </button>
                        </div>
                    </div>
                </div>

                {error && !loading && (
                    <div className="bg-zinc-950/70 border border-rose-500/30 rounded-3xl p-6 text-center space-y-2">
                        <p className="text-xs text-rose-300">{error}</p>
                        <button
                            type="button"
                            onClick={() => fetchUserDashboard(false)}
                            className="px-4 py-2 rounded-2xl bg-zinc-900 text-xs text-cyan-300 cursor-pointer"
                        >
                            Retry
                        </button>
                    </div>
                )}

                {/* Smart Notification Summary */}
                <SmartNotificationSummary summary={data?.smartNotifications} />

                {/* Personal Productivity KPIs */}
                {loading ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {Array.from({ length: 8 }).map((_, i) => (
                            <div key={i} className="h-24 rounded-3xl bg-zinc-900/60 animate-pulse" />
                        ))}
                    </div>
                ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {kpiCards.map((kpi) => {
                            const Icon = kpi.icon;
                            return (
                                <div
                                    key={kpi.label}
                                    className="bg-zinc-950/60 backdrop-blur-xl border border-white/10 rounded-3xl p-4 flex flex-col justify-between gap-2"
                                >
                                    <div className={`w-8 h-8 rounded-2xl flex items-center justify-center ${kpi.accent}`}>
                                        <Icon className="w-4 h-4" />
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

                {/* Main Grid */}
                {!loading && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* My Task Progress */}
                        <DashboardWidget
                            title="My Task Progress"
                            subtitle={`${ov.completedTasks || 0} of ${ov.totalAssigned || 0} tasks completed`}
                            icon={TrendingUp}
                            actionLabel="View Tasks"
                            onAction={() => navigate("/user/tasks")}
                            className="lg:col-span-2"
                        >
                            <div className="mb-5">
                                <div className="flex justify-between text-xs text-zinc-400 mb-1.5">
                                    <span>Overall Completion</span>
                                    <span className="font-bold text-white">{ov.completionRate || 0}%</span>
                                </div>
                                <div className="h-2.5 rounded-full bg-zinc-900 overflow-hidden">
                                    <div
                                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500 transition-all"
                                        style={{ width: `${ov.completionRate || 0}%` }}
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                                <div className="lg:col-span-2 space-y-2">
                                    <p className="text-xs font-semibold text-zinc-300">Weekly Completion Trend</p>
                                    <ProductivityTrendChart data={data?.progress?.weeklyTrend || []} height={220} />
                                </div>
                                <div className="space-y-2">
                                    <p className="text-xs font-semibold text-zinc-300">Status Distribution</p>
                                    <CustomPieChart data={data?.progress?.statusDistribution || []} colors={PIE_COLORS} />
                                </div>
                            </div>
                        </DashboardWidget>

                        {/* My Upcoming Deadlines */}
                        <DashboardWidget
                            title="My Upcoming Deadlines"
                            subtitle="Approaching and overdue assigned tasks"
                            icon={Clock}
                            actionLabel="All Tasks"
                            onAction={() => navigate("/user/tasks")}
                            empty={(data?.upcomingDeadlines || []).length === 0}
                            emptyMessage="You have no pending task deadlines."
                        >
                            <div className="space-y-2 max-h-80 overflow-y-auto">
                                {(data?.upcomingDeadlines || []).map((t) => (
                                    <button
                                        key={t._id}
                                        type="button"
                                        onClick={() => navigate(`/user/task-details/${t._id}`)}
                                        className={`w-full text-left p-3 rounded-2xl transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                                            t.isOverdue
                                                ? "bg-rose-500/10 hover:bg-rose-500/15"
                                                : "bg-zinc-900/60 hover:bg-zinc-900"
                                        }`}
                                    >
                                        <div className="min-w-0">
                                            <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                                            <div className="flex flex-wrap items-center gap-2 mt-1">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${PRIORITY_BADGE[t.priority] || PRIORITY_BADGE.Medium}`}>
                                                    {t.priority}
                                                </span>
                                                <span className="text-[10px] text-zinc-400">{t.status}</span>
                                                {t.projectName && (
                                                    <span className="text-[10px] text-cyan-300 truncate">{t.projectName}</span>
                                                )}
                                            </div>
                                        </div>
                                        <div className="text-right flex-shrink-0">
                                            <span className={`text-[11px] font-mono ${t.isOverdue ? "text-rose-300 font-bold" : "text-cyan-300"}`}>
                                                {moment(t.dueDate).format("MMM D")}
                                            </span>
                                            <p className="text-[10px] text-zinc-500">
                                                {t.isOverdue ? "Overdue" : moment(t.dueDate).fromNow()}
                                            </p>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </DashboardWidget>

                        {/* Personal Productivity Calendar */}
                        <DashboardWidget
                            title="Personal Productivity Calendar"
                            subtitle="Your task deadlines, meetings & announcements"
                            icon={CalendarDays}
                            actionLabel="Full Calendar"
                            onAction={() => navigate("/user/calendar")}
                        >
                            <PersonalCalendarWidget events={data?.calendarEvents || []} />
                        </DashboardWidget>

                        {/* Personal Workload Overview */}
                        <DashboardWidget
                            title="Personal Workload Overview"
                            subtitle="Active tasks grouped by priority and deadline"
                            icon={Layers}
                        >
                            <div className="space-y-4">
                                <div>
                                    <p className="text-[11px] font-mono uppercase text-zinc-400 mb-2">By Priority</p>
                                    <div className="grid grid-cols-3 gap-2.5">
                                        {["High", "Medium", "Low"].map((p) => (
                                            <div key={p} className="p-3 rounded-2xl bg-zinc-900/60 text-center">
                                                <p className="text-base font-bold text-white">{wl.byPriority?.[p] || 0}</p>
                                                <p className="text-[10px] text-zinc-400">{p}</p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <div>
                                    <p className="text-[11px] font-mono uppercase text-zinc-400 mb-2">By Deadline</p>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                        {[
                                            { label: "Overdue", val: wl.byDeadline?.overdue || 0, cls: "text-rose-400" },
                                            { label: "Today", val: wl.byDeadline?.dueToday || 0, cls: "text-cyan-300" },
                                            { label: "This Week", val: wl.byDeadline?.thisWeek || 0, cls: "text-amber-300" },
                                            { label: "Later", val: wl.byDeadline?.later || 0, cls: "text-zinc-200" },
                                        ].map((b) => (
                                            <div key={b.label} className="p-3 rounded-2xl bg-zinc-900/60 text-center">
                                                <p className={`text-base font-bold ${b.cls}`}>{b.val}</p>
                                                <p className="text-[10px] text-zinc-400">{b.label}</p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </DashboardWidget>

                        {/* My Workspace Overview */}
                        <DashboardWidget
                            title="My Workspace Overview"
                            subtitle="Quick jump to your groups, polls, files & meetings"
                            icon={FolderKanban}
                        >
                            <div className="grid grid-cols-2 gap-3 mb-4">
                                <button
                                    type="button"
                                    onClick={() => navigate("/user/messaging")}
                                    className="p-3 rounded-2xl bg-zinc-900/60 hover:bg-zinc-900 text-left cursor-pointer transition-colors"
                                >
                                    <Hash className="w-4 h-4 text-cyan-400 mb-1" />
                                    <p className="text-sm font-bold text-white">{ws.myGroups?.length || 0} Groups</p>
                                    <p className="text-[10px] text-zinc-400">Active conversations</p>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => navigate("/user/teammates")}
                                    className="p-3 rounded-2xl bg-zinc-900/60 hover:bg-zinc-900 text-left cursor-pointer transition-colors"
                                >
                                    <Users className="w-4 h-4 text-emerald-400 mb-1" />
                                    <p className="text-sm font-bold text-white">{ws.teamMembersCount || 0} Teammates</p>
                                    <p className="text-[10px] text-zinc-400">Team directory</p>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => navigate("/user/polls")}
                                    className="p-3 rounded-2xl bg-zinc-900/60 hover:bg-zinc-900 text-left cursor-pointer transition-colors"
                                >
                                    <BarChart3 className="w-4 h-4 text-purple-400 mb-1" />
                                    <p className="text-sm font-bold text-white">{ws.activePolls?.length || 0} Active Polls</p>
                                    <p className="text-[10px] text-zinc-400">Vote & view results</p>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => navigate("/user/files")}
                                    className="p-3 rounded-2xl bg-zinc-900/60 hover:bg-zinc-900 text-left cursor-pointer transition-colors"
                                >
                                    <FileText className="w-4 h-4 text-amber-400 mb-1" />
                                    <p className="text-sm font-bold text-white">{ws.recentFiles?.length || 0} Recent Files</p>
                                    <p className="text-[10px] text-zinc-400">Shared documents</p>
                                </button>
                            </div>

                            <div className="space-y-2 pt-2 border-t border-white/5">
                                {(ws.upcomingMeetings || []).slice(0, 2).map((m) => (
                                    <button
                                        key={m._id}
                                        type="button"
                                        onClick={() => navigate(`/user/team-meetings?m=${m._id}`)}
                                        className="w-full text-left px-3 py-2 rounded-2xl bg-zinc-900/50 hover:bg-zinc-900 flex items-center justify-between text-xs cursor-pointer"
                                    >
                                        <span className="flex items-center gap-2 text-white truncate">
                                            <Video className="w-3.5 h-3.5 text-purple-400 flex-shrink-0" />
                                            <span className="truncate">{m.title}</span>
                                        </span>
                                        <span className="text-[10px] text-zinc-400 flex-shrink-0">
                                            {moment(m.startTime).format("MMM D, HH:mm")}
                                        </span>
                                    </button>
                                ))}
                                {(ws.recentAnnouncements || []).slice(0, 2).map((a) => (
                                    <button
                                        key={a._id}
                                        type="button"
                                        onClick={() => navigate("/user/team-hub?tab=announcements")}
                                        className="w-full text-left px-3 py-2 rounded-2xl bg-zinc-900/50 hover:bg-zinc-900 flex items-center justify-between text-xs cursor-pointer"
                                    >
                                        <span className="flex items-center gap-2 text-white truncate">
                                            <Megaphone className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                                            <span className="truncate">{a.title}</span>
                                        </span>
                                        <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500 flex-shrink-0" />
                                    </button>
                                ))}
                            </div>
                        </DashboardWidget>

                        {/* Personal Activity Timeline */}
                        <DashboardWidget
                            title="Personal Activity Timeline"
                            subtitle="Your recent actions across the workspace"
                            icon={Activity}
                            actionLabel="Team Hub"
                            onAction={() => navigate("/user/team-hub?tab=activity")}
                            empty={filteredActivities.length === 0}
                            emptyMessage="No personal activity recorded for this filter."
                            headerRight={
                                <select
                                    value={actFilter}
                                    onChange={(e) => setActFilter(e.target.value)}
                                    className="px-2.5 py-1.5 rounded-xl bg-zinc-900 border border-white/10 text-[11px] text-zinc-200 outline-none cursor-pointer"
                                >
                                    <option value="all">All</option>
                                    <option value="task">Tasks</option>
                                    <option value="meeting">Meetings</option>
                                    <option value="group">Groups</option>
                                    <option value="poll">Polls</option>
                                    <option value="file">Files</option>
                                </select>
                            }
                        >
                            <div className="divide-y divide-white/5 max-h-72 overflow-y-auto">
                                {filteredActivities.slice(0, 10).map((act) => (
                                    <div key={act._id} className="py-2.5 flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <p className="text-xs text-white font-medium break-words">{act.title}</p>
                                            <p className="text-[10px] text-zinc-400 mt-0.5">
                                                {moment(act.createdAt).format("MMM D, HH:mm")} • {moment(act.createdAt).fromNow()}
                                            </p>
                                        </div>
                                        <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-zinc-900 text-zinc-400 flex-shrink-0">
                                            {act.type?.replace(/_/g, " ")}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </DashboardWidget>

                        {/* My Achievements & Milestones */}
                        <DashboardWidget
                            title="My Achievements & Milestones"
                            subtitle="Earned from verified task & team activity"
                            icon={Award}
                        >
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {(data?.achievements || []).map((ach) => {
                                    const pct = Math.min(100, Math.round((ach.current / ach.target) * 100));
                                    return (
                                        <div
                                            key={ach.id}
                                            className={`p-3.5 rounded-2xl transition-colors ${
                                                ach.unlocked
                                                    ? "bg-cyan-500/10 border border-cyan-500/30"
                                                    : "bg-zinc-900/50 border border-white/5"
                                            }`}
                                        >
                                            <div className="flex items-start justify-between gap-2 mb-1.5">
                                                <p className="text-xs font-bold text-white">{ach.title}</p>
                                                {ach.unlocked ? (
                                                    <Unlock className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                                                ) : (
                                                    <Lock className="w-3.5 h-3.5 text-zinc-500 flex-shrink-0" />
                                                )}
                                            </div>
                                            <p className="text-[11px] text-zinc-400 mb-2">{ach.description}</p>
                                            <div className="h-1.5 rounded-full bg-zinc-950 overflow-hidden mb-1">
                                                <div
                                                    className={`h-full rounded-full ${ach.unlocked ? "bg-cyan-400" : "bg-zinc-600"}`}
                                                    style={{ width: `${pct}%` }}
                                                />
                                            </div>
                                            <div className="flex justify-between text-[10px] text-zinc-400">
                                                <span>
                                                    {ach.current}/{ach.target}
                                                </span>
                                                {ach.unlocked && ach.unlockedAt && (
                                                    <span className="text-cyan-300">
                                                        {moment(ach.unlockedAt).format("MMM D, YYYY")}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </DashboardWidget>
                    </div>
                )}
            </div>
        </DashboardLayout>
    );
};

export default UserDashboard;
