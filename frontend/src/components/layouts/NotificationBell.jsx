import React, { useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    Bell, CheckCheck, Trash2, Check, CheckSquare, MessageSquare, Video, Megaphone, Users, Vote
} from "lucide-react";
import moment from "moment";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { useSocket } from "../../context/SocketContext.jsx";
import { UserContext } from "../../context/userContext.jsx";

const CATEGORIES = [
    { key: "all", label: "All" },
    { key: "task", label: "Tasks" },
    { key: "messaging", label: "Messages" },
    { key: "meeting", label: "Meetings" },
    { key: "announcement", label: "Team" },
];

const NotificationBell = () => {
    const { user } = useContext(UserContext);
    const { unreadNotifications, setUnreadNotifications, latestNotification } = useSocket() || {};
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [category, setCategory] = useState("all");
    const dropdownRef = useRef(null);
    const navigate = useNavigate();

    const fetchNotifications = async (cat = category) => {
        try {
            setLoading(true);
            setError("");
            const res = await axiosInstance.get(API_PATHS.NOTIFICATIONS.LIST, {
                params: { category: cat, limit: 25 },
            });
            setItems(res.data?.notifications || []);
            if (typeof res.data?.unreadCount === "number" && setUnreadNotifications) {
                setUnreadNotifications(res.data.unreadCount);
            }
        } catch (err) {
            setError(err.response?.data?.message || "Failed to load notifications");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (open) {
            fetchNotifications(category);
        }
    }, [open, category]);

    useEffect(() => {
        if (latestNotification && open) {
            setItems((prev) => {
                if (prev.some((n) => n._id === latestNotification._id)) return prev;
                return [latestNotification, ...prev];
            });
        }
    }, [latestNotification, open]);

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        const handleKey = (e) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", handleClickOutside);
        window.addEventListener("keydown", handleKey);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            window.removeEventListener("keydown", handleKey);
        };
    }, []);

    const handleMarkRead = async (id, e) => {
        e?.stopPropagation();
        try {
            const res = await axiosInstance.patch(API_PATHS.NOTIFICATIONS.MARK_READ(id));
            setItems((prev) => prev.map((n) => (n._id === id ? { ...n, readAt: new Date().toISOString() } : n)));
            if (typeof res.data?.unreadCount === "number" && setUnreadNotifications) {
                setUnreadNotifications(res.data.unreadCount);
            }
        } catch {
            // silent
        }
    };

    const handleMarkAllRead = async () => {
        try {
            await axiosInstance.patch(API_PATHS.NOTIFICATIONS.MARK_ALL_READ);
            setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })));
            if (setUnreadNotifications) setUnreadNotifications(0);
        } catch {
            // silent
        }
    };

    const handleDelete = async (id, e) => {
        e.stopPropagation();
        try {
            await axiosInstance.delete(API_PATHS.NOTIFICATIONS.DELETE(id));
            setItems((prev) => prev.filter((n) => n._id !== id));
        } catch {
            // silent
        }
    };

    const resolveLink = (n) => {
        const prefix = user?.role === "admin" ? "/admin" : "/user";
        const kind = n?.relatedEntity?.kind;
        const id = n?.relatedEntity?.id;
        if (kind === "conversation") return `${prefix}/messaging${id ? `?c=${id}` : ""}`;
        if (kind === "meeting") return `${prefix}/team-meetings${id ? `?m=${id}` : ""}`;
        if (kind === "task") return user?.role === "admin" ? "/admin/tasks" : `/user/task-details/${id}`;
        if (kind === "announcement") return `${prefix}/team-hub?tab=announcements`;
        if (kind === "poll") return `${prefix}/polls`;
        if (kind === "holiday") return `${prefix}/holidays`;
        if (kind === "teammate") return `${prefix}/teammates`;
        return `${prefix}/team-hub`;
    };

    const getCategoryIcon = (cat) => {
        if (cat === "task") return <CheckSquare className="w-3.5 h-3.5 text-cyan-400" />;
        if (cat === "messaging") return <MessageSquare className="w-3.5 h-3.5 text-blue-400" />;
        if (cat === "meeting") return <Video className="w-3.5 h-3.5 text-emerald-400" />;
        if (cat === "announcement") return <Megaphone className="w-3.5 h-3.5 text-amber-400" />;
        if (cat === "poll") return <Vote className="w-3.5 h-3.5 text-purple-400" />;
        return <Users className="w-3.5 h-3.5 text-zinc-400" />;
    };

    const handleOpenItem = async (n) => {
        if (!n.readAt) {
            await handleMarkRead(n._id);
        }
        setOpen(false);
        navigate(resolveLink(n));
    };

    return (
        <div className="relative" ref={dropdownRef}>
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-label="Notifications"
                className="relative w-9 h-9 rounded-2xl bg-zinc-900/80 border border-white/10 shadow-inner flex items-center justify-center hover:border-cyan-500/40 hover:shadow-[0_0_15px_rgba(56,189,248,0.25)] text-zinc-300 hover:text-cyan-400 transition-all duration-200 cursor-pointer"
            >
                <Bell className="w-4 h-4" />
                {unreadNotifications > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-[10px] font-bold flex items-center justify-center shadow-[0_0_10px_rgba(56,189,248,0.6)]">
                        {unreadNotifications > 99 ? "99+" : unreadNotifications}
                    </span>
                )}
            </button>

            {open && (
                <div className="absolute right-0 mt-3 w-[340px] sm:w-[400px] max-h-[540px] flex flex-col bg-zinc-950/95 backdrop-blur-2xl border border-white/10 rounded-3xl shadow-[0_20px_60px_rgba(0,0,0,0.9)] z-[80] overflow-hidden">
                    <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                        <div>
                            <h3 className="text-sm font-bold text-white">Notifications</h3>
                            <p className="text-[11px] text-zinc-400">
                                {unreadNotifications > 0 ? `${unreadNotifications} unread` : "All caught up"}
                            </p>
                        </div>
                        {unreadNotifications > 0 && (
                            <button
                                onClick={handleMarkAllRead}
                                className="flex items-center gap-1 text-[11px] font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
                            >
                                <CheckCheck className="w-3.5 h-3.5" />
                                Mark all read
                            </button>
                        )}
                    </div>

                    <div className="px-3 py-2 border-b border-white/5 flex items-center gap-1.5 overflow-x-auto">
                        {CATEGORIES.map((c) => (
                            <button
                                key={c.key}
                                onClick={() => setCategory(c.key)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                    category === c.key
                                        ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                                        : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"
                                }`}
                            >
                                {c.label}
                            </button>
                        ))}
                    </div>

                    <div className="flex-1 overflow-y-auto divide-y divide-white/5">
                        {loading ? (
                            <div className="p-4 space-y-3">
                                {[1, 2, 3, 4].map((i) => (
                                    <div key={i} className="h-14 rounded-2xl bg-zinc-900/70 animate-pulse" />
                                ))}
                            </div>
                        ) : error ? (
                            <div className="py-10 px-6 text-center space-y-2">
                                <p className="text-xs text-red-300">{error}</p>
                                <button
                                    onClick={() => fetchNotifications(category)}
                                    className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-white/10 text-xs text-cyan-300 cursor-pointer"
                                >
                                    Retry
                                </button>
                            </div>
                        ) : items.length === 0 ? (
                            <div className="py-12 px-6 text-center text-zinc-500 text-xs">
                                No notifications in this category.
                            </div>
                        ) : (
                            items.map((n) => (
                                <div
                                    key={n._id}
                                    onClick={() => handleOpenItem(n)}
                                    className={`px-4 py-3 flex items-start gap-3 cursor-pointer transition-colors hover:bg-zinc-900/70 ${
                                        !n.readAt ? "bg-cyan-500/5" : ""
                                    }`}
                                >
                                    <div className="mt-0.5 w-7 h-7 rounded-xl bg-zinc-900 border border-white/10 flex items-center justify-center flex-shrink-0">
                                        {getCategoryIcon(n.category)}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            {!n.readAt && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 flex-shrink-0" />}
                                            <p className="text-xs font-semibold text-zinc-100 line-clamp-1">{n.title}</p>
                                        </div>
                                        {n.description && (
                                            <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-2">{n.description}</p>
                                        )}
                                        <span className="text-[10px] text-zinc-500 mt-1 block">
                                            {moment(n.createdAt).fromNow()}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1 flex-shrink-0">
                                        {!n.readAt && (
                                            <button
                                                onClick={(e) => handleMarkRead(n._id, e)}
                                                title="Mark as read"
                                                className="p-1 rounded-lg text-zinc-400 hover:text-cyan-400 hover:bg-zinc-800 cursor-pointer"
                                            >
                                                <Check className="w-3.5 h-3.5" />
                                            </button>
                                        )}
                                        <button
                                            onClick={(e) => handleDelete(n._id, e)}
                                            title="Delete"
                                            className="p-1 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800 cursor-pointer"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    <div className="px-4 py-2.5 border-t border-white/10 bg-zinc-950 flex items-center justify-between text-[11px]">
                        <span className="text-zinc-500">Team-scoped alerts</span>
                        <button
                            onClick={() => {
                                setOpen(false);
                                navigate(`${user?.role === "admin" ? "/admin" : "/user"}/team-hub`);
                            }}
                            className="text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
                        >
                            Open Team Hub →
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default NotificationBell;
