import React, { useContext, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
    Search, Users, MessageSquare, LayoutGrid, List, Shield, UserCheck, UserX,
    ExternalLink, Loader2, X, Mail, Calendar, CheckCircle2, Clock, Trash2, ArrowUpDown
} from "lucide-react";
import moment from "moment";
import toast from "react-hot-toast";
import DashboardLayout from "../../components/layouts/DashboardLayout.jsx";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { UserContext } from "../../context/userContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";

const Teammates = () => {
    const { user } = useContext(UserContext);
    const { isUserOnline } = useSocket() || {};
    const navigate = useNavigate();

    const [teammates, setTeammates] = useState([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [roleFilter, setRoleFilter] = useState("all");
    const [statusFilter, setStatusFilter] = useState("all");
    const [sortOrder, setSortOrder] = useState("asc");
    const [viewMode, setViewMode] = useState("grid");
    const [selectedProfile, setSelectedProfile] = useState(null);
    const [profileLoading, setProfileLoading] = useState(false);
    const [confirmAction, setConfirmAction] = useState(null);
    const [messagingId, setMessagingId] = useState(null);

    const isAdmin = user?.role === "admin";
    const baseRoute = isAdmin ? "/admin" : "/user";

    const fetchTeammates = async () => {
        try {
            setLoading(true);
            const res = await axiosInstance.get(API_PATHS.TEAMMATES.LIST, {
                params: { sort: sortOrder },
            });
            setTeammates(res.data?.teammates || []);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to load teammates");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchTeammates();
    }, [sortOrder]);

    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === "Escape") {
                if (confirmAction) setConfirmAction(null);
                else if (selectedProfile) setSelectedProfile(null);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [confirmAction, selectedProfile]);

    const filteredTeammates = useMemo(() => {
        const q = search.trim().toLowerCase();
        return teammates
            .map((t) => ({
                ...t,
                liveOnline: isUserOnline ? isUserOnline(t._id) : t.isOnline,
            }))
            .filter((t) => {
                if (roleFilter !== "all" && t.role !== roleFilter) return false;
                if (statusFilter === "online" && !t.liveOnline) return false;
                if (statusFilter === "offline" && t.liveOnline) return false;
                if (q) {
                    const matchName = t.name?.toLowerCase().includes(q);
                    const matchEmail = t.email?.toLowerCase().includes(q);
                    const matchDesig = t.designation?.toLowerCase().includes(q);
                    if (!matchName && !matchEmail && !matchDesig) return false;
                }
                return true;
            });
    }, [teammates, search, roleFilter, statusFilter, isUserOnline]);

    const handleMessageClick = async (targetUserId, e) => {
        e?.stopPropagation();
        if (String(targetUserId) === String(user?._id)) {
            navigate(`${baseRoute}/messaging`);
            return;
        }
        try {
            setMessagingId(targetUserId);
            const res = await axiosInstance.post(API_PATHS.MESSAGING.CREATE_DIRECT, {
                participantId: targetUserId,
            });
            const convId = res.data?.conversation?._id;
            navigate(`${baseRoute}/messaging${convId ? `?c=${convId}` : ""}`);
        } catch (err) {
            toast.error(err.response?.data?.message || "Unable to open conversation");
        } finally {
            setMessagingId(null);
        }
    };

    const openProfileDrawer = async (teammate) => {
        try {
            setProfileLoading(true);
            // Reset any previous profile data immediately so no stale info flashes
            setSelectedProfile({ teammate, taskStats: null, sharedGroups: [], recentActivity: [] });
            const res = await axiosInstance.get(API_PATHS.TEAMMATES.PROFILE(teammate._id));
            setSelectedProfile(res.data);
        } catch (err) {
            toast.error("Failed to load teammate details");
        } finally {
            setProfileLoading(false);
        }
    };

    const handleAdminAction = async () => {
        if (!confirmAction) return;
        const { type, target } = confirmAction;
        try {
            if (type === "role") {
                const nextRole = target.role === "admin" ? "member" : "admin";
                await axiosInstance.patch(API_PATHS.TEAMMATES.UPDATE_ROLE(target._id), { role: nextRole });
                toast.success(`Role updated to ${nextRole}`);
            } else if (type === "suspend") {
                const nextStatus = target.status === "suspended" ? "active" : "suspended";
                await axiosInstance.patch(API_PATHS.TEAMMATES.UPDATE_STATUS(target._id), { status: nextStatus });
                toast.success(`Member ${nextStatus}`);
            } else if (type === "remove") {
                await axiosInstance.delete(API_PATHS.TEAMMATES.REMOVE(target._id));
                toast.success("Member removed from team");
                setSelectedProfile(null);
            }
            setConfirmAction(null);
            fetchTeammates();
        } catch (err) {
            toast.error(err.response?.data?.message || "Action failed");
        }
    };

    return (
        <DashboardLayout activeMenu="My Teammates">
            <div className="space-y-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-zinc-950/60 backdrop-blur-2xl border border-white/10 rounded-3xl p-6">
                    <div>
                        <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                                <Users className="w-5 h-5" />
                            </div>
                            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                                My Teammates
                            </h1>
                        </div>
                        <p className="text-xs text-zinc-400 mt-1.5">
                            {user?.teamName ? `${user.teamName} • ` : ""}
                            {filteredTeammates.length} verified team member{filteredTeammates.length === 1 ? "" : "s"}
                        </p>
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => setSortOrder((s) => (s === "asc" ? "desc" : "asc"))}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-300 hover:text-cyan-300 hover:border-cyan-500/30 cursor-pointer"
                        >
                            <ArrowUpDown className="w-3.5 h-3.5" />
                            {sortOrder === "asc" ? "A-Z" : "Z-A"}
                        </button>
                        <div className="flex bg-zinc-900 border border-white/10 rounded-xl p-0.5">
                            <button
                                onClick={() => setViewMode("grid")}
                                className={`p-2 rounded-lg cursor-pointer ${viewMode === "grid" ? "bg-cyan-500/20 text-cyan-300" : "text-zinc-400"}`}
                                aria-label="Grid View"
                            >
                                <LayoutGrid className="w-4 h-4" />
                            </button>
                            <button
                                onClick={() => setViewMode("list")}
                                className={`p-2 rounded-lg cursor-pointer ${viewMode === "list" ? "bg-cyan-500/20 text-cyan-300" : "text-zinc-400"}`}
                                aria-label="List View"
                            >
                                <List className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                </div>

                {/* Search & Filters */}
                <div className="flex flex-col md:flex-row gap-3">
                    <div className="relative flex-1">
                        <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search teammates by name, email, or designation..."
                            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-500/50"
                        />
                    </div>
                    <select
                        value={roleFilter}
                        onChange={(e) => setRoleFilter(e.target.value)}
                        className="px-3.5 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-zinc-200 focus:outline-none focus:border-cyan-500/50"
                    >
                        <option value="all">All Roles</option>
                        <option value="admin">Admins</option>
                        <option value="member">Members</option>
                    </select>
                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="px-3.5 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-zinc-200 focus:outline-none focus:border-cyan-500/50"
                    >
                        <option value="all">All Status</option>
                        <option value="online">Online Now</option>
                        <option value="offline">Offline</option>
                    </select>
                </div>

                {/* Roster */}
                {loading ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {[1, 2, 3, 4, 5, 6].map((i) => (
                            <div key={i} className="h-48 rounded-3xl bg-zinc-900/60 border border-white/5 animate-pulse" />
                        ))}
                    </div>
                ) : filteredTeammates.length === 0 ? (
                    <div className="bg-zinc-950/60 border border-white/10 rounded-3xl p-12 text-center">
                        <Users className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
                        <p className="text-sm font-medium text-zinc-300">No teammates match your filters</p>
                        <p className="text-xs text-zinc-500 mt-1">Try adjusting your search or filter criteria.</p>
                    </div>
                ) : viewMode === "grid" ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {filteredTeammates.map((member) => {
                            const isSelf = String(member._id) === String(user?._id);
                            return (
                                <div
                                    key={member._id}
                                    onClick={() => openProfileDrawer(member)}
                                    className="group bg-zinc-950/70 backdrop-blur-xl border border-white/10 hover:border-cyan-500/40 rounded-3xl p-5 transition-all duration-200 cursor-pointer flex flex-col justify-between"
                                >
                                    <div>
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="relative flex-shrink-0">
                                                    {member.profileImageUrl ? (
                                                        <img
                                                            src={member.profileImageUrl}
                                                            alt={member.name}
                                                            className="w-12 h-12 rounded-2xl object-cover border border-white/10"
                                                        />
                                                    ) : (
                                                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center text-white font-bold text-base uppercase">
                                                            {member.name?.charAt(0) || "?"}
                                                        </div>
                                                    )}
                                                    <span
                                                        className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-zinc-950 ${
                                                            member.liveOnline ? "bg-emerald-500" : "bg-zinc-500"
                                                        }`}
                                                    />
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5">
                                                        <h3 className="text-sm font-bold text-white truncate">
                                                            {member.name}
                                                        </h3>
                                                        {isSelf && (
                                                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono">
                                                                You
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-zinc-400 truncate">{member.designation}</p>
                                                    <p className="text-[11px] text-zinc-500 truncate">{member.email}</p>
                                                </div>
                                            </div>

                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-mono uppercase border flex-shrink-0 ${
                                                    member.role === "admin"
                                                        ? "bg-cyan-500/10 text-cyan-300 border-cyan-500/30"
                                                        : "bg-purple-500/10 text-purple-300 border-purple-500/30"
                                                }`}
                                            >
                                                {member.role}
                                            </span>
                                        </div>

                                        {member.status === "suspended" && (
                                            <div className="mt-2 px-2.5 py-1 rounded-lg bg-red-500/10 border border-red-500/20 text-[11px] text-red-300">
                                                Access Suspended
                                            </div>
                                        )}

                                        {/* Task Stats */}
                                        <div className="grid grid-cols-3 gap-2 mt-4">
                                            <div className="bg-zinc-900/70 rounded-xl p-2 text-center border border-white/5">
                                                <p className="text-xs font-bold text-white">{member.taskStats?.total ?? 0}</p>
                                                <p className="text-[10px] text-zinc-500">Assigned</p>
                                            </div>
                                            <div className="bg-zinc-900/70 rounded-xl p-2 text-center border border-white/5">
                                                <p className="text-xs font-bold text-amber-400">{member.taskStats?.pending ?? 0}</p>
                                                <p className="text-[10px] text-zinc-500">Pending</p>
                                            </div>
                                            <div className="bg-zinc-900/70 rounded-xl p-2 text-center border border-white/5">
                                                <p className="text-xs font-bold text-emerald-400">{member.taskStats?.completed ?? 0}</p>
                                                <p className="text-[10px] text-zinc-500">Done</p>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between gap-2">
                                        <span className="text-[11px] text-zinc-500">
                                            {member.liveOnline
                                                ? "Online now"
                                                : member.lastSeen
                                                    ? `Last seen ${moment(member.lastSeen).fromNow()}`
                                                    : `Joined ${moment(member.joinedAt).format("MMM YYYY")}`}
                                        </span>

                                        {!isSelf && (
                                            <button
                                                onClick={(e) => handleMessageClick(member._id, e)}
                                                disabled={messagingId === member._id}
                                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                                            >
                                                {messagingId === member._id ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : (
                                                    <MessageSquare className="w-3.5 h-3.5" />
                                                )}
                                                Message
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className="bg-zinc-950/70 border border-white/10 rounded-3xl overflow-hidden divide-y divide-white/5">
                        {filteredTeammates.map((member) => {
                            const isSelf = String(member._id) === String(user?._id);
                            return (
                                <div
                                    key={member._id}
                                    onClick={() => openProfileDrawer(member)}
                                    className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-zinc-900/50 cursor-pointer"
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="relative">
                                            {member.profileImageUrl ? (
                                                <img src={member.profileImageUrl} alt={member.name} className="w-10 h-10 rounded-xl object-cover" />
                                            ) : (
                                                <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center text-white font-bold uppercase">
                                                    {member.name?.charAt(0) || "?"}
                                                </div>
                                            )}
                                            <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-zinc-950 ${member.liveOnline ? "bg-emerald-500" : "bg-zinc-500"}`} />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-white truncate">{member.name}</p>
                                            <p className="text-xs text-zinc-400 truncate">{member.email} • {member.designation}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <span className="hidden sm:inline text-xs text-zinc-400">{member.role}</span>
                                        {!isSelf && (
                                            <button
                                                onClick={(e) => handleMessageClick(member._id, e)}
                                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs font-medium hover:bg-cyan-500/30 cursor-pointer"
                                            >
                                                <MessageSquare className="w-3.5 h-3.5" />
                                                Message
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Centered Profile Modal — Portaled to document.body */}
            {selectedProfile && createPortal(
                <div
                    className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
                    onClick={() => setSelectedProfile(null)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Teammate Profile"
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-lg bg-zinc-950 border border-white/15 rounded-3xl max-h-[88vh] overflow-y-auto p-6 space-y-5 shadow-[0_25px_80px_rgba(0,0,0,0.9)] my-auto"
                    >
                        <div className="flex items-center justify-between pb-3 border-b border-white/10">
                            <h2 className="text-lg font-bold text-white">Teammate Profile</h2>
                            <button
                                type="button"
                                onClick={() => setSelectedProfile(null)}
                                aria-label="Close profile"
                                className="p-1.5 rounded-xl bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {profileLoading && !selectedProfile.taskStats ? (
                            <div className="py-12 flex items-center justify-center">
                                <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                            </div>
                        ) : (
                            <>
                                <div className="flex items-center gap-4">
                                    {selectedProfile.teammate.profileImageUrl ? (
                                        <img src={selectedProfile.teammate.profileImageUrl} alt="" className="w-16 h-16 rounded-2xl object-cover border border-white/10" />
                                    ) : (
                                        <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center text-white text-xl font-bold uppercase">
                                            {selectedProfile.teammate.name?.charAt(0)}
                                        </div>
                                    )}
                                    <div>
                                        <h3 className="text-lg font-bold text-white">{selectedProfile.teammate.name}</h3>
                                        <p className="text-xs text-cyan-400">{selectedProfile.teammate.designation || selectedProfile.teammate.role}</p>
                                        <p className="text-xs text-zinc-400 flex items-center gap-1 mt-1">
                                            <Mail className="w-3 h-3" /> {selectedProfile.teammate.email}
                                        </p>
                                    </div>
                                </div>

                                {selectedProfile.teammate.bio && (
                                    <div className="bg-zinc-900/60 border border-white/5 rounded-2xl p-4">
                                        <p className="text-[11px] font-mono uppercase text-zinc-500 mb-1">Bio</p>
                                        <p className="text-xs text-zinc-300 leading-relaxed">{selectedProfile.teammate.bio}</p>
                                    </div>
                                )}

                                {selectedProfile.teammate.skills?.length > 0 && (
                                    <div>
                                        <p className="text-[11px] font-mono uppercase text-zinc-500 mb-2">Skills</p>
                                        <div className="flex flex-wrap gap-1.5">
                                            {selectedProfile.teammate.skills.map((skill, idx) => (
                                                <span key={idx} className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-300">
                                                    {skill}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                <div className="grid grid-cols-2 gap-3 text-xs">
                                    <div className="bg-zinc-900/60 border border-white/5 rounded-xl p-3">
                                        <p className="text-zinc-500 flex items-center gap-1"><Calendar className="w-3 h-3" /> Joined</p>
                                        <p className="text-zinc-200 font-medium mt-1">{moment(selectedProfile.teammate.joinedAt).format("MMM D, YYYY")}</p>
                                    </div>
                                    <div className="bg-zinc-900/60 border border-white/5 rounded-xl p-3">
                                        <p className="text-zinc-500 flex items-center gap-1"><Clock className="w-3 h-3" /> Experience</p>
                                        <p className="text-zinc-200 font-medium mt-1">{selectedProfile.teammate.experienceLevel || "Beginner"}</p>
                                    </div>
                                </div>

                                {(selectedProfile.teammate.githubUrl || selectedProfile.teammate.linkedinUrl) && (
                                    <div className="flex gap-2">
                                        {selectedProfile.teammate.githubUrl && (
                                            <a href={selectedProfile.teammate.githubUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-300 hover:text-cyan-300">
                                                GitHub <ExternalLink className="w-3 h-3" />
                                            </a>
                                        )}
                                        {selectedProfile.teammate.linkedinUrl && (
                                            <a href={selectedProfile.teammate.linkedinUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-300 hover:text-cyan-300">
                                                LinkedIn <ExternalLink className="w-3 h-3" />
                                            </a>
                                        )}
                                    </div>
                                )}

                                {selectedProfile.sharedGroups?.length > 0 && (
                                    <div>
                                        <p className="text-[11px] font-mono uppercase text-zinc-500 mb-2">Shared Groups</p>
                                        <div className="space-y-1.5">
                                            {selectedProfile.sharedGroups.map((g) => (
                                                <button
                                                    key={g._id}
                                                    onClick={() => navigate(`${baseRoute}/messaging?c=${g._id}`)}
                                                    className="w-full text-left px-3 py-2 rounded-xl bg-zinc-900/60 border border-white/5 hover:border-cyan-500/30 text-xs text-zinc-200 cursor-pointer"
                                                >
                                                    # {g.name}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {String(selectedProfile.teammate._id) !== String(user?._id) && (
                                    <button
                                        onClick={() => handleMessageClick(selectedProfile.teammate._id)}
                                        className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        <MessageSquare className="w-4 h-4" />
                                        Send Direct Message
                                    </button>
                                )}

                                {/* Admin-only Member Controls */}
                                {isAdmin && String(selectedProfile.teammate._id) !== String(user?._id) && (
                                    <div className="pt-4 border-t border-white/10 space-y-2">
                                        <p className="text-[11px] font-mono uppercase text-zinc-500">Admin Controls</p>
                                        <button
                                            onClick={() => setConfirmAction({ type: "role", target: selectedProfile.teammate })}
                                            className="w-full py-2 px-3 rounded-xl bg-zinc-900 border border-white/10 hover:border-cyan-500/30 text-xs text-zinc-200 flex items-center gap-2 cursor-pointer"
                                        >
                                            <Shield className="w-3.5 h-3.5 text-cyan-400" />
                                            {selectedProfile.teammate.role === "admin" ? "Demote to Member" : "Promote to Admin"}
                                        </button>
                                        <button
                                            onClick={() => setConfirmAction({ type: "suspend", target: selectedProfile.teammate })}
                                            className="w-full py-2 px-3 rounded-xl bg-zinc-900 border border-white/10 hover:border-amber-500/30 text-xs text-amber-300 flex items-center gap-2 cursor-pointer"
                                        >
                                            {selectedProfile.teammate.status === "suspended" ? <UserCheck className="w-3.5 h-3.5" /> : <UserX className="w-3.5 h-3.5" />}
                                            {selectedProfile.teammate.status === "suspended" ? "Reactivate Access" : "Suspend Access"}
                                        </button>
                                        <button
                                            onClick={() => setConfirmAction({ type: "remove", target: selectedProfile.teammate })}
                                            className="w-full py-2 px-3 rounded-xl bg-red-500/10 border border-red-500/20 hover:bg-red-500/20 text-xs text-red-300 flex items-center gap-2 cursor-pointer"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                            Remove from Team
                                        </button>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>,
                document.body
            )}

            {/* Confirmation Dialog — Portaled */}
            {confirmAction && createPortal(
                <div className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setConfirmAction(null)}>
                    <div onClick={(e) => e.stopPropagation()} className="bg-zinc-950 border border-white/15 rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
                        <h3 className="text-base font-bold text-white">Confirm Action</h3>
                        <p className="text-xs text-zinc-400 leading-relaxed">
                            {confirmAction.type === "remove"
                                ? `Are you sure you want to remove ${confirmAction.target.name} from the team? Their active sessions will be terminated immediately.`
                                : confirmAction.type === "suspend"
                                    ? `Confirm ${confirmAction.target.status === "suspended" ? "reactivating" : "suspending"} ${confirmAction.target.name}'s team access.`
                                    : `Change ${confirmAction.target.name}'s role to ${confirmAction.target.role === "admin" ? "member" : "admin"}?`}
                        </p>
                        <div className="flex justify-end gap-2">
                            <button onClick={() => setConfirmAction(null)} className="px-4 py-2 rounded-xl bg-zinc-900 text-xs text-zinc-300 cursor-pointer">
                                Cancel
                            </button>
                            <button onClick={handleAdminAction} className="px-4 py-2 rounded-xl bg-cyan-500 text-zinc-950 font-semibold text-xs cursor-pointer">
                                Confirm
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </DashboardLayout>
    );
};

export default Teammates;
