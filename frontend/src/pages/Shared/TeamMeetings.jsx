import React, { useContext, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import {
    Video, Plus, Calendar as CalendarIcon, List, Clock, Users, Play, Trash2, Edit2,
    CheckCircle2, XCircle, X, FileText, ListTodo, Copy, Loader2, ArrowRight, Search
} from "lucide-react";
import moment from "moment";
import toast from "react-hot-toast";
import DashboardLayout from "../../components/layouts/DashboardLayout.jsx";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { UserContext } from "../../context/userContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";

const TeamMeetings = () => {
    const { user } = useContext(UserContext);
    const { socket, markAllMeetingsReadLocally } = useSocket() || {};
    const [searchParams] = useSearchParams();

    const [meetings, setMeetings] = useState([]);
    const [teammates, setTeammates] = useState([]);
    const [loading, setLoading] = useState(true);
    const [meetingsError, setMeetingsError] = useState("");
    const [tab, setTab] = useState("upcoming"); // upcoming | live | today | completed | cancelled | all
    const [meetingSearch, setMeetingSearch] = useState("");
    const [viewMode, setViewMode] = useState("list"); // list | calendar

    const [modalOpen, setModalOpen] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [savingMeeting, setSavingMeeting] = useState(false);
    const [meetingFormError, setMeetingFormError] = useState("");
    const [participantSearch, setParticipantSearch] = useState("");
    const [conflicts, setConflicts] = useState([]);
    const [form, setForm] = useState({
        title: "",
        description: "",
        agenda: "",
        preparationNotes: "",
        date: moment().format("YYYY-MM-DD"),
        startClock: "10:00",
        endClock: "11:00",
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        visibility: "selected",
        meetingType: "Team Meeting",
        waitingRoomEnabled: false,
        recurrence: "none",
        participantIds: [],
    });

    const [selectedMeeting, setSelectedMeeting] = useState(null);
    const [notesInput, setNotesInput] = useState("");
    const [newActionItem, setNewActionItem] = useState("");
    const [actionAssignee, setActionAssignee] = useState("");

    const isAdmin = user?.role === "admin";

    const fetchData = async () => {
        try {
            setLoading(true);
            setMeetingsError("");
            const [mRes, tRes] = await Promise.all([
                axiosInstance.get(API_PATHS.MEETINGS.LIST),
                axiosInstance.get(API_PATHS.TEAMMATES.LIST),
            ]);
            const list = mRes.data?.meetings || [];
            setMeetings(list);
            setTeammates(tRes.data?.teammates || []);

            const paramId = searchParams.get("m");
            if (paramId) {
                const found = list.find((m) => String(m._id) === String(paramId));
                if (found) {
                    setSelectedMeeting(found);
                    setNotesInput(found.notes || "");
                }
            }
        } catch (err) {
            const msg = err.response?.data?.message || "Failed to load meetings";
            setMeetingsError(msg);
            toast.error(msg);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
        markAllMeetingsReadLocally?.();
        axiosInstance.post(API_PATHS.MEETINGS.MARK_ALL_READ).catch(() => {});
    }, []);

    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === "Escape") {
                if (modalOpen && !savingMeeting) setModalOpen(false);
                else if (selectedMeeting) setSelectedMeeting(null);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [modalOpen, savingMeeting, selectedMeeting]);

    useEffect(() => {
        if (!socket) return;
        const onMeetingChange = () => fetchData();
        socket.on("meeting:created", onMeetingChange);
        socket.on("meeting:updated", onMeetingChange);
        socket.on("meeting:deleted", onMeetingChange);
        return () => {
            socket.off("meeting:created", onMeetingChange);
            socket.off("meeting:updated", onMeetingChange);
            socket.off("meeting:deleted", onMeetingChange);
        };
    }, [socket]);

    useEffect(() => {
        if (!modalOpen || !form.date || !form.startClock || !form.endClock || form.participantIds.length === 0) {
            setConflicts([]);
            return;
        }
        const s = new Date(`${form.date}T${form.startClock}`);
        const e = new Date(`${form.date}T${form.endClock}`);
        if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s) return;

        const timer = setTimeout(async () => {
            try {
                const res = await axiosInstance.post(API_PATHS.MEETINGS.CHECK_CONFLICTS, {
                    startTime: s.toISOString(),
                    endTime: e.toISOString(),
                    participantIds: form.participantIds,
                    excludeMeetingId: editingId || undefined,
                });
                setConflicts(res.data?.conflicts || []);
            } catch {
                // silent
            }
        }, 300);
        return () => clearTimeout(timer);
    }, [modalOpen, form.date, form.startClock, form.endClock, form.participantIds, editingId]);

    const filteredMeetings = useMemo(() => {
        const now = new Date();
        const q = meetingSearch.trim().toLowerCase();
        return meetings.filter((m) => {
            const start = new Date(m.startTime);
            const end = new Date(m.endTime);
            if (tab === "live" && m.status !== "live") return false;
            if (tab === "today" && (!moment(start).isSame(now, "day") || m.status === "cancelled")) return false;
            if (tab === "upcoming" && !((end >= now || m.status === "live") && m.status !== "cancelled" && m.status !== "completed")) return false;
            if (tab === "completed" && !(m.status === "completed" || (end < now && m.status !== "cancelled"))) return false;
            if (tab === "cancelled" && m.status !== "cancelled") return false;
            if (q) {
                const matchTitle = m.title?.toLowerCase().includes(q);
                const matchAgenda = m.agenda?.toLowerCase().includes(q);
                if (!matchTitle && !matchAgenda) return false;
            }
            return true;
        });
    }, [meetings, tab, meetingSearch]);

    const openCreateModal = () => {
        setEditingId(null);
        setMeetingFormError("");
        setParticipantSearch("");
        const nextHour = moment().add(1, "hour").startOf("hour");
        setForm({
            title: "",
            description: "",
            agenda: "",
            preparationNotes: "",
            date: nextHour.format("YYYY-MM-DD"),
            startClock: nextHour.format("HH:mm"),
            endClock: nextHour.clone().add(1, "hour").format("HH:mm"),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            visibility: "selected",
            meetingType: "Team Meeting",
            waitingRoomEnabled: false,
            recurrence: "none",
            participantIds: [],
        });
        setConflicts([]);
        setModalOpen(true);
    };

    const openEditModal = (m) => {
        setEditingId(m._id);
        setMeetingFormError("");
        setParticipantSearch("");
        setForm({
            title: m.title,
            description: m.description || "",
            agenda: m.agenda || "",
            preparationNotes: m.preparationNotes || "",
            date: moment(m.startTime).format("YYYY-MM-DD"),
            startClock: moment(m.startTime).format("HH:mm"),
            endClock: moment(m.endTime).format("HH:mm"),
            timezone: m.timezone || "UTC",
            visibility: m.visibility || "selected",
            meetingType: m.meetingType || "Team Meeting",
            waitingRoomEnabled: !!m.waitingRoomEnabled,
            recurrence: m.recurrence || "none",
            participantIds: (m.participants || []).map((p) => p.user?._id || p.user),
        });
        setConflicts([]);
        setModalOpen(true);
    };

    const handleSaveMeeting = async (e) => {
        e.preventDefault();
        if (savingMeeting) return;
        setMeetingFormError("");

        if (!form.title.trim()) {
            setMeetingFormError("Meeting title is required.");
            return;
        }
        if (!form.date || !form.startClock || !form.endClock) {
            setMeetingFormError("Date, start time, and end time are required.");
            return;
        }

        const start = new Date(`${form.date}T${form.startClock}`);
        const end = new Date(`${form.date}T${form.endClock}`);

        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
            setMeetingFormError("Invalid date or time.");
            return;
        }
        if (!editingId && start < new Date(Date.now() - 5 * 60 * 1000)) {
            setMeetingFormError("Cannot schedule a new meeting in the past.");
            return;
        }
        if (end <= start) {
            setMeetingFormError("End time must be after start time.");
            return;
        }
        if (form.visibility === "selected" && form.participantIds.length === 0) {
            setMeetingFormError("Please select at least one participant or choose Entire Team.");
            return;
        }

        const payload = {
            title: form.title.trim(),
            description: form.description.trim(),
            agenda: form.agenda.trim(),
            preparationNotes: form.preparationNotes.trim(),
            startTime: start.toISOString(),
            endTime: end.toISOString(),
            timezone: form.timezone,
            visibility: form.visibility,
            meetingType: form.meetingType,
            waitingRoomEnabled: form.waitingRoomEnabled,
            recurrence: form.recurrence,
            participantIds: form.participantIds,
        };

        try {
            setSavingMeeting(true);
            if (editingId) {
                await axiosInstance.patch(API_PATHS.MEETINGS.UPDATE(editingId), payload);
                toast.success("Meeting updated");
            } else {
                await axiosInstance.post(API_PATHS.MEETINGS.CREATE, payload);
                toast.success("Meeting scheduled");
            }
            setModalOpen(false);
            fetchData();
        } catch (err) {
            const msg = err.response?.data?.message || "Failed to save meeting";
            setMeetingFormError(msg);
            toast.error(msg);
        } finally {
            setSavingMeeting(false);
        }
    };

    const handleInstantMeeting = async () => {
        try {
            const res = await axiosInstance.post(API_PATHS.MEETINGS.CREATE, {
                title: `${user?.name}'s Instant Sync`,
                description: "Instant team video meeting",
                visibility: "team",
                isInstant: true,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            });
            if (res.data?.meeting) {
                toast.success("Instant meeting started");
                await fetchData();
                handleJoinMeeting(res.data.meeting);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to start instant meeting");
        }
    };

    const handleJoinMeeting = (meeting) => {
        // Open dedicated Collab Flow LiveKit meeting room in a new browser tab
        window.open(`/meeting/${meeting._id}`, "_blank", "noopener,noreferrer");
    };

    const handleDownloadIcs = async (meetingId) => {
        try {
            const res = await axiosInstance.get(API_PATHS.MEETINGS.ICS(meetingId), { responseType: "blob" });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement("a");
            link.href = url;
            link.setAttribute("download", `collab-flow-meeting-${meetingId}.ics`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            toast.error("Failed to download calendar invite");
        }
    };

    const handleRsvp = async (meetingId, rsvpStatus) => {
        try {
            await axiosInstance.post(API_PATHS.MEETINGS.RSVP(meetingId), { rsvpStatus });
            toast.success(`Invitation ${rsvpStatus}`);
            fetchData();
        } catch {
            toast.error("Failed to update RSVP");
        }
    };

    const handleDeleteMeeting = async (meetingId) => {
        try {
            await axiosInstance.delete(API_PATHS.MEETINGS.DELETE(meetingId));
            toast.success("Meeting cancelled");
            setSelectedMeeting(null);
            fetchData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to cancel meeting");
        }
    };

    const handleSaveNotes = async () => {
        if (!selectedMeeting) return;
        try {
            const res = await axiosInstance.patch(API_PATHS.MEETINGS.UPDATE(selectedMeeting._id), {
                notes: notesInput,
            });
            setSelectedMeeting(res.data.meeting);
            toast.success("Meeting notes saved");
        } catch {
            toast.error("Failed to save notes");
        }
    };

    const handleAddActionItem = async () => {
        if (!selectedMeeting || !newActionItem.trim()) return;
        try {
            const updatedItems = [
                ...(selectedMeeting.actionItems || []),
                { text: newActionItem.trim(), assignee: actionAssignee || null, completed: false },
            ];
            const res = await axiosInstance.patch(API_PATHS.MEETINGS.UPDATE(selectedMeeting._id), {
                actionItems: updatedItems,
            });
            setSelectedMeeting(res.data.meeting);
            setNewActionItem("");
            setActionAssignee("");
            toast.success("Action item added");
        } catch {
            toast.error("Failed to add action item");
        }
    };

    const handleConvertToTask = async (itemId) => {
        if (!selectedMeeting) return;
        try {
            const res = await axiosInstance.post(API_PATHS.MEETINGS.ACTION_TO_TASK(selectedMeeting._id, itemId));
            toast.success("Follow-up task created");
            setSelectedMeeting(res.data.meeting);
            fetchData();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to convert to task");
        }
    };

    // Group meetings by date for Calendar view
    const calendarDays = useMemo(() => {
        const map = new Map();
        for (const m of filteredMeetings) {
            const key = moment(m.startTime).format("YYYY-MM-DD");
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(m);
        }
        return Array.from(map.entries());
    }, [filteredMeetings]);

    return (
        <DashboardLayout activeMenu="Team Meetings">
            <div className="space-y-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-zinc-950/60 backdrop-blur-2xl border border-white/10 rounded-3xl p-6">
                    <div>
                        <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                                <Video className="w-5 h-5" />
                            </div>
                            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">Team Meetings</h1>
                        </div>
                        <p className="text-xs text-zinc-400 mt-1.5">
                            Schedule, join, and collaborate in secure team-only video meetings.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex bg-zinc-900 border border-white/10 rounded-xl p-0.5">
                            <button
                                onClick={() => setViewMode("list")}
                                className={`p-2 rounded-lg cursor-pointer ${viewMode === "list" ? "bg-cyan-500/20 text-cyan-300" : "text-zinc-400"}`}
                                title="List View"
                            >
                                <List className="w-4 h-4" />
                            </button>
                            <button
                                onClick={() => setViewMode("calendar")}
                                className={`p-2 rounded-lg cursor-pointer ${viewMode === "calendar" ? "bg-cyan-500/20 text-cyan-300" : "text-zinc-400"}`}
                                title="Calendar Schedule"
                            >
                                <CalendarIcon className="w-4 h-4" />
                            </button>
                        </div>

                        {isAdmin && (
                            <>
                                <button
                                    onClick={handleInstantMeeting}
                                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 text-xs font-semibold cursor-pointer"
                                >
                                    <Play className="w-3.5 h-3.5" />
                                    Instant Meeting
                                </button>
                                <button
                                    onClick={openCreateModal}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
                                >
                                    <Plus className="w-4 h-4" />
                                    Schedule Meeting
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* Filter Tabs & Search */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex gap-2 overflow-x-auto pb-1">
                        {[
                            { k: "upcoming", l: "Upcoming" },
                            { k: "live", l: "Ongoing" },
                            { k: "today", l: "Today" },
                            { k: "completed", l: "Completed" },
                            { k: "cancelled", l: "Cancelled" },
                            { k: "all", l: "All" },
                        ].map((t) => (
                            <button
                                key={t.k}
                                onClick={() => setTab(t.k)}
                                className={`px-3.5 py-2 rounded-xl text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                                    tab === t.k
                                        ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                                        : "bg-zinc-950/60 border border-white/10 text-zinc-400 hover:text-white"
                                }`}
                            >
                                {t.l}
                            </button>
                        ))}
                    </div>
                    <div className="relative w-full md:w-64">
                        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={meetingSearch}
                            onChange={(e) => setMeetingSearch(e.target.value)}
                            placeholder="Search meetings..."
                            className="w-full pl-8 pr-3 py-2 rounded-xl bg-zinc-950/70 border border-white/10 text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-500/40"
                        />
                    </div>
                </div>

                {/* Content */}
                {loading ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {[1, 2, 3, 4].map((i) => (
                            <div key={i} className="h-44 rounded-3xl bg-zinc-900/60 border border-white/5 animate-pulse" />
                        ))}
                    </div>
                ) : meetingsError ? (
                    <div className="bg-zinc-950/60 border border-red-500/20 rounded-3xl p-10 text-center space-y-3">
                        <p className="text-sm text-red-300">{meetingsError}</p>
                        <button
                            onClick={fetchData}
                            className="px-4 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-cyan-300 hover:bg-zinc-800 cursor-pointer"
                        >
                            Retry
                        </button>
                    </div>
                ) : filteredMeetings.length === 0 ? (
                    <div className="bg-zinc-950/60 border border-white/10 rounded-3xl p-12 text-center">
                        <Video className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
                        <p className="text-sm font-medium text-zinc-300">No meetings in this view</p>
                        <p className="text-xs text-zinc-500 mt-1">
                            {isAdmin ? "Schedule a new meeting or start an instant sync." : "You will see meetings here when invited."}
                        </p>
                    </div>
                ) : viewMode === "calendar" ? (
                    <div className="space-y-4">
                        {calendarDays.map(([dateKey, dayMeetings]) => (
                            <div key={dateKey} className="bg-zinc-950/70 border border-white/10 rounded-3xl p-5">
                                <h3 className="text-xs font-mono uppercase tracking-wider text-cyan-400 mb-3">
                                    {moment(dateKey).format("dddd, MMM D, YYYY")}
                                </h3>
                                <div className="space-y-2.5">
                                    {dayMeetings.map((m) => (
                                        <div
                                            key={m._id}
                                            onClick={() => {
                                                setSelectedMeeting(m);
                                                setNotesInput(m.notes || "");
                                            }}
                                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-zinc-900/70 border border-white/5 hover:border-cyan-500/30 cursor-pointer"
                                        >
                                            <div>
                                                <p className="text-sm font-semibold text-white">{m.title}</p>
                                                <p className="text-xs text-zinc-400">
                                                    {moment(m.startTime).format("HH:mm")} – {moment(m.endTime).format("HH:mm")} • Host: {m.organizer?.name}
                                                </p>
                                            </div>
                                            {m.status !== "cancelled" && m.status !== "completed" && (
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleJoinMeeting(m);
                                                    }}
                                                    className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold cursor-pointer"
                                                >
                                                    Join Meeting
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {filteredMeetings.map((m) => {
                            const myPart = m.participants?.find((p) => String(p.user?._id || p.user) === String(user?._id));
                            return (
                                <div
                                    key={m._id}
                                    onClick={() => {
                                        setSelectedMeeting(m);
                                        setNotesInput(m.notes || "");
                                    }}
                                    className="bg-zinc-950/70 backdrop-blur-xl border border-white/10 hover:border-cyan-500/40 rounded-3xl p-5 space-y-4 cursor-pointer transition-all"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <h3 className="text-base font-bold text-white truncate">{m.title}</h3>
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono uppercase ${
                                                        m.status === "live"
                                                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                                            : m.status === "cancelled"
                                                                ? "bg-red-500/15 text-red-300"
                                                                : "bg-cyan-500/15 text-cyan-300"
                                                    }`}
                                                >
                                                    {m.status}
                                                </span>
                                            </div>
                                            <p className="text-xs text-zinc-400 mt-1 line-clamp-2">{m.description || m.agenda || "No agenda provided"}</p>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
                                        <span className="flex items-center gap-1.5">
                                            <Clock className="w-3.5 h-3.5 text-cyan-400" />
                                            {moment(m.startTime).format("MMM D, HH:mm")} – {moment(m.endTime).format("HH:mm")}
                                        </span>
                                        <span className="flex items-center gap-1.5">
                                            <Users className="w-3.5 h-3.5 text-cyan-400" />
                                            {m.participants?.length || 0} participants
                                        </span>
                                    </div>

                                    <div className="pt-3 border-t border-white/5 flex flex-wrap items-center justify-between gap-2">
                                        {myPart && myPart.rsvpStatus === "pending" && m.status === "scheduled" ? (
                                            <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                                                <button
                                                    onClick={() => handleRsvp(m._id, "accepted")}
                                                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-xs cursor-pointer"
                                                >
                                                    <CheckCircle2 className="w-3.5 h-3.5" /> Accept
                                                </button>
                                                <button
                                                    onClick={() => handleRsvp(m._id, "declined")}
                                                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/15 text-red-300 text-xs cursor-pointer"
                                                >
                                                    <XCircle className="w-3.5 h-3.5" /> Decline
                                                </button>
                                            </div>
                                        ) : (
                                            <span className="text-[11px] text-zinc-500">Host: {m.organizer?.name}</span>
                                        )}

                                        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                                            {isAdmin && (
                                                <>
                                                    <button
                                                        onClick={() => openEditModal(m)}
                                                        className="p-1.5 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
                                                        title="Edit"
                                                    >
                                                        <Edit2 className="w-3.5 h-3.5" />
                                                    </button>
                                                    <button
                                                        onClick={() => handleDeleteMeeting(m._id)}
                                                        className="p-1.5 rounded-lg bg-zinc-900 text-zinc-400 hover:text-red-400 cursor-pointer"
                                                        title="Cancel Meeting"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </>
                                            )}
                                            {m.status !== "cancelled" && m.status !== "completed" && (
                                                <button
                                                    onClick={() => handleJoinMeeting(m)}
                                                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
                                                >
                                                    <Video className="w-3.5 h-3.5" />
                                                    Join
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Meeting Details & Workspace Modal — Portaled */}
            {selectedMeeting && createPortal(
                <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" onClick={() => setSelectedMeeting(null)}>
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-lg bg-zinc-950 border border-white/15 rounded-3xl max-h-[88vh] overflow-y-auto p-6 space-y-5 shadow-2xl my-auto"
                    >
                        <div className="flex items-center justify-between">
                            <h2 className="text-lg font-bold text-white">{selectedMeeting.title}</h2>
                            <button onClick={() => setSelectedMeeting(null)} className="p-1.5 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="text-xs text-zinc-400 space-y-1.5">
                            <p>{moment(selectedMeeting.startTime).format("MMMM D, YYYY • HH:mm")} – {moment(selectedMeeting.endTime).format("HH:mm")} ({selectedMeeting.timezone})</p>
                            <p>Type: <span className="text-zinc-200">{selectedMeeting.meetingType || "Team Meeting"}</span> • Room: <span className="font-mono text-cyan-300">{selectedMeeting.meetingRoomId}</span></p>
                            <div className="flex flex-wrap gap-2 pt-1">
                                {selectedMeeting.status !== "cancelled" && selectedMeeting.status !== "completed" && (
                                    <button
                                        onClick={() => handleJoinMeeting(selectedMeeting)}
                                        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold cursor-pointer"
                                    >
                                        Join in New Tab
                                    </button>
                                )}
                                <button
                                    onClick={() => handleDownloadIcs(selectedMeeting._id)}
                                    className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-200 hover:text-cyan-300 text-xs cursor-pointer"
                                >
                                    Download .ics
                                </button>
                            </div>
                        </div>

                        {selectedMeeting.agenda && (
                            <div className="bg-zinc-900/60 border border-white/5 rounded-2xl p-4">
                                <p className="text-[11px] font-mono uppercase text-zinc-500 mb-1">Agenda</p>
                                <p className="text-xs text-zinc-200 whitespace-pre-wrap">{selectedMeeting.agenda}</p>
                            </div>
                        )}

                        {/* Participants & Attendance */}
                        <div>
                            <p className="text-[11px] font-mono uppercase text-zinc-500 mb-2">
                                Participants ({selectedMeeting.participants?.length || 0})
                            </p>
                            <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                {selectedMeeting.participants?.map((p, idx) => (
                                    <div key={idx} className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900/60 text-xs">
                                        <span className="text-zinc-200">{p.user?.name}</span>
                                        <span className="text-[10px] font-mono uppercase text-zinc-400">
                                            {p.attended ? "Attended" : p.rsvpStatus}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Meeting Notes */}
                        <div className="space-y-2">
                            <p className="text-[11px] font-mono uppercase text-zinc-500 flex items-center gap-1">
                                <FileText className="w-3.5 h-3.5" /> Meeting Notes
                            </p>
                            <textarea
                                value={notesInput}
                                onChange={(e) => setNotesInput(e.target.value)}
                                rows={4}
                                readOnly={!isAdmin && String(selectedMeeting.organizer?._id) !== String(user?._id)}
                                placeholder="Capture decisions and key discussion points..."
                                className="w-full p-3 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none"
                            />
                            {(isAdmin || String(selectedMeeting.organizer?._id) === String(user?._id)) && (
                                <button
                                    onClick={handleSaveNotes}
                                    className="px-3.5 py-1.5 rounded-xl bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs font-medium cursor-pointer"
                                >
                                    Save Notes
                                </button>
                            )}
                        </div>

                        {/* Action Items */}
                        <div className="space-y-2.5">
                            <p className="text-[11px] font-mono uppercase text-zinc-500 flex items-center gap-1">
                                <ListTodo className="w-3.5 h-3.5" /> Action Items
                            </p>
                            <div className="space-y-2">
                                {(selectedMeeting.actionItems || []).map((item) => (
                                    <div key={item._id} className="p-3 rounded-xl bg-zinc-900/60 border border-white/5 flex items-center justify-between gap-2 text-xs">
                                        <div>
                                            <p className="text-zinc-200">{item.text}</p>
                                            {item.assignee?.name && <p className="text-[10px] text-zinc-500">Assignee: {item.assignee.name}</p>}
                                        </div>
                                        {isAdmin && !item.linkedTaskId && (
                                            <button
                                                onClick={() => handleConvertToTask(item._id)}
                                                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 text-[11px] cursor-pointer flex-shrink-0"
                                            >
                                                To Task <ArrowRight className="w-3 h-3" />
                                            </button>
                                        )}
                                        {item.linkedTaskId && (
                                            <span className="text-[10px] text-emerald-400 font-mono">Task Created</span>
                                        )}
                                    </div>
                                ))}
                            </div>
                            {isAdmin && (
                                <div className="flex flex-col gap-2 pt-1">
                                    <input
                                        type="text"
                                        value={newActionItem}
                                        onChange={(e) => setNewActionItem(e.target.value)}
                                        placeholder="Add follow-up action item..."
                                        className="px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none"
                                    />
                                    <div className="flex gap-2">
                                        <select
                                            value={actionAssignee}
                                            onChange={(e) => setActionAssignee(e.target.value)}
                                            className="flex-1 px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-300 outline-none"
                                        >
                                            <option value="">Assign to (optional)</option>
                                            {teammates.map((t) => (
                                                <option key={t._id} value={t._id}>{t.name}</option>
                                            ))}
                                        </select>
                                        <button
                                            onClick={handleAddActionItem}
                                            className="px-3.5 py-2 rounded-xl bg-cyan-500 text-zinc-950 font-semibold text-xs cursor-pointer"
                                        >
                                            Add
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Schedule / Edit Meeting Modal — Portaled */}
            {modalOpen && createPortal(
                <div
                    className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
                    onClick={() => !savingMeeting && setModalOpen(false)}
                >
                    <form
                        onSubmit={handleSaveMeeting}
                        onClick={(e) => e.stopPropagation()}
                        className="bg-zinc-950 border border-white/15 rounded-3xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-[0_25px_80px_rgba(0,0,0,0.9)] my-auto"
                    >
                        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
                            <div>
                                <h3 className="text-base font-bold text-white">
                                    {editingId ? "Edit Meeting" : "Schedule Team Meeting"}
                                </h3>
                                <p className="text-xs text-zinc-400 mt-0.5">
                                    A secure, team-scoped LiveKit SFU room will be generated automatically.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => !savingMeeting && setModalOpen(false)}
                                className="p-1.5 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {meetingFormError && (
                            <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                                {meetingFormError}
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-zinc-300 block">
                                Meeting Title <span className="text-red-400">*</span>
                            </label>
                            <input
                                type="text"
                                value={form.title}
                                onChange={(e) => {
                                    setForm({ ...form, title: e.target.value });
                                    if (meetingFormError) setMeetingFormError("");
                                }}
                                placeholder="e.g. Weekly Sprint Planning, Architecture Review"
                                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-white/10 text-sm text-white placeholder-zinc-500 outline-none focus:border-cyan-500/50"
                                required
                            />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="text-xs font-medium text-zinc-300 block mb-1">Meeting Type</label>
                                <select
                                    value={form.meetingType}
                                    onChange={(e) => setForm({ ...form, meetingType: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none focus:border-cyan-500/50"
                                >
                                    <option value="Team Meeting">Team Meeting</option>
                                    <option value="Project Discussion">Project Discussion</option>
                                    <option value="Daily Standup">Daily Standup</option>
                                    <option value="Client Meeting">Client Meeting</option>
                                    <option value="Review Meeting">Review Meeting</option>
                                    <option value="Planning Meeting">Planning Meeting</option>
                                    <option value="One-to-One Meeting">One-to-One Meeting</option>
                                </select>
                            </div>
                            {!editingId && (
                                <div>
                                    <label className="text-xs font-medium text-zinc-300 block mb-1">Recurrence</label>
                                    <select
                                        value={form.recurrence}
                                        onChange={(e) => setForm({ ...form, recurrence: e.target.value })}
                                        className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none focus:border-cyan-500/50"
                                    >
                                        <option value="none">Does not repeat</option>
                                        <option value="daily">Daily (next 5 days)</option>
                                        <option value="weekly">Weekly (next 5 weeks)</option>
                                        <option value="monthly">Monthly (next 5 months)</option>
                                    </select>
                                </div>
                            )}
                        </div>

                        <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-900/60 border border-white/5 text-xs text-zinc-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={form.waitingRoomEnabled}
                                onChange={(e) => setForm({ ...form, waitingRoomEnabled: e.target.checked })}
                                className="accent-cyan-500"
                            />
                            Enable waiting room / lobby when supported
                        </label>

                        {conflicts.length > 0 && (
                            <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1">
                                <p className="font-semibold">Schedule Conflict Warning</p>
                                {conflicts.map((c) => (
                                    <p key={c.meetingId} className="text-[11px] text-amber-300/90">
                                        • {c.conflictingUsers.join(", ")} already invited to "{c.title}" ({moment(c.startTime).format("HH:mm")}–{moment(c.endTime).format("HH:mm")})
                                    </p>
                                ))}
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-zinc-300 block">
                                Agenda / Description <span className="text-zinc-500">(optional)</span>
                            </label>
                            <textarea
                                value={form.agenda}
                                onChange={(e) => setForm({ ...form, agenda: e.target.value })}
                                placeholder="Key topics, goals, or preparation notes..."
                                rows={3}
                                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-white/10 text-sm text-white placeholder-zinc-500 outline-none focus:border-cyan-500/50 resize-none"
                            />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                                <label className="text-xs font-medium text-zinc-300 block mb-1">
                                    Date <span className="text-red-400">*</span>
                                </label>
                                <input
                                    type="date"
                                    min={editingId ? undefined : moment().format("YYYY-MM-DD")}
                                    value={form.date}
                                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none focus:border-cyan-500/50"
                                    required
                                />
                            </div>
                            <div>
                                <label className="text-xs font-medium text-zinc-300 block mb-1">
                                    Start Time <span className="text-red-400">*</span>
                                </label>
                                <input
                                    type="time"
                                    value={form.startClock}
                                    onChange={(e) => setForm({ ...form, startClock: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none focus:border-cyan-500/50"
                                    required
                                />
                            </div>
                            <div>
                                <label className="text-xs font-medium text-zinc-300 block mb-1">
                                    End Time <span className="text-red-400">*</span>
                                </label>
                                <input
                                    type="time"
                                    value={form.endClock}
                                    onChange={(e) => setForm({ ...form, endClock: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none focus:border-cyan-500/50"
                                    required
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="text-xs font-medium text-zinc-300 block mb-1">Visibility</label>
                                <select
                                    value={form.visibility}
                                    onChange={(e) => setForm({ ...form, visibility: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none focus:border-cyan-500/50"
                                >
                                    <option value="selected">Selected Teammates Only</option>
                                    <option value="team">Entire Team</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-xs font-medium text-zinc-300 block mb-1">Timezone</label>
                                <input
                                    type="text"
                                    value={form.timezone}
                                    onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-300 outline-none focus:border-cyan-500/50"
                                />
                            </div>
                        </div>

                        {form.visibility === "selected" && (
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <label className="text-xs font-medium text-zinc-300">
                                        Participants <span className="text-red-400">*</span>
                                    </label>
                                    <span className="text-[11px] font-mono text-cyan-400">
                                        Selected ({form.participantIds.length})
                                    </span>
                                </div>
                                <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        value={participantSearch}
                                        onChange={(e) => setParticipantSearch(e.target.value)}
                                        placeholder="Search teammates..."
                                        className="w-full pl-8 pr-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-500/40"
                                    />
                                </div>
                                <div className="max-h-40 overflow-y-auto border border-white/10 rounded-xl p-2 bg-zinc-900/50 space-y-1">
                                    {teammates
                                        .filter((t) => String(t._id) !== String(user?._id))
                                        .filter((t) => {
                                            const q = participantSearch.trim().toLowerCase();
                                            return !q || t.name?.toLowerCase().includes(q) || t.email?.toLowerCase().includes(q);
                                        })
                                        .map((t) => {
                                            const checked = form.participantIds.includes(t._id);
                                            return (
                                                <label
                                                    key={t._id}
                                                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
                                                        checked
                                                            ? "bg-cyan-500/15 border border-cyan-500/30 text-white"
                                                            : "hover:bg-zinc-800/80 border border-transparent text-zinc-200"
                                                    }`}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={(e) => {
                                                            if (e.target.checked) setForm((f) => ({ ...f, participantIds: [...f.participantIds, t._id] }));
                                                            else setForm((f) => ({ ...f, participantIds: f.participantIds.filter((id) => id !== t._id) }));
                                                            if (meetingFormError) setMeetingFormError("");
                                                        }}
                                                        className="accent-cyan-500"
                                                    />
                                                    <span className="truncate flex-1">{t.name}</span>
                                                    <span className="text-[10px] font-mono text-zinc-500">{t.role}</span>
                                                </label>
                                            );
                                        })}
                                </div>
                            </div>
                        )}

                        <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
                            <button
                                type="button"
                                disabled={savingMeeting}
                                onClick={() => setModalOpen(false)}
                                className="px-4 py-2 rounded-xl bg-zinc-900 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={savingMeeting}
                                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-xs font-semibold text-white hover:opacity-90 cursor-pointer disabled:opacity-50"
                            >
                                {savingMeeting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                {savingMeeting ? "Saving..." : editingId ? "Save Changes" : "Schedule Meeting"}
                            </button>
                        </div>
                    </form>
                </div>,
                document.body
            )}
        </DashboardLayout>
    );
};

export default TeamMeetings;
