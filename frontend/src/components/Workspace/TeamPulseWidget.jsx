import React, { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Megaphone, Activity, Pin, Plus, Trash2, X, Loader2, ArrowRight } from "lucide-react";
import moment from "moment";
import toast from "react-hot-toast";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { UserContext } from "../../context/userContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";

const TeamPulseWidget = () => {
    const { user } = useContext(UserContext);
    const { socket, onlineUsers } = useSocket() || {};
    const isAdmin = user?.role === "admin";
    const baseRoute = isAdmin ? "/admin" : "/user";
    const navigate = useNavigate();

    const [announcements, setAnnouncements] = useState([]);
    const [unreadAnnCount, setUnreadAnnCount] = useState(0);
    const [activities, setActivities] = useState([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [title, setTitle] = useState("");
    const [content, setContent] = useState("");
    const [pinned, setPinned] = useState(false);

    const fetchPulse = async () => {
        try {
            setLoading(true);
            const [annRes, actRes] = await Promise.all([
                axiosInstance.get(API_PATHS.WORKSPACE.ANNOUNCEMENTS),
                axiosInstance.get(API_PATHS.WORKSPACE.ACTIVITY, { params: { limit: 12 } }),
            ]);
            setAnnouncements(annRes.data?.announcements || []);
            setUnreadAnnCount(annRes.data?.unreadCount || 0);
            setActivities(actRes.data?.activities || []);
        } catch {
            // silent
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchPulse();
    }, []);

    useEffect(() => {
        if (!socket) return;
        const onAnn = (ann) => setAnnouncements((prev) => [ann, ...prev.filter((a) => a._id !== ann._id)]);
        const onAct = (act) => setActivities((prev) => [act, ...prev].slice(0, 12));
        socket.on("announcement:new", onAnn);
        socket.on("activity:new", onAct);
        return () => {
            socket.off("announcement:new", onAnn);
            socket.off("activity:new", onAct);
        };
    }, [socket]);

    const handleCreateAnnouncement = async (e) => {
        e.preventDefault();
        if (!title.trim() || !content.trim()) return;
        try {
            await axiosInstance.post(API_PATHS.WORKSPACE.ANNOUNCEMENTS, {
                title: title.trim(),
                content: content.trim(),
                pinned,
            });
            setModalOpen(false);
            setTitle("");
            setContent("");
            setPinned(false);
            toast.success("Announcement published");
            fetchPulse();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to publish announcement");
        }
    };

    const handleDeleteAnnouncement = async (id) => {
        try {
            await axiosInstance.delete(API_PATHS.WORKSPACE.ANNOUNCEMENT_BY_ID(id));
            setAnnouncements((prev) => prev.filter((a) => a._id !== id));
            toast.success("Announcement deleted");
        } catch {
            toast.error("Failed to delete announcement");
        }
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
            {/* Team Announcements */}
            <div className="bg-zinc-950/70 backdrop-blur-2xl border border-white/10 rounded-3xl p-5 flex flex-col">
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                        <Megaphone className="w-4 h-4 text-cyan-400" />
                        <h3 className="text-sm font-bold text-white">Team Announcements</h3>
                        {unreadAnnCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] font-mono">
                                {unreadAnnCount} unread
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => navigate(`${baseRoute}/team-hub?tab=announcements`)}
                            className="flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
                        >
                            View Hub <ArrowRight className="w-3 h-3" />
                        </button>
                        {isAdmin && (
                            <button
                                onClick={() => setModalOpen(true)}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-medium cursor-pointer"
                            >
                                <Plus className="w-3.5 h-3.5" /> Post
                            </button>
                        )}
                    </div>
                </div>

                <div className="space-y-2.5 max-h-72 overflow-y-auto">
                    {loading ? (
                        <div className="py-8 flex justify-center">
                            <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                        </div>
                    ) : announcements.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-8 text-center">No team announcements yet.</p>
                    ) : (
                        announcements.map((a) => (
                            <div key={a._id} className="p-3.5 rounded-2xl bg-zinc-900/70 border border-white/5 space-y-1">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                        {a.pinned && <Pin className="w-3 h-3 text-amber-400 flex-shrink-0" />}
                                        <p className="text-xs font-semibold text-white">{a.title}</p>
                                    </div>
                                    {isAdmin && (
                                        <button
                                            onClick={() => handleDeleteAnnouncement(a._id)}
                                            className="text-zinc-500 hover:text-red-400 cursor-pointer"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                                <p className="text-xs text-zinc-400 whitespace-pre-wrap">{a.content}</p>
                                <p className="text-[10px] text-zinc-500">
                                    {a.author?.name} • {moment(a.publishedAt || a.createdAt).fromNow()}
                                </p>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {/* Live Team Activity Feed */}
            <div className="bg-zinc-950/70 backdrop-blur-2xl border border-white/10 rounded-3xl p-5 flex flex-col">
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                        <Activity className="w-4 h-4 text-cyan-400" />
                        <h3 className="text-sm font-bold text-white">Team Activity Feed</h3>
                    </div>
                    <div className="flex items-center gap-3">
                        <span className="text-[11px] font-mono text-emerald-400">
                            {onlineUsers?.length || 0} online
                        </span>
                        <button
                            onClick={() => navigate(`${baseRoute}/team-hub?tab=activity`)}
                            className="flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
                        >
                            View Hub <ArrowRight className="w-3 h-3" />
                        </button>
                    </div>
                </div>

                <div className="space-y-2.5 max-h-72 overflow-y-auto">
                    {loading ? (
                        <div className="py-8 flex justify-center">
                            <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                        </div>
                    ) : activities.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-8 text-center">No recent team activity.</p>
                    ) : (
                        activities.map((act) => (
                            <div key={act._id} className="flex items-start gap-3 p-2.5 rounded-xl bg-zinc-900/50 border border-white/5">
                                <div className="w-7 h-7 rounded-lg bg-cyan-500/15 text-cyan-300 flex items-center justify-center text-xs font-bold flex-shrink-0 uppercase">
                                    {act.actor?.name?.charAt(0) || "?"}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="text-xs text-zinc-200">
                                        <span className="font-semibold text-white">{act.actor?.name}</span> — {act.title}
                                    </p>
                                    {act.description && (
                                        <p className="text-[11px] text-zinc-500 truncate">{act.description}</p>
                                    )}
                                    <span className="text-[10px] text-zinc-500">{moment(act.createdAt).fromNow()}</span>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {modalOpen && (
                <div className="fixed inset-0 z-[90] bg-black/75 flex items-center justify-center p-4">
                    <form onSubmit={handleCreateAnnouncement} className="bg-zinc-950 border border-white/10 rounded-2xl max-w-md w-full p-6 space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-bold text-white">New Team Announcement</h3>
                            <button type="button" onClick={() => setModalOpen(false)} className="text-zinc-400 hover:text-white cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <input
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="Announcement Title"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-white/10 text-sm text-white outline-none"
                            required
                        />
                        <textarea
                            value={content}
                            onChange={(e) => setContent(e.target.value)}
                            placeholder="Write your announcement..."
                            rows={4}
                            className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-white/10 text-sm text-white outline-none"
                            required
                        />
                        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                            <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
                            Pin to top of announcements
                        </label>
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl bg-zinc-900 text-xs text-zinc-300 cursor-pointer">
                                Cancel
                            </button>
                            <button type="submit" className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-xs font-semibold text-white cursor-pointer">
                                Publish
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};

export default TeamPulseWidget;
