import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
    Activity, Megaphone, Search, Plus, Pin, PinOff, Edit2, Trash2, CheckCircle2,
    Paperclip, Download, Eye, X, Loader2, ArrowUpRight, ChevronDown, Calendar, RotateCcw
} from "lucide-react";
import moment from "moment";
import toast from "react-hot-toast";
import DashboardLayout from "../../components/layouts/DashboardLayout.jsx";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { UserContext } from "../../context/userContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";

const PRIORITY_STYLES = {
    normal: "bg-zinc-800/80 text-zinc-300 border-white/10",
    important: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    urgent: "bg-red-500/15 text-red-300 border-red-500/30",
};

const TeamHub = () => {
    const { user } = useContext(UserContext);
    const {
        socket,
        markAnnouncementReadLocally,
        markActivityReadLocally,
    } = useSocket() || {};
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();

    const isAdmin = user?.role === "admin";
    const baseRoute = isAdmin ? "/admin" : "/user";
    const initialTab = searchParams.get("tab") === "announcements" ? "announcements" : "activity";
    const [activeTab, setActiveTab] = useState(initialTab);

    // Activity State
    const [activities, setActivities] = useState([]);
    const [unreadActCount, setUnreadActCount] = useState(0);
    const [actLoading, setActLoading] = useState(true);
    const [actError, setActError] = useState("");
    const [actPage, setActPage] = useState(1);
    const [actHasMore, setActHasMore] = useState(false);
    const [actSearch, setActSearch] = useState("");
    const [actType, setActType] = useState("all");
    const [actFrom, setActFrom] = useState("");
    const [actTo, setActTo] = useState("");

    // Announcements State
    const [announcements, setAnnouncements] = useState([]);
    const [unreadAnnCount, setUnreadAnnCount] = useState(0);
    const [annLoading, setAnnLoading] = useState(true);
    const [annError, setAnnError] = useState("");
    const [annSearch, setAnnSearch] = useState("");
    const [annPriority, setAnnPriority] = useState("all");
    const [annCategory, setAnnCategory] = useState("all");
    const [annUnreadOnly, setAnnUnreadOnly] = useState(false);

    // Create / Edit Announcement Modal
    const [annModalOpen, setAnnModalOpen] = useState(false);
    const [editingAnn, setEditingAnn] = useState(null);
    const [annForm, setAnnForm] = useState({
        title: "",
        content: "",
        priority: "normal",
        category: "General",
        pinned: false,
        scheduledFor: "",
        attachments: [],
    });
    const [annCommentText, setAnnCommentText] = useState("");
    const [annFormError, setAnnFormError] = useState("");
    const [savingAnn, setSavingAnn] = useState(false);
    const [uploadingAtt, setUploadingAtt] = useState(false);
    const fileInputRef = useRef(null);

    // Read Stats / Detail Modal
    const [detailAnn, setDetailAnn] = useState(null);

    useEffect(() => {
        const tabParam = searchParams.get("tab");
        if (tabParam === "announcements" || tabParam === "activity") {
            setActiveTab(tabParam);
        }
    }, [searchParams]);

    const switchTab = (tab) => {
        setActiveTab(tab);
        setSearchParams({ tab }, { replace: true });
    };

    const fetchActivities = async (pageNum = 1, append = false) => {
        try {
            if (!append) setActLoading(true);
            setActError("");
            const res = await axiosInstance.get(API_PATHS.WORKSPACE.ACTIVITY, {
                params: {
                    page: pageNum,
                    limit: 20,
                    type: actType,
                    q: actSearch.trim() || undefined,
                    from: actFrom || undefined,
                    to: actTo || undefined,
                },
            });
            const list = res.data?.activities || [];
            setActivities((prev) => (append ? [...prev, ...list] : list));
            setActPage(pageNum);
            setActHasMore(!!res.data?.hasMore);
            if (!append && typeof res.data?.unreadCount === "number") {
                setUnreadActCount(res.data.unreadCount);
            }
        } catch (err) {
            setActError(err.response?.data?.message || "Failed to load team activity");
        } finally {
            setActLoading(false);
        }
    };

    const fetchAnnouncements = async () => {
        try {
            setAnnLoading(true);
            setAnnError("");
            const res = await axiosInstance.get(API_PATHS.WORKSPACE.ANNOUNCEMENTS, {
                params: {
                    priority: annPriority,
                    category: annCategory !== "all" ? annCategory : undefined,
                    unreadOnly: annUnreadOnly ? "true" : undefined,
                    q: annSearch.trim() || undefined,
                },
            });
            setAnnouncements(res.data?.announcements || []);
            setUnreadAnnCount(res.data?.unreadCount || 0);
        } catch (err) {
            setAnnError(err.response?.data?.message || "Failed to load announcements");
        } finally {
            setAnnLoading(false);
        }
    };

    useEffect(() => {
        const t = setTimeout(() => fetchActivities(1, false), 200);
        return () => clearTimeout(t);
    }, [actType, actSearch, actFrom, actTo]);

    useEffect(() => {
        const t = setTimeout(() => fetchAnnouncements(), 200);
        return () => clearTimeout(t);
    }, [annPriority, annCategory, annUnreadOnly, annSearch]);

    const handleMarkAllActivityRead = async () => {
        if (unreadActCount === 0) return;
        setUnreadActCount(0);
        markActivityReadLocally?.();
        setActivities((prev) => prev.map((a) => ({ ...a, isUnread: false })));
        try {
            await axiosInstance.post(API_PATHS.WORKSPACE.ACTIVITY_READ, {});
        } catch {
            // silent
        }
    };

    useEffect(() => {
        if (activeTab !== "activity" || actLoading || unreadActCount === 0) return;
        const timer = setTimeout(() => {
            handleMarkAllActivityRead();
        }, 2000);
        return () => clearTimeout(timer);
    }, [activeTab, actLoading, unreadActCount]);

    useEffect(() => {
        if (!socket) return;
        const onAct = (act) => {
            const isOwn = String(act.actor?._id || act.actor) === String(user?._id);
            setActivities((prev) => {
                if (prev.some((a) => a._id === act._id)) return prev;
                return [{ ...act, isUnread: !isOwn }, ...prev];
            });
            if (!isOwn) {
                setUnreadActCount((c) => c + 1);
            }
        };
        const onAnnNew = (ann) => {
            const isOwn = String(ann.author?._id || ann.author) === String(user?._id);
            let added = false;
            setAnnouncements((prev) => {
                if (prev.some((a) => a._id === ann._id)) return prev;
                added = true;
                return [ann, ...prev];
            });
            if (added && !isOwn && ann.status !== "scheduled") {
                setUnreadAnnCount((c) => c + 1);
            }
        };
        const onAnnUpdated = (ann) => {
            setAnnouncements((prev) => prev.map((a) => (a._id === ann._id ? ann : a)));
        };
        const onAnnDeleted = ({ id }) => {
            setAnnouncements((prev) => prev.filter((a) => a._id !== id));
        };

        socket.on("activity:new", onAct);
        socket.on("announcement:new", onAnnNew);
        socket.on("announcement:updated", onAnnUpdated);
        socket.on("announcement:deleted", onAnnDeleted);
        return () => {
            socket.off("activity:new", onAct);
            socket.off("announcement:new", onAnnNew);
            socket.off("announcement:updated", onAnnUpdated);
            socket.off("announcement:deleted", onAnnDeleted);
        };
    }, [socket]);

    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === "Escape") {
                if (annModalOpen && !savingAnn) setAnnModalOpen(false);
                if (detailAnn) setDetailAnn(null);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [annModalOpen, savingAnn, detailAnn]);

    const navigateForActivity = (act) => {
        const kind = act?.relatedEntity?.kind;
        const id = act?.relatedEntity?.id;
        if (kind === "task") return navigate(isAdmin ? "/admin/tasks" : `/user/task-details/${id}`);
        if (kind === "conversation") return navigate(`${baseRoute}/messaging${id ? `?c=${id}` : ""}`);
        if (kind === "meeting") return navigate(`${baseRoute}/team-meetings${id ? `?m=${id}` : ""}`);
        if (kind === "poll") return navigate(`${baseRoute}/polls`);
        if (kind === "teammate") return navigate(`${baseRoute}/teammates`);
        if (kind === "announcement") return switchTab("announcements");
    };

    const openCreateAnn = () => {
        setEditingAnn(null);
        setAnnFormError("");
        setAnnForm({ title: "", content: "", priority: "normal", category: "General", pinned: false, scheduledFor: "", attachments: [] });
        setAnnModalOpen(true);
    };

    const openEditAnn = (ann) => {
        setEditingAnn(ann);
        setAnnFormError("");
        setAnnForm({
            title: ann.title,
            content: ann.content,
            priority: ann.priority || "normal",
            category: ann.category || "General",
            pinned: !!ann.pinned,
            scheduledFor: ann.scheduledFor ? moment(ann.scheduledFor).format("YYYY-MM-DDTHH:mm") : "",
            attachments: ann.attachments || [],
        });
        setAnnModalOpen(true);
    };

    const handleAcknowledge = async (annId) => {
        try {
            await axiosInstance.post(API_PATHS.WORKSPACE.ANNOUNCEMENT_ACK(annId));
            markAnnouncementReadLocally?.(annId);
            toast.success("Announcement acknowledged");
            fetchAnnouncements();
            if (detailAnn && detailAnn._id === annId) {
                setDetailAnn((d) => ({ ...d, acknowledgedBy: [...(d.acknowledgedBy || []), user._id] }));
            }
        } catch {
            toast.error("Failed to acknowledge");
        }
    };

    const handleReactAnn = async (annId, emoji) => {
        try {
            const res = await axiosInstance.post(API_PATHS.WORKSPACE.ANNOUNCEMENT_REACT(annId), { emoji });
            if (detailAnn && detailAnn._id === annId) {
                setDetailAnn((d) => ({ ...d, reactions: res.data.reactions }));
            }
            fetchAnnouncements();
        } catch {
            // silent
        }
    };

    const handleAddAnnComment = async (e) => {
        e.preventDefault();
        if (!detailAnn || !annCommentText.trim()) return;
        try {
            const res = await axiosInstance.post(API_PATHS.WORKSPACE.ANNOUNCEMENT_COMMENTS(detailAnn._id), {
                text: annCommentText.trim(),
            });
            setDetailAnn((d) => ({ ...d, comments: res.data.comments }));
            setAnnCommentText("");
            fetchAnnouncements();
        } catch {
            toast.error("Failed to post comment");
        }
    };

    const handleUploadAttachment = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            setUploadingAtt(true);
            const fd = new FormData();
            fd.append("file", file);
            const res = await axiosInstance.post(API_PATHS.MESSAGING.UPLOAD, fd, {
                headers: { "Content-Type": "multipart/form-data" },
            });
            if (res.data?.attachment) {
                setAnnForm((f) => ({
                    ...f,
                    attachments: [
                        ...f.attachments,
                        { name: res.data.attachment.name, url: res.data.attachment.url, fileType: res.data.attachment.fileType },
                    ],
                }));
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Attachment upload failed");
        } finally {
            setUploadingAtt(false);
            e.target.value = "";
        }
    };

    const handleSaveAnnouncement = async (e) => {
        e.preventDefault();
        if (savingAnn) return;
        setAnnFormError("");

        if (!annForm.title.trim() || !annForm.content.trim()) {
            setAnnFormError("Announcement title and description are required.");
            return;
        }

        try {
            setSavingAnn(true);
            if (editingAnn) {
                await axiosInstance.patch(API_PATHS.WORKSPACE.ANNOUNCEMENT_BY_ID(editingAnn._id), annForm);
                toast.success("Announcement updated");
            } else {
                await axiosInstance.post(API_PATHS.WORKSPACE.ANNOUNCEMENTS, annForm);
                toast.success("Announcement published");
            }
            setAnnModalOpen(false);
            fetchAnnouncements();
        } catch (err) {
            const msg = err.response?.data?.message || "Failed to save announcement";
            setAnnFormError(msg);
            toast.error(msg);
        } finally {
            setSavingAnn(false);
        }
    };

    const handleTogglePin = async (ann) => {
        try {
            await axiosInstance.patch(API_PATHS.WORKSPACE.ANNOUNCEMENT_BY_ID(ann._id), { pinned: !ann.pinned });
            toast.success(ann.pinned ? "Unpinned announcement" : "Pinned announcement");
            fetchAnnouncements();
        } catch {
            toast.error("Failed to update pin status");
        }
    };

    const handleDeleteAnn = async (id) => {
        try {
            await axiosInstance.delete(API_PATHS.WORKSPACE.ANNOUNCEMENT_BY_ID(id));
            toast.success("Announcement deleted");
            setDetailAnn(null);
            fetchAnnouncements();
        } catch {
            toast.error("Failed to delete announcement");
        }
    };

    const handleMarkRead = async (ann) => {
        try {
            await axiosInstance.post(API_PATHS.WORKSPACE.ANNOUNCEMENT_READ(ann._id));
            markAnnouncementReadLocally?.(ann._id);
            setAnnouncements((prev) =>
                prev.map((a) =>
                    a._id === ann._id
                        ? { ...a, readBy: [...(a.readBy || []), { _id: user._id, name: user.name }] }
                        : a
                )
            );
            setUnreadAnnCount((c) => Math.max(0, c - 1));
        } catch {
            // silent
        }
    };

    const pinnedAnnouncements = useMemo(() => announcements.filter((a) => a.pinned), [announcements]);
    const regularAnnouncements = useMemo(() => announcements.filter((a) => !a.pinned), [announcements]);

    const groupedActivities = useMemo(() => {
        const groups = { Today: [], Yesterday: [], Earlier: [] };
        const today = moment().startOf("day");
        const yesterday = moment().subtract(1, "day").startOf("day");
        for (const a of activities) {
            const d = moment(a.createdAt);
            if (d.isSameOrAfter(today)) groups.Today.push(a);
            else if (d.isSameOrAfter(yesterday)) groups.Yesterday.push(a);
            else groups.Earlier.push(a);
        }
        return Object.entries(groups).filter(([, items]) => items.length > 0);
    }, [activities]);

    const isReadByMe = (ann) => (ann.readBy || []).some((r) => String(r._id || r) === String(user?._id));

    const hasActFilters = actSearch.trim() !== "" || actType !== "all" || actFrom !== "" || actTo !== "";
    const clearActFilters = () => {
        setActSearch("");
        setActType("all");
        setActFrom("");
        setActTo("");
    };

    const hasAnnFilters = annSearch.trim() !== "" || annPriority !== "all" || annCategory !== "all" || annUnreadOnly;
    const clearAnnFilters = () => {
        setAnnSearch("");
        setAnnPriority("all");
        setAnnCategory("all");
        setAnnUnreadOnly(false);
    };

    return (
        <DashboardLayout activeMenu="Team Hub">
            <div className="space-y-6">
                {/* Header */}
                <div className="bg-zinc-950/60 backdrop-blur-2xl border border-white/10 rounded-3xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="min-w-0">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center text-cyan-400 flex-shrink-0">
                                <Activity className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight truncate">Team Hub</h1>
                                <p className="text-xs text-zinc-400 mt-0.5">
                                    Real-time team activity timeline and official team announcements.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 flex-shrink-0">
                        <div className="flex bg-zinc-900/90 rounded-2xl p-1 gap-1">
                            <button
                                onClick={() => switchTab("activity")}
                                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                                    activeTab === "activity"
                                        ? "bg-cyan-500/20 text-cyan-300"
                                        : "text-zinc-400 hover:text-white"
                                }`}
                            >
                                <Activity className="w-3.5 h-3.5 flex-shrink-0" />
                                <span>Team Activity</span>
                                {unreadActCount > 0 && (
                                    <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-cyan-500 text-zinc-950 text-[10px] font-bold flex items-center justify-center">
                                        {unreadActCount > 99 ? "99+" : unreadActCount}
                                    </span>
                                )}
                            </button>
                            <button
                                onClick={() => switchTab("announcements")}
                                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                                    activeTab === "announcements"
                                        ? "bg-cyan-500/20 text-cyan-300"
                                        : "text-zinc-400 hover:text-white"
                                }`}
                            >
                                <Megaphone className="w-3.5 h-3.5 flex-shrink-0" />
                                <span>Announcements</span>
                                {unreadAnnCount > 0 && (
                                    <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-cyan-500 text-zinc-950 text-[10px] font-bold flex items-center justify-center">
                                        {unreadAnnCount > 99 ? "99+" : unreadAnnCount}
                                    </span>
                                )}
                            </button>
                        </div>

                        {isAdmin && activeTab === "announcements" && (
                            <button
                                onClick={openCreateAnn}
                                className="h-10 flex items-center gap-1.5 px-4 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold hover:opacity-95 transition-opacity cursor-pointer"
                            >
                                <Plus className="w-4 h-4" />
                                Create Announcement
                            </button>
                        )}
                    </div>
                </div>

                {/* ================= TEAM ACTIVITY TAB ================= */}
                {activeTab === "activity" && (
                    <div className="space-y-4">
                        {/* Filters — clean single-border controls matching My Projects */}
                        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                            <div className="relative flex-1 min-w-0">
                                <Search className="w-4 h-4 text-cyan-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="text"
                                    value={actSearch}
                                    onChange={(e) => setActSearch(e.target.value)}
                                    placeholder="Search activity by keyword or action..."
                                    className="w-full h-11 pl-11 pr-9 rounded-3xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl text-xs sm:text-sm text-white placeholder-zinc-500 outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-400/60 transition-all"
                                />
                                {actSearch && (
                                    <button
                                        type="button"
                                        onClick={() => setActSearch("")}
                                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                                        aria-label="Clear search"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:items-center gap-3">
                                <div className="relative">
                                    <select
                                        value={actType}
                                        onChange={(e) => setActType(e.target.value)}
                                        className="w-full lg:w-44 appearance-none h-11 pl-4 pr-9 rounded-3xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl text-xs font-medium text-zinc-200 outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-400/60 cursor-pointer"
                                    >
                                        <option value="all" className="bg-zinc-900">All Categories</option>
                                        <option value="task" className="bg-zinc-900">Tasks</option>
                                        <option value="group" className="bg-zinc-900">Groups</option>
                                        <option value="meeting" className="bg-zinc-900">Meetings</option>
                                        <option value="poll" className="bg-zinc-900">Polls</option>
                                        <option value="announcement" className="bg-zinc-900">Announcements</option>
                                        <option value="member" className="bg-zinc-900">Team Members</option>
                                    </select>
                                    <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                </div>

                                <div className="relative flex items-center h-11 px-3.5 rounded-3xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl text-xs text-zinc-200">
                                    <Calendar className="w-3.5 h-3.5 text-zinc-400 mr-2 flex-shrink-0" />
                                    <span className="text-[11px] text-zinc-500 mr-1.5">From</span>
                                    <input
                                        type="date"
                                        value={actFrom}
                                        onChange={(e) => setActFrom(e.target.value)}
                                        className="bg-transparent text-xs text-zinc-200 outline-none w-full min-w-0"
                                        aria-label="From date"
                                    />
                                </div>

                                <div className="relative flex items-center h-11 px-3.5 rounded-3xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl text-xs text-zinc-200">
                                    <Calendar className="w-3.5 h-3.5 text-zinc-400 mr-2 flex-shrink-0" />
                                    <span className="text-[11px] text-zinc-500 mr-1.5">To</span>
                                    <input
                                        type="date"
                                        value={actTo}
                                        onChange={(e) => setActTo(e.target.value)}
                                        className="bg-transparent text-xs text-zinc-200 outline-none w-full min-w-0"
                                        aria-label="To date"
                                    />
                                </div>

                                {hasActFilters && (
                                    <button
                                        type="button"
                                        onClick={clearActFilters}
                                        className="h-11 px-3.5 rounded-3xl border border-white/10 bg-zinc-950/80 hover:bg-zinc-900 text-xs text-zinc-300 hover:text-white flex items-center justify-center gap-1.5 cursor-pointer flex-shrink-0 transition-colors"
                                    >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                        <span>Reset</span>
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Activity Timeline — single outer border, clean internal dividers */}
                        <div className="bg-zinc-950/60 backdrop-blur-xl border border-white/10 rounded-3xl overflow-hidden">
                            {unreadActCount > 0 && (
                                <div className="px-5 py-3 bg-cyan-500/[0.06] border-b border-white/10 flex items-center justify-between gap-3">
                                    <span className="text-xs font-medium text-cyan-300">
                                        {unreadActCount} unread {unreadActCount === 1 ? "activity" : "activities"}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={handleMarkAllActivityRead}
                                        className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
                                    >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        Mark all read
                                    </button>
                                </div>
                            )}

                            {actLoading ? (
                                <div className="p-5 space-y-3">
                                    {[1, 2, 3, 4, 5].map((i) => (
                                        <div key={i} className="h-16 rounded-2xl bg-zinc-900/60 animate-pulse" />
                                    ))}
                                </div>
                            ) : actError ? (
                                <div className="py-12 px-6 text-center space-y-3">
                                    <p className="text-xs text-red-300">{actError}</p>
                                    <button
                                        onClick={() => fetchActivities(1, false)}
                                        className="px-4 py-2 rounded-2xl bg-zinc-900 border border-white/10 text-xs text-cyan-300 hover:bg-zinc-800 cursor-pointer"
                                    >
                                        Retry
                                    </button>
                                </div>
                            ) : activities.length === 0 ? (
                                <div className="py-14 px-6 text-center space-y-2">
                                    <Activity className="w-9 h-9 text-zinc-600 mx-auto" />
                                    <p className="text-sm font-medium text-zinc-300">No team activities found</p>
                                    <p className="text-xs text-zinc-500">
                                        {hasActFilters ? "Try adjusting or resetting your filters." : "Team updates will appear here in real time."}
                                    </p>
                                </div>
                            ) : (
                                <>
                                    {groupedActivities.map(([groupLabel, groupItems]) => (
                                        <div key={groupLabel}>
                                            <div className="px-5 py-2.5 bg-zinc-900/40 border-b border-white/5">
                                                <p className="text-[11px] font-mono uppercase tracking-wider text-cyan-400">
                                                    {groupLabel}
                                                </p>
                                            </div>
                                            <div className="divide-y divide-white/5">
                                                {groupItems.map((act) => (
                                                    <div
                                                        key={act._id}
                                                        onClick={() => navigateForActivity(act)}
                                                        className={`px-5 py-4 flex items-start justify-between gap-3 cursor-pointer transition-colors hover:bg-white/[0.03] ${
                                                            act.isUnread ? "bg-cyan-500/[0.05] border-l-2 border-l-cyan-400" : ""
                                                        }`}
                                                    >
                                                        <div className="flex items-start gap-3.5 min-w-0">
                                                            {act.actor?.profileImageUrl ? (
                                                                <img
                                                                    src={act.actor.profileImageUrl}
                                                                    alt=""
                                                                    className="w-9 h-9 rounded-2xl object-cover flex-shrink-0"
                                                                />
                                                            ) : (
                                                                <div className="w-9 h-9 rounded-2xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center font-bold text-xs uppercase flex-shrink-0">
                                                                    {act.actor?.name?.charAt(0) || "?"}
                                                                </div>
                                                            )}
                                                            <div className="min-w-0">
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <span className="text-xs font-bold text-white">{act.actor?.name || "Teammate"}</span>
                                                                    {act.actor?.role && (
                                                                        <span className="px-1.5 py-0.5 rounded-md text-[9px] font-mono uppercase bg-zinc-800/90 text-zinc-400">
                                                                            {act.actor.role}
                                                                        </span>
                                                                    )}
                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-cyan-500/10 text-cyan-300">
                                                                        {act.type?.replace(/_/g, " ")}
                                                                    </span>
                                                                    {act.isUnread && (
                                                                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase bg-cyan-500/20 text-cyan-300">
                                                                            New
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <p className="text-xs sm:text-sm text-zinc-200 mt-1 break-words">{act.title}</p>
                                                                {act.description && (
                                                                    <p className="text-[11px] text-zinc-400 mt-0.5 break-words">{act.description}</p>
                                                                )}
                                                                <span className="text-[10px] text-zinc-500 mt-1.5 block">
                                                                    {moment(act.createdAt).format("MMM D, YYYY • HH:mm")} ({moment(act.createdAt).fromNow()})
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <ArrowUpRight className="w-4 h-4 text-zinc-500 flex-shrink-0 mt-1" />
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                    {actHasMore && (
                                        <div className="p-4 border-t border-white/5 text-center">
                                            <button
                                                onClick={() => fetchActivities(actPage + 1, true)}
                                                className="px-4 py-2 rounded-2xl bg-zinc-900 border border-white/10 text-xs text-cyan-300 hover:bg-zinc-800 cursor-pointer"
                                            >
                                                Load More Activities
                                            </button>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                )}

                {/* ================= ANNOUNCEMENTS TAB ================= */}
                {activeTab === "announcements" && (
                    <div className="space-y-5">
                        {/* Filters — clean single-border controls matching My Projects */}
                        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                            <div className="relative flex-1 min-w-0">
                                <Search className="w-4 h-4 text-cyan-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="text"
                                    value={annSearch}
                                    onChange={(e) => setAnnSearch(e.target.value)}
                                    placeholder="Search announcements by title or content..."
                                    className="w-full h-11 pl-11 pr-9 rounded-3xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl text-xs sm:text-sm text-white placeholder-zinc-500 outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-400/60 transition-all"
                                />
                                {annSearch && (
                                    <button
                                        type="button"
                                        onClick={() => setAnnSearch("")}
                                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                                        aria-label="Clear search"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:items-center gap-3">
                                <div className="relative">
                                    <select
                                        value={annCategory}
                                        onChange={(e) => setAnnCategory(e.target.value)}
                                        className="w-full lg:w-44 appearance-none h-11 pl-4 pr-9 rounded-3xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl text-xs font-medium text-zinc-200 outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-400/60 cursor-pointer"
                                    >
                                        <option value="all" className="bg-zinc-900">All Categories</option>
                                        <option value="General" className="bg-zinc-900">General</option>
                                        <option value="Important Update" className="bg-zinc-900">Important Update</option>
                                        <option value="Policy" className="bg-zinc-900">Policy</option>
                                        <option value="Project Update" className="bg-zinc-900">Project Update</option>
                                        <option value="Event" className="bg-zinc-900">Event</option>
                                        <option value="Urgent Notice" className="bg-zinc-900">Urgent Notice</option>
                                    </select>
                                    <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                </div>

                                <div className="relative">
                                    <select
                                        value={annPriority}
                                        onChange={(e) => setAnnPriority(e.target.value)}
                                        className="w-full lg:w-40 appearance-none h-11 pl-4 pr-9 rounded-3xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl text-xs font-medium text-zinc-200 outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-400/60 cursor-pointer"
                                    >
                                        <option value="all" className="bg-zinc-900">All Priorities</option>
                                        <option value="normal" className="bg-zinc-900">Normal</option>
                                        <option value="important" className="bg-zinc-900">Important</option>
                                        <option value="urgent" className="bg-zinc-900">Urgent</option>
                                    </select>
                                    <ChevronDown className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                </div>

                                <label className="flex items-center justify-center gap-2 h-11 px-4 rounded-3xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl text-xs font-medium text-zinc-300 cursor-pointer hover:border-white/20 transition-colors">
                                    <input
                                        type="checkbox"
                                        checked={annUnreadOnly}
                                        onChange={(e) => setAnnUnreadOnly(e.target.checked)}
                                        className="accent-cyan-500"
                                    />
                                    <span>Unread only</span>
                                </label>

                                {hasAnnFilters && (
                                    <button
                                        type="button"
                                        onClick={clearAnnFilters}
                                        className="h-11 px-3.5 rounded-3xl border border-white/10 bg-zinc-950/80 hover:bg-zinc-900 text-xs text-zinc-300 hover:text-white flex items-center justify-center gap-1.5 cursor-pointer flex-shrink-0 transition-colors"
                                    >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                        <span>Reset</span>
                                    </button>
                                )}
                            </div>
                        </div>

                        {annLoading ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {[1, 2, 3, 4].map((i) => (
                                    <div key={i} className="h-44 rounded-3xl bg-zinc-900/60 animate-pulse" />
                                ))}
                            </div>
                        ) : annError ? (
                            <div className="bg-zinc-950/60 border border-red-500/20 rounded-3xl p-10 text-center space-y-3">
                                <p className="text-xs text-red-300">{annError}</p>
                                <button
                                    onClick={fetchAnnouncements}
                                    className="px-4 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-cyan-300 cursor-pointer"
                                >
                                    Retry
                                </button>
                            </div>
                        ) : announcements.length === 0 ? (
                            <div className="bg-zinc-950/60 border border-white/10 rounded-3xl p-12 text-center">
                                <Megaphone className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
                                <p className="text-sm font-medium text-zinc-300">No announcements found</p>
                                <p className="text-xs text-zinc-500 mt-1">
                                    {isAdmin ? "Publish an announcement to keep your team aligned." : "Announcements from your team admin will appear here."}
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-6">
                                {pinnedAnnouncements.length > 0 && (
                                    <div className="space-y-3">
                                        <h2 className="text-xs font-mono uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                                            <Pin className="w-3.5 h-3.5" /> Pinned Announcements
                                        </h2>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            {pinnedAnnouncements.map((a) => (
                                                <AnnouncementCard
                                                    key={a._id}
                                                    ann={a}
                                                    read={isReadByMe(a)}
                                                    isAdmin={isAdmin}
                                                    onOpen={() => {
                                                        setDetailAnn(a);
                                                        if (!isReadByMe(a)) handleMarkRead(a);
                                                    }}
                                                    onEdit={() => openEditAnn(a)}
                                                    onPin={() => handleTogglePin(a)}
                                                    onDelete={() => handleDeleteAnn(a._id)}
                                                    onMarkRead={() => handleMarkRead(a)}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {regularAnnouncements.length > 0 && (
                                    <div className="space-y-3">
                                        <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-400">
                                            Recent Announcements
                                        </h2>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            {regularAnnouncements.map((a) => (
                                                <AnnouncementCard
                                                    key={a._id}
                                                    ann={a}
                                                    read={isReadByMe(a)}
                                                    isAdmin={isAdmin}
                                                    onOpen={() => {
                                                        setDetailAnn(a);
                                                        if (!isReadByMe(a)) handleMarkRead(a);
                                                    }}
                                                    onEdit={() => openEditAnn(a)}
                                                    onPin={() => handleTogglePin(a)}
                                                    onDelete={() => handleDeleteAnn(a._id)}
                                                    onMarkRead={() => handleMarkRead(a)}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Create / Edit Announcement Modal — Portaled */}
            {annModalOpen && createPortal(
                <div
                    className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
                    onClick={() => !savingAnn && setAnnModalOpen(false)}
                >
                    <form
                        onSubmit={handleSaveAnnouncement}
                        onClick={(e) => e.stopPropagation()}
                        className="bg-zinc-950 border border-white/15 rounded-3xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl my-auto"
                    >
                        <div className="flex items-center justify-between pb-3 border-b border-white/10">
                            <h3 className="text-base font-bold text-white">
                                {editingAnn ? "Edit Announcement" : "Create Announcement"}
                            </h3>
                            <button
                                type="button"
                                onClick={() => !savingAnn && setAnnModalOpen(false)}
                                className="p-1.5 rounded-xl bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {annFormError && (
                            <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                                {annFormError}
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-zinc-300 block">
                                Title <span className="text-red-400">*</span>
                            </label>
                            <input
                                type="text"
                                value={annForm.title}
                                onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                                placeholder="Announcement headline..."
                                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-white/10 text-sm text-white outline-none focus:border-cyan-500/50"
                                required
                            />
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-zinc-300 block">
                                Description <span className="text-red-400">*</span>
                            </label>
                            <textarea
                                value={annForm.content}
                                onChange={(e) => setAnnForm({ ...annForm, content: e.target.value })}
                                placeholder="Write the full announcement details..."
                                rows={4}
                                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-white/10 text-sm text-white outline-none focus:border-cyan-500/50 resize-none"
                                required
                            />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                                <label className="text-xs font-medium text-zinc-300 block mb-1">Category</label>
                                <select
                                    value={annForm.category}
                                    onChange={(e) => setAnnForm({ ...annForm, category: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none"
                                >
                                    <option value="General">General</option>
                                    <option value="Important Update">Important Update</option>
                                    <option value="Policy">Policy</option>
                                    <option value="Project Update">Project Update</option>
                                    <option value="Event">Event</option>
                                    <option value="Urgent Notice">Urgent Notice</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-xs font-medium text-zinc-300 block mb-1">Priority</label>
                                <select
                                    value={annForm.priority}
                                    onChange={(e) => setAnnForm({ ...annForm, priority: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none"
                                >
                                    <option value="normal">Normal</option>
                                    <option value="important">Important</option>
                                    <option value="urgent">Urgent</option>
                                </select>
                            </div>
                            <div className="flex items-end">
                                <label className="flex items-center gap-2 w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-300 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={annForm.pinned}
                                        onChange={(e) => setAnnForm({ ...annForm, pinned: e.target.checked })}
                                        className="accent-cyan-500"
                                    />
                                    Pin
                                </label>
                            </div>
                        </div>

                        {!editingAnn && (
                            <div>
                                <label className="text-xs font-medium text-zinc-300 block mb-1">
                                    Schedule for Later <span className="text-zinc-500">(optional — leave blank to publish now)</span>
                                </label>
                                <input
                                    type="datetime-local"
                                    value={annForm.scheduledFor}
                                    onChange={(e) => setAnnForm({ ...annForm, scheduledFor: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none"
                                />
                            </div>
                        )}

                        <div className="space-y-2">
                            <input ref={fileInputRef} type="file" onChange={handleUploadAttachment} className="hidden" />
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                disabled={uploadingAtt}
                                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-300 hover:text-cyan-300 cursor-pointer"
                            >
                                {uploadingAtt ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Paperclip className="w-3.5 h-3.5" />}
                                {uploadingAtt ? "Uploading..." : "Attach File (optional)"}
                            </button>
                            {annForm.attachments.length > 0 && (
                                <div className="flex flex-wrap gap-2">
                                    {annForm.attachments.map((att, idx) => (
                                        <span key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-200">
                                            {att.name}
                                            <button
                                                type="button"
                                                onClick={() => setAnnForm((f) => ({ ...f, attachments: f.attachments.filter((_, i) => i !== idx) }))}
                                                className="text-zinc-400 hover:text-red-400 cursor-pointer"
                                            >
                                                <X className="w-3 h-3" />
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
                            <button
                                type="button"
                                disabled={savingAnn}
                                onClick={() => setAnnModalOpen(false)}
                                className="px-4 py-2 rounded-xl bg-zinc-900 text-xs text-zinc-300 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={savingAnn}
                                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                            >
                                {savingAnn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                {savingAnn ? "Publishing..." : editingAnn ? "Save Changes" : "Publish Announcement"}
                            </button>
                        </div>
                    </form>
                </div>,
                document.body
            )}

            {/* Announcement Details & Read Stats Modal — Portaled */}
            {detailAnn && createPortal(
                <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" onClick={() => setDetailAnn(null)}>
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="bg-zinc-950 border border-white/15 rounded-3xl max-w-lg w-full p-6 space-y-4 max-h-[88vh] overflow-y-auto shadow-2xl my-auto"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-mono uppercase border mb-2 ${PRIORITY_STYLES[detailAnn.priority || "normal"]}`}>
                                    {detailAnn.priority || "normal"}
                                </span>
                                <h3 className="text-lg font-bold text-white">{detailAnn.title}</h3>
                                <p className="text-xs text-zinc-400 mt-1">
                                    By {detailAnn.author?.name} • {moment(detailAnn.publishedAt || detailAnn.createdAt).format("MMM D, YYYY • HH:mm")}
                                </p>
                            </div>
                            <button onClick={() => setDetailAnn(null)} className="p-1.5 rounded-xl bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <p className="text-sm text-zinc-200 whitespace-pre-wrap leading-relaxed">{detailAnn.content}</p>

                        {/* Acknowledge & Reactions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                            <div className="flex items-center gap-1.5">
                                {["👍", "🎉", "❤️", "👀"].map((em) => {
                                    const r = (detailAnn.reactions || []).find((x) => x.emoji === em);
                                    return (
                                        <button
                                            key={em}
                                            onClick={() => handleReactAnn(detailAnn._id, em)}
                                            className="px-2.5 py-1 rounded-full bg-zinc-900 border border-white/10 text-xs hover:border-cyan-500/40 cursor-pointer"
                                        >
                                            {em} {r?.users?.length ? r.users.length : ""}
                                        </button>
                                    );
                                })}
                            </div>
                            <button
                                onClick={() => handleAcknowledge(detailAnn._id)}
                                disabled={(detailAnn.acknowledgedBy || []).some((id) => String(id) === String(user?._id))}
                                className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold cursor-pointer disabled:opacity-60"
                            >
                                {(detailAnn.acknowledgedBy || []).some((id) => String(id) === String(user?._id))
                                    ? "Acknowledged"
                                    : "Acknowledge"}
                            </button>
                        </div>

                        {detailAnn.attachments?.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-[11px] font-mono uppercase text-zinc-500">Attachments</p>
                                {detailAnn.attachments.map((att, idx) => (
                                    <a
                                        key={idx}
                                        href={att.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-900 border border-white/10 text-xs text-cyan-300 hover:border-cyan-500/40"
                                    >
                                        <span className="truncate">{att.name}</span>
                                        <Download className="w-3.5 h-3.5 flex-shrink-0" />
                                    </a>
                                ))}
                            </div>
                        )}

                        {isAdmin && (
                            <div className="pt-3 border-t border-white/10 space-y-2">
                                <p className="text-[11px] font-mono uppercase text-zinc-400 flex items-center gap-1.5">
                                    <Eye className="w-3.5 h-3.5 text-cyan-400" />
                                    Read by {detailAnn.readStats?.readCount ?? detailAnn.readBy?.length ?? 0}
                                    {detailAnn.readStats?.totalRecipients ? ` / ${detailAnn.readStats.totalRecipients} (${detailAnn.readStats.readPercentage}%)` : " member(s)"}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                    {(detailAnn.readBy || []).map((r, i) => (
                                        <span key={r._id || i} className="px-2.5 py-1 rounded-full bg-zinc-900 border border-white/10 text-[11px] text-zinc-300">
                                            {r.name || "Member"}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Comments */}
                        <div className="pt-3 border-t border-white/10 space-y-2.5">
                            <p className="text-[11px] font-mono uppercase text-zinc-500">
                                Discussion ({detailAnn.comments?.length || 0})
                            </p>
                            <div className="space-y-2 max-h-40 overflow-y-auto">
                                {(detailAnn.comments || []).map((c, idx) => (
                                    <div key={c._id || idx} className="p-2.5 rounded-xl bg-zinc-900/70 text-xs">
                                        <span className="font-semibold text-white">{c.author?.name || "Teammate"}</span>
                                        <span className="text-[10px] text-zinc-500 ml-2">{moment(c.createdAt).fromNow()}</span>
                                        <p className="text-zinc-300 mt-0.5">{c.text}</p>
                                    </div>
                                ))}
                            </div>
                            <form onSubmit={handleAddAnnComment} className="flex gap-2">
                                <input
                                    type="text"
                                    value={annCommentText}
                                    onChange={(e) => setAnnCommentText(e.target.value)}
                                    placeholder="Add a comment..."
                                    className="flex-1 px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none"
                                />
                                <button type="submit" className="px-3 py-2 rounded-xl bg-cyan-500 text-zinc-950 font-semibold text-xs cursor-pointer">
                                    Post
                                </button>
                            </form>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </DashboardLayout>
    );
};

const AnnouncementCard = ({ ann, read, isAdmin, onOpen, onEdit, onPin, onDelete, onMarkRead }) => {
    const priorityTone =
        ann.priority === "urgent"
            ? "bg-red-500/[0.04]"
            : ann.priority === "important"
                ? "bg-amber-500/[0.04]"
                : "bg-zinc-950/70";

    return (
        <div
            onClick={onOpen}
            className={`${priorityTone} backdrop-blur-xl border rounded-3xl p-5 space-y-3 cursor-pointer transition-all hover:border-cyan-500/40 flex flex-col justify-between ${
                !read ? "border-cyan-500/35" : "border-white/10"
            }`}
        >
            <div className="space-y-2.5 min-w-0">
                <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase border ${PRIORITY_STYLES[ann.priority || "normal"]}`}>
                            {ann.priority || "normal"}
                        </span>
                        {ann.category && (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-zinc-900/90 text-zinc-300">
                                {ann.category}
                            </span>
                        )}
                        {ann.pinned && (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/15 text-amber-300">
                                Pinned
                            </span>
                        )}
                        {!read && (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-300">
                                Unread
                            </span>
                        )}
                    </div>

                    {isAdmin && (
                        <div className="flex items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button onClick={onPin} className="p-1.5 rounded-xl bg-zinc-900/80 text-zinc-400 hover:text-amber-300 cursor-pointer transition-colors" title={ann.pinned ? "Unpin" : "Pin"}>
                                {ann.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                            </button>
                            <button onClick={onEdit} className="p-1.5 rounded-xl bg-zinc-900/80 text-zinc-400 hover:text-white cursor-pointer transition-colors" title="Edit">
                                <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={onDelete} className="p-1.5 rounded-xl bg-zinc-900/80 text-zinc-400 hover:text-red-400 cursor-pointer transition-colors" title="Delete">
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    )}
                </div>

                <h3 className="text-sm sm:text-base font-bold text-white line-clamp-1 break-words">{ann.title}</h3>
                <p className="text-xs text-zinc-400 line-clamp-3 leading-relaxed break-words">{ann.content}</p>
            </div>

            <div className="pt-3 border-t border-white/5 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                <span className="truncate">
                    {ann.author?.name || "Admin"} • {moment(ann.publishedAt || ann.createdAt).fromNow()}
                </span>
                {!read ? (
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            onMarkRead();
                        }}
                        className="flex items-center gap-1 text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer flex-shrink-0"
                    >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Mark read
                    </button>
                ) : (
                    isAdmin && <span className="text-zinc-400 flex-shrink-0">{ann.readBy?.length || 0} read</span>
                )}
            </div>
        </div>
    );
};

export default TeamHub;
