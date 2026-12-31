import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import { io } from "socket.io-client";
import toast from "react-hot-toast";
import { UserContext } from "./userContext.jsx";
import axiosInstance from "../utils/axiosInstance.js";
import { API_PATHS } from "../utils/apiPaths.js";

export const SocketContext = createContext(null);

const SOCKET_URL =
    import.meta.env.VITE_SOCKET_URL ||
    import.meta.env.VITE_BASE_URL ||
    "http://localhost:8000";

export const SocketProvider = ({ children }) => {
    const { user, clearUser } = useContext(UserContext);
    const [socket, setSocket] = useState(null);
    const [connected, setConnected] = useState(false);
    const [reconnecting, setReconnecting] = useState(false);
    const [onlineUsers, setOnlineUsers] = useState([]);
    const [unreadNotifications, setUnreadNotifications] = useState(0);
    const [latestNotification, setLatestNotification] = useState(null);
    const [unreadConversationIds, setUnreadConversationIds] = useState([]);
    const [unreadAnnouncementIds, setUnreadAnnouncementIds] = useState([]);
    const [unreadActivityIds, setUnreadActivityIds] = useState([]);
    const [unreadMeetingIds, setUnreadMeetingIds] = useState([]);
    const activeTeamRef = useRef(null);
    const socketRef = useRef(null);
    const activeMessagingConvIdRef = useRef(null);

    const setActiveMessagingConvId = useCallback((convId) => {
        activeMessagingConvIdRef.current = convId ? String(convId) : null;
    }, []);

    const markConversationReadLocally = useCallback((convId) => {
        if (!convId) return;
        const idStr = String(convId);
        setUnreadConversationIds((prev) =>
            prev.includes(idStr) ? prev.filter((id) => id !== idStr) : prev
        );
    }, []);

    const markAnnouncementReadLocally = useCallback((annId) => {
        if (!annId) return;
        const idStr = String(annId);
        setUnreadAnnouncementIds((prev) =>
            prev.includes(idStr) ? prev.filter((id) => id !== idStr) : prev
        );
    }, []);

    const markActivityReadLocally = useCallback((activityId = null) => {
        if (!activityId) {
            setUnreadActivityIds([]);
            return;
        }
        const idStr = String(activityId);
        setUnreadActivityIds((prev) =>
            prev.includes(idStr) ? prev.filter((id) => id !== idStr) : prev
        );
    }, []);

    const markMeetingReadLocally = useCallback((meetingId) => {
        if (!meetingId) return;
        const idStr = String(meetingId);
        setUnreadMeetingIds((prev) =>
            prev.includes(idStr) ? prev.filter((id) => id !== idStr) : prev
        );
    }, []);

    const markAllMeetingsReadLocally = useCallback(() => {
        setUnreadMeetingIds([]);
    }, []);

    const refreshUnreadCount = useCallback(async () => {
        if (!localStorage.getItem("token")) return;
        try {
            const [notifRes, convRes, wsRes, mtgRes] = await Promise.all([
                axiosInstance.get(API_PATHS.NOTIFICATIONS.UNREAD_COUNT),
                axiosInstance.get(API_PATHS.MESSAGING.UNREAD_CONVERSATIONS),
                axiosInstance.get(API_PATHS.WORKSPACE.UNREAD_COUNTS),
                axiosInstance.get(API_PATHS.MEETINGS.UNREAD_COUNT),
            ]);
            setUnreadNotifications(notifRes.data?.unreadCount || 0);
            setUnreadConversationIds(
                Array.isArray(convRes.data?.conversationIds)
                    ? convRes.data.conversationIds.map(String)
                    : []
            );
            setUnreadAnnouncementIds(
                Array.isArray(wsRes.data?.unreadAnnouncementIds)
                    ? wsRes.data.unreadAnnouncementIds.map(String)
                    : []
            );
            setUnreadActivityIds(
                Array.isArray(wsRes.data?.unreadActivityIds)
                    ? wsRes.data.unreadActivityIds.map(String)
                    : []
            );
            setUnreadMeetingIds(
                Array.isArray(mtgRes.data?.meetingIds)
                    ? mtgRes.data.meetingIds.map(String)
                    : []
            );
        } catch {
            // silent
        }
    }, []);

    useEffect(() => {
        const token = localStorage.getItem("token");

        // Clear stale state when user logs out or switches teams
        if (!user || !token) {
            if (socketRef.current) {
                socketRef.current.removeAllListeners();
                socketRef.current.disconnect();
                socketRef.current = null;
            }
            setSocket(null);
            setConnected(false);
            setOnlineUsers([]);
            setUnreadNotifications(0);
            setLatestNotification(null);
            setUnreadConversationIds([]);
            setUnreadAnnouncementIds([]);
            setUnreadActivityIds([]);
            setUnreadMeetingIds([]);
            activeMessagingConvIdRef.current = null;
            activeTeamRef.current = null;
            return;
        }

        const currentTeamKey = `${user._id}:${user.teamId || user.teamCode || ""}`;
        if (activeTeamRef.current && activeTeamRef.current !== currentTeamKey) {
            // Team or user switched: tear down previous socket & clear team state immediately
            if (socketRef.current) {
                socketRef.current.removeAllListeners();
                socketRef.current.disconnect();
                socketRef.current = null;
            }
            setOnlineUsers([]);
            setUnreadNotifications(0);
            setLatestNotification(null);
            setUnreadConversationIds([]);
            setUnreadAnnouncementIds([]);
            setUnreadActivityIds([]);
            setUnreadMeetingIds([]);
            activeMessagingConvIdRef.current = null;
        }
        activeTeamRef.current = currentTeamKey;

        const newSocket = io(SOCKET_URL, {
            auth: { token },
            transports: ["websocket", "polling"],
            reconnection: true,
            reconnectionAttempts: Infinity,
            reconnectionDelay: 1000,
            reconnectionDelayMax: 10000,
        });

        socketRef.current = newSocket;
        setSocket(newSocket);

        newSocket.on("connect", () => {
            setConnected(true);
            setReconnecting(false);
            newSocket.emit("presence:sync");
            refreshUnreadCount();
        });

        newSocket.on("disconnect", () => {
            setConnected(false);
        });

        newSocket.io.on("reconnect_attempt", () => {
            setReconnecting(true);
        });

        newSocket.on("presence:sync", ({ onlineUsers: list }) => {
            setOnlineUsers(Array.isArray(list) ? list : []);
        });

        newSocket.on("user:online", ({ userId }) => {
            setOnlineUsers((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
        });

        newSocket.on("user:offline", ({ userId }) => {
            setOnlineUsers((prev) => prev.filter((id) => id !== userId));
        });

        newSocket.on("notification:new", (notification) => {
            setUnreadNotifications((c) => c + 1);
            setLatestNotification(notification);
            if (notification?.title) {
                toast(notification.title, {
                    duration: 4000,
                    style: {
                        background: "#09090b",
                        color: "#f4f4f5",
                        border: "1px solid rgba(56,189,248,0.3)",
                        fontSize: "12px",
                    },
                });
            }
        });

        newSocket.on("notification:read", ({ unreadCount }) => {
            if (typeof unreadCount === "number") {
                setUnreadNotifications(unreadCount);
            }
        });

        newSocket.on("notification:updated", ({ unreadCount }) => {
            if (typeof unreadCount === "number") {
                setUnreadNotifications(unreadCount);
            }
        });

        newSocket.on("messaging:new-unread", ({ conversationId }) => {
            if (!conversationId) return;
            const idStr = String(conversationId);
            if (activeMessagingConvIdRef.current === idStr && !document.hidden) {
                return;
            }
            setUnreadConversationIds((prev) =>
                prev.includes(idStr) ? prev : [...prev, idStr]
            );
        });

        newSocket.on("messaging:conversation-read", ({ conversationId }) => {
            if (!conversationId) return;
            const idStr = String(conversationId);
            setUnreadConversationIds((prev) =>
                prev.includes(idStr) ? prev.filter((id) => id !== idStr) : prev
            );
        });

        newSocket.on("announcement:new", (ann) => {
            if (!ann?._id || ann.status === "scheduled") return;
            const authorId = String(ann.author?._id || ann.author || "");
            if (authorId === String(user._id)) return;
            if (
                ann.targetType === "selected" &&
                !(ann.recipients || []).some((r) => String(r._id || r) === String(user._id))
            ) {
                return;
            }
            const idStr = String(ann._id);
            setUnreadAnnouncementIds((prev) => (prev.includes(idStr) ? prev : [...prev, idStr]));
        });

        newSocket.on("announcement:deleted", ({ id }) => {
            if (!id) return;
            const idStr = String(id);
            setUnreadAnnouncementIds((prev) =>
                prev.includes(idStr) ? prev.filter((x) => x !== idStr) : prev
            );
        });

        newSocket.on("workspace:announcement-read", ({ announcementId }) => {
            if (!announcementId) return;
            const idStr = String(announcementId);
            setUnreadAnnouncementIds((prev) =>
                prev.includes(idStr) ? prev.filter((x) => x !== idStr) : prev
            );
        });

        newSocket.on("activity:new", (act) => {
            if (!act?._id) return;
            const actorId = String(act.actor?._id || act.actor || "");
            if (actorId === String(user._id)) return;
            const idStr = String(act._id);
            setUnreadActivityIds((prev) => (prev.includes(idStr) ? prev : [...prev, idStr]));
        });

        newSocket.on("workspace:activity-read", ({ activityId }) => {
            if (!activityId) {
                setUnreadActivityIds([]);
                return;
            }
            const idStr = String(activityId);
            setUnreadActivityIds((prev) =>
                prev.includes(idStr) ? prev.filter((x) => x !== idStr) : prev
            );
        });

        newSocket.on("meeting:created", (mtg) => {
            if (!mtg?._id) return;
            const orgId = String(mtg.organizer?._id || mtg.organizer || "");
            if (orgId === String(user._id)) return;
            if (!["scheduled", "starting_soon", "live"].includes(mtg.status)) return;
            const idStr = String(mtg._id);
            setUnreadMeetingIds((prev) => (prev.includes(idStr) ? prev : [...prev, idStr]));
        });

        newSocket.on("meeting:updated", (mtg) => {
            if (!mtg?._id) return;
            const idStr = String(mtg._id);
            if (!["scheduled", "starting_soon", "live"].includes(mtg.status)) {
                setUnreadMeetingIds((prev) =>
                    prev.includes(idStr) ? prev.filter((x) => x !== idStr) : prev
                );
                return;
            }
            const orgId = String(mtg.organizer?._id || mtg.organizer || "");
            const alreadyRead = (mtg.readBy || []).some(
                (r) => String(r._id || r) === String(user._id)
            );
            const isInvited =
                user.role === "admin" ||
                mtg.visibility === "team" ||
                (mtg.participants || []).some(
                    (p) => String(p.user?._id || p.user) === String(user._id)
                );
            if (orgId !== String(user._id) && !alreadyRead && isInvited) {
                setUnreadMeetingIds((prev) => (prev.includes(idStr) ? prev : [...prev, idStr]));
            }
        });

        newSocket.on("meeting:deleted", ({ id }) => {
            if (!id) return;
            const idStr = String(id);
            setUnreadMeetingIds((prev) =>
                prev.includes(idStr) ? prev.filter((x) => x !== idStr) : prev
            );
        });

        newSocket.on("meetings:read", ({ meetingId }) => {
            if (!meetingId) {
                setUnreadMeetingIds([]);
                return;
            }
            const idStr = String(meetingId);
            setUnreadMeetingIds((prev) =>
                prev.includes(idStr) ? prev.filter((x) => x !== idStr) : prev
            );
        });

        newSocket.on("session:revoked", ({ reason }) => {
            toast.error(reason || "Your session has been revoked");
            clearUser();
            window.location.href = "/login";
        });

        refreshUnreadCount();

        return () => {
            newSocket.removeAllListeners();
            newSocket.disconnect();
            if (socketRef.current === newSocket) {
                socketRef.current = null;
            }
        };
    }, [user?._id, user?.teamId, user?.teamCode, clearUser, refreshUnreadCount]);

    const isUserOnline = useCallback(
        (userId) => onlineUsers.includes(String(userId)),
        [onlineUsers]
    );

    return (
        <SocketContext.Provider
            value={{
                socket,
                connected,
                reconnecting,
                onlineUsers,
                isUserOnline,
                unreadNotifications,
                setUnreadNotifications,
                latestNotification,
                refreshUnreadCount,
                unreadConversationIds,
                unreadConversationsCount: unreadConversationIds.length,
                markConversationReadLocally,
                setActiveMessagingConvId,
                unreadAnnouncementIds,
                unreadAnnouncementsCount: unreadAnnouncementIds.length,
                unreadActivityIds,
                unreadActivityCount: unreadActivityIds.length,
                unreadTeamHubCount: unreadAnnouncementIds.length + unreadActivityIds.length,
                markAnnouncementReadLocally,
                markActivityReadLocally,
                unreadMeetingIds,
                unreadMeetingsCount: unreadMeetingIds.length,
                markMeetingReadLocally,
                markAllMeetingsReadLocally,
            }}
        >
            {children}
        </SocketContext.Provider>
    );
};

export const useSocket = () => useContext(SocketContext);
