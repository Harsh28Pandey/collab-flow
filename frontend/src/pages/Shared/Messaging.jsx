import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import {
    Search, Plus, Send, Paperclip, Smile, MoreVertical, ArrowLeft, Info, Pin, Bookmark,
    Reply, Edit2, Trash2, Forward, Check, CheckCheck, Users, Hash, BellOff, Bell, Archive,
    Eraser, X, Download, FileText, Loader2, Shield, UserPlus, UserMinus, MessageSquare
} from "lucide-react";
import moment from "moment";
import toast from "react-hot-toast";
import DashboardLayout from "../../components/layouts/DashboardLayout.jsx";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { UserContext } from "../../context/userContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";

const QUICK_EMOJIS = ["👍", "❤️", "😂", "🎉", "🔥", "👀"];

const formatMessageText = (text = "") => {
    if (!text) return null;
    // Basic safe formatting: links, **bold**, *italic*
    const parts = text.split(/(https?:\/\/[^\s]+)/g);
    return parts.map((part, i) => {
        if (/^https?:\/\//.test(part)) {
            return (
                <a
                    key={i}
                    href={part}
                    target="_blank"
                    rel="noreferrer"
                    className="text-cyan-300 underline hover:text-cyan-200 break-all"
                >
                    {part}
                </a>
            );
        }
        return <span key={i}>{part}</span>;
    });
};

const Messaging = () => {
    const { user } = useContext(UserContext);
    const {
        socket,
        connected,
        isUserOnline,
        markConversationReadLocally,
        setActiveMessagingConvId,
    } = useSocket() || {};
    const [searchParams, setSearchParams] = useSearchParams();

    const [conversations, setConversations] = useState([]);
    const [teammates, setTeammates] = useState([]);
    const [loadingConvs, setLoadingConvs] = useState(true);
    const [convError, setConvError] = useState("");
    const [activeConvId, setActiveConvId] = useState(searchParams.get("c") || null);
    const [convFilter, setConvFilter] = useState("all"); // all | group | direct
    const [convSearch, setConvSearch] = useState("");

    const [messages, setMessages] = useState([]);
    const [loadingMsgs, setLoadingMsgs] = useState(false);
    const [msgError, setMsgError] = useState("");
    const [hasMoreMsgs, setHasMoreMsgs] = useState(false);
    const [msgSearchOpen, setMsgSearchOpen] = useState(false);
    const [msgSearchQuery, setMsgSearchQuery] = useState("");

    const [drafts, setDrafts] = useState({});
    const [replyTo, setReplyTo] = useState(null);
    const [editingMsg, setEditingMsg] = useState(null);
    const [editText, setEditText] = useState("");
    const [savingEdit, setSavingEdit] = useState(false);
    const [pendingAttachments, setPendingAttachments] = useState([]);
    const [uploadingFile, setUploadingFile] = useState(false);
    const [sending, setSending] = useState(false);
    const [failedPayload, setFailedPayload] = useState(null);
    const [typingUsers, setTypingUsers] = useState({});
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);

    const [infoOpen, setInfoOpen] = useState(false);
    const [groupDetails, setGroupDetails] = useState(null);
    const [sharedMedia, setSharedMedia] = useState([]);

    const [createGroupOpen, setCreateGroupOpen] = useState(false);
    const [newGroupName, setNewGroupName] = useState("");
    const [newGroupDesc, setNewGroupDesc] = useState("");
    const [newGroupMembers, setNewGroupMembers] = useState([]);
    const [groupMemberSearch, setGroupMemberSearch] = useState("");
    const [newGroupAnnouncementOnly, setNewGroupAnnouncementOnly] = useState(false);
    const [creatingGroup, setCreatingGroup] = useState(false);
    const [groupFormError, setGroupFormError] = useState("");

    const [newDmOpen, setNewDmOpen] = useState(false);
    const [dmSearch, setDmSearch] = useState("");
    const [forwardMsg, setForwardMsg] = useState(null);
    const [addMemberOpen, setAddMemberOpen] = useState(false);
    const [selectedAddMembers, setSelectedAddMembers] = useState([]);

    const messagesEndRef = useRef(null);
    const messagesContainerRef = useRef(null);
    const fileInputRef = useRef(null);
    const typingTimeoutRef = useRef(null);
    const isAdmin = user?.role === "admin";

    const activeConv = useMemo(
        () => conversations.find((c) => String(c._id) === String(activeConvId)) || null,
        [conversations, activeConvId]
    );

    const getConvDisplay = (conv) => {
        if (!conv) return { title: "", avatar: null, isOnline: false, otherUser: null };
        if (conv.type === "group") {
            return {
                title: conv.name || "Untitled Group",
                avatar: conv.avatar,
                isOnline: false,
                otherUser: null,
            };
        }
        const other = conv.participants?.find((p) => String(p.user?._id || p.user) !== String(user?._id))?.user;
        return {
            title: other?.name || "Direct Message",
            avatar: other?.profileImageUrl,
            isOnline: other?._id ? (isUserOnline ? isUserOnline(other._id) : false) : false,
            otherUser: other,
        };
    };

    const fetchConversations = async () => {
        try {
            setLoadingConvs(true);
            setConvError("");
            const [convRes, tmRes] = await Promise.all([
                axiosInstance.get(API_PATHS.MESSAGING.CONVERSATIONS),
                axiosInstance.get(API_PATHS.TEAMMATES.LIST),
            ]);
            const list = convRes.data?.conversations || [];
            setConversations(list);
            setTeammates(tmRes.data?.teammates || []);

            const paramId = searchParams.get("c");
            if (paramId && list.some((c) => String(c._id) === String(paramId))) {
                setActiveConvId(paramId);
            }
        } catch (err) {
            const msg = err.response?.data?.message || "Failed to load conversations";
            setConvError(msg);
            toast.error(msg);
        } finally {
            setLoadingConvs(false);
        }
    };

    useEffect(() => {
        fetchConversations();
    }, []);

    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === "Escape") {
                if (createGroupOpen && !creatingGroup) setCreateGroupOpen(false);
                if (newDmOpen) setNewDmOpen(false);
                if (forwardMsg) setForwardMsg(null);
                if (addMemberOpen) setAddMemberOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [createGroupOpen, creatingGroup, newDmOpen, forwardMsg, addMemberOpen]);

    const fetchMessages = async (convId, before = null, q = "") => {
        if (!convId) return;
        const container = messagesContainerRef.current;
        const prevScrollHeight = before && container ? container.scrollHeight : 0;
        const prevScrollTop = before && container ? container.scrollTop : 0;
        try {
            setLoadingMsgs(true);
            setMsgError("");
            const res = await axiosInstance.get(API_PATHS.MESSAGING.MESSAGES(convId), {
                params: { before: before || undefined, limit: 35, q: q || undefined },
            });
            const fetched = res.data?.messages || [];
            setHasMoreMsgs(!!res.data?.hasMore);
            if (before) {
                setMessages((prev) => [...fetched, ...prev]);
                requestAnimationFrame(() => {
                    if (messagesContainerRef.current) {
                        const newHeight = messagesContainerRef.current.scrollHeight;
                        messagesContainerRef.current.scrollTop = newHeight - prevScrollHeight + prevScrollTop;
                    }
                });
            } else {
                setMessages(fetched);
                setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "auto" }), 50);
            }
        } catch (err) {
            const msg = err.response?.data?.message || "Failed to load messages";
            setMsgError(msg);
            toast.error(msg);
        } finally {
            setLoadingMsgs(false);
        }
    };

    const markConvRead = async (convId) => {
        if (!convId) return;
        setConversations((prev) => prev.map((c) => (String(c._id) === String(convId) ? { ...c, unreadCount: 0 } : c)));
        markConversationReadLocally?.(convId);
        try {
            if (socket && connected) {
                socket.emit("message:read", { conversationId: convId });
            } else {
                await axiosInstance.patch(API_PATHS.MESSAGING.MARK_READ(convId));
            }
        } catch {
            // silent
        }
    };

    useEffect(() => {
        setActiveMessagingConvId?.(activeConvId);
        return () => setActiveMessagingConvId?.(null);
    }, [activeConvId, setActiveMessagingConvId]);

    useEffect(() => {
        if (!activeConvId) return;
        setSearchParams({ c: activeConvId }, { replace: true });
        setReplyTo(null);
        setEditingMsg(null);
        setEditText("");
        fetchMessages(activeConvId, null, msgSearchQuery);
        markConvRead(activeConvId);

        if (socket && connected) {
            socket.emit("conversation:join", activeConvId);
        }

        if (infoOpen) {
            loadGroupDetails(activeConvId);
        }
    }, [activeConvId]);

    useEffect(() => {
        if (connected && socket && activeConvId) {
            socket.emit("conversation:join", activeConvId);
            fetchMessages(activeConvId, null, msgSearchQuery);
            fetchConversations();
        }
    }, [connected]);

    const loadGroupDetails = async (convId) => {
        try {
            const res = await axiosInstance.get(API_PATHS.MESSAGING.GROUP_DETAILS(convId));
            setGroupDetails(res.data?.group || null);
            setSharedMedia(res.data?.sharedMedia || []);
        } catch {
            // silent
        }
    };

    useEffect(() => {
        if (infoOpen && activeConvId) {
            loadGroupDetails(activeConvId);
        }
    }, [infoOpen, activeConvId]);

    // Real-time Socket.IO listeners
    useEffect(() => {
        if (!socket) return;

        const onNewMessage = (msg) => {
            const convId = String(msg.conversationId);
            setConversations((prev) => {
                const exists = prev.some((c) => String(c._id) === convId);
                if (!exists) {
                    fetchConversations();
                    return prev;
                }
                return prev
                    .map((c) => {
                        if (String(c._id) !== convId) return c;
                        const isCurrent = String(activeConvId) === convId;
                        const isOwn = String(msg.sender?._id || msg.sender) === String(user?._id);
                        return {
                            ...c,
                            lastMessage: {
                                messageId: msg._id,
                                content: msg.content || "Attachment",
                                sender: msg.sender,
                                messageType: msg.messageType,
                                createdAt: msg.createdAt,
                            },
                            unreadCount: isCurrent || isOwn ? 0 : (c.unreadCount || 0) + 1,
                        };
                    })
                    .sort((a, b) => new Date(b.lastMessage?.createdAt || b.updatedAt) - new Date(a.lastMessage?.createdAt || a.updatedAt));
            });

            if (String(activeConvId) === convId) {
                setMessages((prev) => {
                    const existsIdx = prev.findIndex(
                        (m) =>
                            String(m._id) === String(msg._id) ||
                            (msg.clientMessageId && m.clientMessageId === msg.clientMessageId)
                    );
                    if (existsIdx !== -1) {
                        const next = [...prev];
                        next[existsIdx] = msg;
                        return next;
                    }
                    return [...prev, msg];
                });
                setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 40);
                if (String(msg.sender?._id || msg.sender) !== String(user?._id)) {
                    markConvRead(convId);
                }
            }
        };

        const onMessageEdit = (updated) => {
            setMessages((prev) =>
                prev.map((m) => (String(m._id) === String(updated._id) ? updated : m))
            );
            const convId = String(updated.conversationId);
            setConversations((prev) =>
                prev.map((c) => {
                    if (String(c._id) !== convId) return c;
                    const isLatest =
                        updated.isLatestMessage ||
                        String(c.lastMessage?.messageId || "") === String(updated._id);
                    if (!isLatest) return c;
                    return {
                        ...c,
                        lastMessage: {
                            ...c.lastMessage,
                            content: updated.content || "Attachment",
                        },
                    };
                })
            );
        };

        const onMessageDelete = ({ messageId, deletedAt }) => {
            setMessages((prev) =>
                prev.map((m) =>
                    String(m._id) === String(messageId)
                        ? { ...m, deletedAt, content: "This message was deleted", attachments: [] }
                        : m
                )
            );
        };

        const onReaction = ({ messageId, reactions }) => {
            setMessages((prev) =>
                prev.map((m) => (String(m._id) === String(messageId) ? { ...m, reactions } : m))
            );
        };

        const onTypingStart = ({ conversationId, userId, userName }) => {
            if (String(conversationId) === String(activeConvId) && String(userId) !== String(user?._id)) {
                setTypingUsers((prev) => ({ ...prev, [userId]: userName }));
            }
        };

        const onTypingStop = ({ conversationId, userId }) => {
            if (String(conversationId) === String(activeConvId)) {
                setTypingUsers((prev) => {
                    const copy = { ...prev };
                    delete copy[userId];
                    return copy;
                });
            }
        };

        const onMessageRead = ({ conversationId, userId, readAt }) => {
            if (String(conversationId) === String(activeConvId)) {
                setMessages((prev) =>
                    prev.map((m) => {
                        if (m.readBy?.some((r) => String(r.user) === String(userId))) return m;
                        return { ...m, readBy: [...(m.readBy || []), { user: userId, at: readAt }] };
                    })
                );
            }
        };

        const onGroupCreated = (group) => {
            setConversations((prev) => {
                if (prev.some((c) => String(c._id) === String(group._id))) return prev;
                return [group, ...prev];
            });
        };

        const onGroupUpdated = (group) => {
            setConversations((prev) => prev.map((c) => (String(c._id) === String(group._id) ? { ...c, ...group } : c)));
            if (String(activeConvId) === String(group._id)) {
                setGroupDetails(group);
            }
        };

        const onGroupDeleted = ({ conversationId }) => {
            setConversations((prev) => prev.filter((c) => String(c._id) !== String(conversationId)));
            if (String(activeConvId) === String(conversationId)) {
                setActiveConvId(null);
                setMessages([]);
            }
        };

        const onMemberRemoved = ({ conversationId, userId }) => {
            if (String(userId) === String(user?._id)) {
                setConversations((prev) => prev.filter((c) => String(c._id) !== String(conversationId)));
                if (String(activeConvId) === String(conversationId)) {
                    setActiveConvId(null);
                    setMessages([]);
                    toast.error("You were removed from this group");
                }
            } else if (String(activeConvId) === String(conversationId) && infoOpen) {
                loadGroupDetails(conversationId);
            }
        };

        socket.on("message:new", onNewMessage);
        socket.on("message:edit", onMessageEdit);
        socket.on("message:delete", onMessageDelete);
        socket.on("message:reaction", onReaction);
        socket.on("typing:start", onTypingStart);
        socket.on("typing:stop", onTypingStop);
        socket.on("message:read", onMessageRead);
        socket.on("group:created", onGroupCreated);
        socket.on("group:updated", onGroupUpdated);
        socket.on("group:deleted", onGroupDeleted);
        socket.on("group:member-removed", onMemberRemoved);

        return () => {
            socket.off("message:new", onNewMessage);
            socket.off("message:edit", onMessageEdit);
            socket.off("message:delete", onMessageDelete);
            socket.off("message:reaction", onReaction);
            socket.off("typing:start", onTypingStart);
            socket.off("typing:stop", onTypingStop);
            socket.off("message:read", onMessageRead);
            socket.off("group:created", onGroupCreated);
            socket.off("group:updated", onGroupUpdated);
            socket.off("group:deleted", onGroupDeleted);
            socket.off("group:member-removed", onMemberRemoved);
        };
    }, [socket, activeConvId, user?._id, infoOpen]);

    const currentDraft = drafts[activeConvId] || "";
    const setCurrentDraft = (val) => {
        if (!activeConvId) return;
        setDrafts((prev) => ({ ...prev, [activeConvId]: val }));

        if (socket && connected) {
            socket.emit("typing:start", { conversationId: activeConvId });
            clearTimeout(typingTimeoutRef.current);
            typingTimeoutRef.current = setTimeout(() => {
                socket.emit("typing:stop", { conversationId: activeConvId });
            }, 1500);
        }
    };

    const handleFileUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            setUploadingFile(true);
            const formData = new FormData();
            formData.append("file", file);
            const res = await axiosInstance.post(API_PATHS.MESSAGING.UPLOAD, formData, {
                headers: { "Content-Type": "multipart/form-data" },
            });
            if (res.data?.attachment) {
                setPendingAttachments((prev) => [...prev, res.data.attachment]);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "File upload failed");
        } finally {
            setUploadingFile(false);
            e.target.value = "";
        }
    };

    const dispatchMessagePayload = async (payload, isRetry = false) => {
        setSending(true);
        setFailedPayload(null);

        if (!isRetry && String(activeConvId) === String(payload.conversationId)) {
            const optimisticMsg = {
                _id: payload.clientMessageId,
                clientMessageId: payload.clientMessageId,
                conversationId: payload.conversationId,
                sender: {
                    _id: user?._id,
                    name: user?.name,
                    profileImageUrl: user?.profileImageUrl,
                },
                content: payload.content,
                attachments: payload.attachments || [],
                replyTo: replyTo || null,
                createdAt: new Date().toISOString(),
                readBy: [{ user: user?._id, at: new Date().toISOString() }],
                _optimistic: true,
            };
            setMessages((prev) => [...prev, optimisticMsg]);
            setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 30);
        }

        if (socket && connected) {
            socket.emit("typing:stop", { conversationId: payload.conversationId });
            socket.emit("message:send", payload, (ack) => {
                setSending(false);
                if (!ack?.ok) {
                    setMessages((prev) =>
                        prev.filter((m) => m.clientMessageId !== payload.clientMessageId)
                    );
                    setFailedPayload(payload);
                    toast.error(ack?.error || "Failed to send message");
                } else if (ack.message) {
                    setMessages((prev) => {
                        const idx = prev.findIndex(
                            (m) =>
                                String(m._id) === String(ack.message._id) ||
                                (payload.clientMessageId && m.clientMessageId === payload.clientMessageId)
                        );
                        if (idx !== -1) {
                            const next = [...prev];
                            next[idx] = ack.message;
                            return next;
                        }
                        return [...prev, ack.message];
                    });
                }
            });
        } else {
            try {
                const res = await axiosInstance.post(API_PATHS.MESSAGING.SEND_MESSAGE(payload.conversationId), payload);
                if (res.data?.message) {
                    setMessages((prev) => {
                        const idx = prev.findIndex(
                            (m) =>
                                String(m._id) === String(res.data.message._id) ||
                                (payload.clientMessageId && m.clientMessageId === payload.clientMessageId)
                        );
                        if (idx !== -1) {
                            const next = [...prev];
                            next[idx] = res.data.message;
                            return next;
                        }
                        return [...prev, res.data.message];
                    });
                }
            } catch (err) {
                setMessages((prev) =>
                    prev.filter((m) => m.clientMessageId !== payload.clientMessageId)
                );
                setFailedPayload(payload);
                toast.error(err.response?.data?.message || "Failed to send message");
            } finally {
                setSending(false);
            }
        }
    };

    const handleSaveInlineEdit = async () => {
        if (!editingMsg || savingEdit) return;
        const trimmed = editText.trim();
        if (!trimmed) {
            toast.error("Message cannot be empty");
            return;
        }
        if (trimmed === (editingMsg.content || "").trim()) {
            setEditingMsg(null);
            setEditText("");
            return;
        }
        try {
            setSavingEdit(true);
            const res = await axiosInstance.patch(
                API_PATHS.MESSAGING.EDIT_MESSAGE(editingMsg._id),
                { content: trimmed }
            );
            const updated = res.data?.message;
            if (updated) {
                setMessages((prev) =>
                    prev.map((m) => (String(m._id) === String(updated._id) ? updated : m))
                );
                setConversations((prev) =>
                    prev.map((c) => {
                        if (String(c._id) !== String(updated.conversationId)) return c;
                        const isLatest =
                            updated.isLatestMessage ||
                            String(c.lastMessage?.messageId || "") === String(updated._id);
                        if (!isLatest) return c;
                        return {
                            ...c,
                            lastMessage: {
                                ...c.lastMessage,
                                content: updated.content || "Attachment",
                            },
                        };
                    })
                );
            }
            setEditingMsg(null);
            setEditText("");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to update message");
        } finally {
            setSavingEdit(false);
        }
    };

    const handleSend = async (e) => {
        e?.preventDefault();
        if (!activeConvId || sending) return;
        const text = currentDraft.trim();
        if (!text && pendingAttachments.length === 0) return;

        const clientMessageId = `${user._id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const payload = {
            conversationId: activeConvId,
            content: text,
            attachments: pendingAttachments,
            replyTo: replyTo?._id || null,
            clientMessageId,
        };

        setDrafts((prev) => ({ ...prev, [activeConvId]: "" }));
        setPendingAttachments([]);
        setReplyTo(null);
        await dispatchMessagePayload(payload);
    };

    const handleReaction = async (msgId, emoji) => {
        try {
            await axiosInstance.post(API_PATHS.MESSAGING.REACT(msgId), { emoji });
        } catch {
            // silent
        }
    };

    const handleDeleteMsg = async (msgId) => {
        try {
            await axiosInstance.delete(API_PATHS.MESSAGING.DELETE_MESSAGE(msgId));
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to delete");
        }
    };

    const handlePinMsg = async (msgId) => {
        try {
            const res = await axiosInstance.post(API_PATHS.MESSAGING.PIN(msgId));
            toast.success(res.data?.pinned ? "Message pinned" : "Message unpinned");
            if (infoOpen) loadGroupDetails(activeConvId);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to pin");
        }
    };

    const handleBookmarkMsg = async (msgId) => {
        try {
            const res = await axiosInstance.post(API_PATHS.MESSAGING.BOOKMARK(msgId));
            toast.success(res.data?.bookmarked ? "Saved to bookmarks" : "Removed from bookmarks");
        } catch {
            // silent
        }
    };

    const handleForwardTo = async (targetConvId) => {
        if (!forwardMsg) return;
        try {
            await axiosInstance.post(API_PATHS.MESSAGING.SEND_MESSAGE(targetConvId), {
                content: forwardMsg.content,
                attachments: forwardMsg.attachments || [],
                forwardedFrom: {
                    messageId: forwardMsg._id,
                    senderName: forwardMsg.sender?.name || "Teammate",
                },
            });
            toast.success("Message forwarded");
            setForwardMsg(null);
        } catch (err) {
            toast.error("Failed to forward message");
        }
    };

    const handleCreateGroup = async (e) => {
        e.preventDefault();
        if (creatingGroup) return;
        setGroupFormError("");

        if (!newGroupName.trim()) {
            setGroupFormError("Group name is required.");
            return;
        }
        if (newGroupMembers.length === 0) {
            setGroupFormError("Please select at least one authorized teammate.");
            return;
        }

        try {
            setCreatingGroup(true);
            const res = await axiosInstance.post(API_PATHS.MESSAGING.GROUPS, {
                name: newGroupName.trim(),
                description: newGroupDesc.trim(),
                memberIds: newGroupMembers,
                announcementOnly: newGroupAnnouncementOnly,
            });
            setCreateGroupOpen(false);
            setNewGroupName("");
            setNewGroupDesc("");
            setNewGroupMembers([]);
            setGroupMemberSearch("");
            setNewGroupAnnouncementOnly(false);
            if (res.data?.group) {
                setConversations((prev) => [res.data.group, ...prev.filter((c) => c._id !== res.data.group._id)]);
                setActiveConvId(res.data.group._id);
            }
            toast.success("Group created successfully");
        } catch (err) {
            const msg = err.response?.data?.message || "Failed to create group";
            setGroupFormError(msg);
            toast.error(msg);
        } finally {
            setCreatingGroup(false);
        }
    };

    const handleStartDirect = async (targetId) => {
        try {
            const res = await axiosInstance.post(API_PATHS.MESSAGING.CREATE_DIRECT, { participantId: targetId });
            setNewDmOpen(false);
            if (res.data?.conversation) {
                const conv = res.data.conversation;
                setConversations((prev) => (prev.some((c) => c._id === conv._id) ? prev : [conv, ...prev]));
                setActiveConvId(conv._id);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to start conversation");
        }
    };

    const handleAddMembers = async () => {
        if (!activeConvId || selectedAddMembers.length === 0) return;
        try {
            await axiosInstance.post(API_PATHS.MESSAGING.GROUP_MEMBERS(activeConvId), {
                memberIds: selectedAddMembers,
            });
            toast.success("Members added");
            setAddMemberOpen(false);
            setSelectedAddMembers([]);
            loadGroupDetails(activeConvId);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to add members");
        }
    };

    const handleRemoveMember = async (targetUserId) => {
        try {
            await axiosInstance.delete(API_PATHS.MESSAGING.REMOVE_GROUP_MEMBER(activeConvId, targetUserId));
            toast.success("Member removed");
            loadGroupDetails(activeConvId);
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to remove member");
        }
    };

    const filteredConversations = useMemo(() => {
        const q = convSearch.trim().toLowerCase();
        return conversations.filter((c) => {
            if (convFilter !== "all" && c.type !== convFilter) return false;
            if (q) {
                const { title } = getConvDisplay(c);
                return title.toLowerCase().includes(q);
            }
            return true;
        });
    }, [conversations, convFilter, convSearch, user?._id]);

    const activeDisplay = getConvDisplay(activeConv);
    const typingList = Object.values(typingUsers);
    const isActiveGroupAdmin =
        activeConv?.type === "group" &&
        (isAdmin ||
            String(activeConv.createdBy) === String(user?._id) ||
            activeConv.admins?.some((a) => String(a) === String(user?._id)));

    return (
        <DashboardLayout activeMenu="Messaging">
            <div className="h-[calc(100vh-120px)] min-h-[540px] flex bg-zinc-950/70 backdrop-blur-2xl border border-white/10 rounded-3xl overflow-hidden shadow-[0_20px_60px_rgba(0,0,0,0.6)]">
                {/* LEFT PANEL: Conversations */}
                <div
                    className={`${
                        activeConvId ? "hidden md:flex" : "flex"
                    } w-full md:w-80 lg:w-[340px] flex-col border-r border-white/10 flex-shrink-0`}
                >
                    <div className="p-4 border-b border-white/10 space-y-3">
                        <div className="flex items-center justify-between">
                            <h1 className="text-lg font-bold text-white">Messaging</h1>
                            <div className="flex items-center gap-1.5">
                                <button
                                    onClick={() => setNewDmOpen(true)}
                                    title="New Direct Message"
                                    className="p-2 rounded-xl bg-zinc-900 border border-white/10 text-zinc-300 hover:text-cyan-400 cursor-pointer"
                                >
                                    <MessageSquare className="w-4 h-4" />
                                </button>
                                {isAdmin && (
                                    <button
                                        onClick={() => setCreateGroupOpen(true)}
                                        title="Create Group"
                                        className="p-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white hover:opacity-90 cursor-pointer"
                                    >
                                        <Plus className="w-4 h-4" />
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="relative">
                            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={convSearch}
                                onChange={(e) => setConvSearch(e.target.value)}
                                placeholder="Search chats..."
                                className="w-full pl-8 pr-3 py-2 rounded-xl bg-zinc-900/90 border border-white/10 text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-500/40"
                            />
                        </div>

                        <div className="flex gap-1.5">
                            {[
                                { k: "all", l: "All" },
                                { k: "group", l: "Groups" },
                                { k: "direct", l: "Direct" },
                            ].map((tab) => (
                                <button
                                    key={tab.k}
                                    onClick={() => setConvFilter(tab.k)}
                                    className={`flex-1 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                                        convFilter === tab.k
                                            ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
                                            : "text-zinc-400 hover:bg-zinc-900"
                                    }`}
                                >
                                    {tab.l}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto divide-y divide-white/5">
                        {loadingConvs ? (
                            <div className="p-4 space-y-3">
                                {[1, 2, 3, 4, 5].map((i) => (
                                    <div key={i} className="flex items-center gap-3 animate-pulse">
                                        <div className="w-10 h-10 rounded-xl bg-zinc-800/80 flex-shrink-0" />
                                        <div className="flex-1 space-y-2">
                                            <div className="h-3 w-2/3 bg-zinc-800/80 rounded" />
                                            <div className="h-2.5 w-1/2 bg-zinc-900 rounded" />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : convError ? (
                            <div className="p-6 text-center space-y-2">
                                <p className="text-xs text-red-400">{convError}</p>
                                <button
                                    onClick={fetchConversations}
                                    className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-white/10 text-xs text-cyan-300 hover:bg-zinc-800 cursor-pointer"
                                >
                                    Retry
                                </button>
                            </div>
                        ) : filteredConversations.length === 0 ? (
                            <div className="p-8 text-center text-xs text-zinc-500">
                                No conversations yet. Start a direct chat or create a group.
                            </div>
                        ) : (
                            filteredConversations.map((c) => {
                                const d = getConvDisplay(c);
                                const isActive = String(c._id) === String(activeConvId);
                                return (
                                    <button
                                        key={c._id}
                                        onClick={() => setActiveConvId(c._id)}
                                        className={`w-full text-left px-4 py-3 flex items-center gap-3 transition-colors cursor-pointer ${
                                            isActive ? "bg-cyan-500/10 border-l-2 border-cyan-400" : "hover:bg-zinc-900/60"
                                        }`}
                                    >
                                        <div className="relative flex-shrink-0">
                                            {d.avatar ? (
                                                <img src={d.avatar} alt="" className="w-10 h-10 rounded-xl object-cover" />
                                            ) : (
                                                <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-500/30 to-blue-600/30 border border-white/10 flex items-center justify-center text-cyan-300 font-bold text-sm">
                                                    {c.type === "group" ? <Hash className="w-4 h-4" /> : d.title?.charAt(0)}
                                                </div>
                                            )}
                                            {c.type === "direct" && (
                                                <span
                                                    className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-zinc-950 ${
                                                        d.isOnline ? "bg-emerald-500" : "bg-zinc-600"
                                                    }`}
                                                />
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center justify-between gap-1">
                                                <span className="text-xs font-semibold text-white truncate">{d.title}</span>
                                                {c.lastMessage?.createdAt && (
                                                    <span className="text-[10px] text-zinc-500 flex-shrink-0">
                                                        {moment(c.lastMessage.createdAt).format("HH:mm")}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center justify-between gap-1 mt-0.5">
                                                <p className="text-[11px] text-zinc-400 truncate">
                                                    {c.lastMessage?.content || "No messages yet"}
                                                </p>
                                                {c.unreadCount > 0 && (
                                                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-cyan-500 text-zinc-950 text-[10px] font-bold flex items-center justify-center flex-shrink-0">
                                                        {c.unreadCount}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* MAIN CHAT PANEL */}
                <div className={`${activeConvId ? "flex" : "hidden md:flex"} flex-1 flex-col min-w-0`}>
                    {!activeConv ? (
                        <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
                            <div className="w-14 h-14 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 mb-4">
                                <MessageSquare className="w-7 h-7" />
                            </div>
                            <h2 className="text-lg font-bold text-white">Select a conversation</h2>
                            <p className="text-xs text-zinc-400 mt-1 max-w-xs">
                                Choose a team group or direct message from the left panel to start collaborating in real time.
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Chat Header */}
                            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3 bg-zinc-950/60">
                                <div className="flex items-center gap-3 min-w-0">
                                    <button
                                        onClick={() => setActiveConvId(null)}
                                        className="md:hidden p-1.5 rounded-lg bg-zinc-900 text-zinc-300 cursor-pointer"
                                    >
                                        <ArrowLeft className="w-4 h-4" />
                                    </button>
                                    <div className="min-w-0">
                                        <h2 className="text-sm font-bold text-white truncate">{activeDisplay.title}</h2>
                                        <p className="text-[11px] text-zinc-400">
                                            {activeConv.type === "group"
                                                ? `${activeConv.participants?.length || 0} members`
                                                : activeDisplay.isOnline
                                                    ? "Online"
                                                    : "Offline"}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-1.5">
                                    <button
                                        onClick={() => setMsgSearchOpen((v) => !v)}
                                        className={`p-2 rounded-xl border border-white/10 cursor-pointer ${msgSearchOpen ? "bg-cyan-500/20 text-cyan-300" : "bg-zinc-900 text-zinc-400 hover:text-white"}`}
                                        title="Search in conversation"
                                    >
                                        <Search className="w-4 h-4" />
                                    </button>
                                    <button
                                        onClick={() => setInfoOpen((v) => !v)}
                                        className={`p-2 rounded-xl border border-white/10 cursor-pointer ${infoOpen ? "bg-cyan-500/20 text-cyan-300" : "bg-zinc-900 text-zinc-400 hover:text-white"}`}
                                        title="Conversation Details"
                                    >
                                        <Info className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            {/* In-chat Search Bar */}
                            {msgSearchOpen && (
                                <div className="px-4 py-2 border-b border-white/10 bg-zinc-900/50 flex items-center gap-2">
                                    <Search className="w-3.5 h-3.5 text-zinc-400" />
                                    <input
                                        type="text"
                                        value={msgSearchQuery}
                                        onChange={(e) => {
                                            setMsgSearchQuery(e.target.value);
                                            fetchMessages(activeConvId, null, e.target.value);
                                        }}
                                        placeholder="Search messages in this chat..."
                                        className="flex-1 bg-transparent text-xs text-white outline-none"
                                    />
                                    <button
                                        onClick={() => {
                                            setMsgSearchOpen(false);
                                            setMsgSearchQuery("");
                                            fetchMessages(activeConvId, null, "");
                                        }}
                                        className="text-zinc-400 hover:text-white cursor-pointer"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            )}

                            {/* Messages List */}
                            <div
                                ref={messagesContainerRef}
                                className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-3"
                            >
                                {loadingMsgs && messages.length === 0 && (
                                    <div className="space-y-3 py-4">
                                        {[1, 2, 3, 4].map((i) => (
                                            <div key={i} className={`flex ${i % 2 === 0 ? "justify-end" : "justify-start"} animate-pulse`}>
                                                <div className="h-12 w-56 rounded-2xl bg-zinc-900 border border-white/5" />
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {msgError && messages.length === 0 && (
                                    <div className="py-8 text-center space-y-2">
                                        <p className="text-xs text-red-400">{msgError}</p>
                                        <button
                                            onClick={() => fetchMessages(activeConvId, null, msgSearchQuery)}
                                            className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-white/10 text-xs text-cyan-300 hover:bg-zinc-800 cursor-pointer"
                                        >
                                            Retry
                                        </button>
                                    </div>
                                )}

                                {hasMoreMsgs && (
                                    <div className="text-center">
                                        <button
                                            onClick={() => fetchMessages(activeConvId, messages[0]?._id, msgSearchQuery)}
                                            disabled={loadingMsgs}
                                            className="px-3 py-1 rounded-full bg-zinc-900 border border-white/10 text-[11px] text-cyan-300 hover:bg-zinc-800 cursor-pointer"
                                        >
                                            {loadingMsgs ? "Loading..." : "Load older messages"}
                                        </button>
                                    </div>
                                )}

                                {messages.map((m, idx) => {
                                    const isOwn = String(m.sender?._id || m.sender) === String(user?._id);
                                    const prev = messages[idx - 1];
                                    const showDateSep =
                                        !prev || !moment(m.createdAt).isSame(prev.createdAt, "day");

                                    return (
                                        <React.Fragment key={m._id}>
                                            {showDateSep && (
                                                <div className="flex items-center justify-center my-2">
                                                    <span className="px-3 py-0.5 rounded-full bg-zinc-900 border border-white/5 text-[10px] text-zinc-400">
                                                        {moment(m.createdAt).calendar(null, {
                                                            sameDay: "[Today]",
                                                            lastDay: "[Yesterday]",
                                                            sameElse: "MMM D, YYYY",
                                                        })}
                                                    </span>
                                                </div>
                                            )}

                                            <div className={`group flex flex-col ${isOwn ? "items-end" : "items-start"}`}>
                                                {!isOwn && activeConv.type === "group" && (
                                                    <span className="text-[10px] text-zinc-400 ml-1 mb-0.5">
                                                        {m.sender?.name}
                                                    </span>
                                                )}

                                                <div className={`relative max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-xs ${
                                                    m.deletedAt
                                                        ? "bg-zinc-900/40 text-zinc-500 italic border border-white/5"
                                                        : isOwn
                                                            ? "bg-gradient-to-br from-cyan-600/30 to-blue-600/30 border border-cyan-500/30 text-zinc-100"
                                                            : "bg-zinc-900/90 border border-white/10 text-zinc-100"
                                                }`}>
                                                    {m.forwardedFrom?.senderName && (
                                                        <p className="text-[10px] text-cyan-300 mb-1 flex items-center gap-1">
                                                            <Forward className="w-3 h-3" /> Forwarded from {m.forwardedFrom.senderName}
                                                        </p>
                                                    )}

                                                    {m.replyTo && (
                                                        <div className="mb-1.5 pl-2 border-l-2 border-cyan-400/60 text-[11px] text-zinc-400 bg-black/20 rounded p-1">
                                                            <span className="font-semibold text-cyan-300">{m.replyTo.sender?.name}: </span>
                                                            <span className="line-clamp-1">{m.replyTo.content || "Attachment"}</span>
                                                        </div>
                                                    )}

                                                    {editingMsg && String(editingMsg._id) === String(m._id) ? (
                                                        <div className="space-y-2 min-w-[200px] sm:min-w-[280px]">
                                                            <textarea
                                                                autoFocus
                                                                rows={2}
                                                                value={editText}
                                                                onChange={(e) => setEditText(e.target.value)}
                                                                onKeyDown={(e) => {
                                                                    if (e.key === "Enter" && !e.shiftKey) {
                                                                        e.preventDefault();
                                                                        handleSaveInlineEdit();
                                                                    } else if (e.key === "Escape") {
                                                                        e.preventDefault();
                                                                        setEditingMsg(null);
                                                                        setEditText("");
                                                                    }
                                                                }}
                                                                className="w-full px-2.5 py-1.5 rounded-xl bg-zinc-950/80 border border-cyan-500/40 text-xs text-white outline-none resize-none"
                                                                placeholder="Edit message..."
                                                            />
                                                            <div className="flex items-center justify-between gap-2 text-[10px]">
                                                                <span className="text-zinc-400">Enter to save · Esc to cancel</span>
                                                                <div className="flex items-center gap-1.5">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setEditingMsg(null);
                                                                            setEditText("");
                                                                        }}
                                                                        disabled={savingEdit}
                                                                        className="px-2 py-1 rounded-lg bg-zinc-900 border border-white/10 text-zinc-300 hover:text-white cursor-pointer"
                                                                    >
                                                                        Cancel
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={handleSaveInlineEdit}
                                                                        disabled={savingEdit || !editText.trim()}
                                                                        className="px-2.5 py-1 rounded-lg bg-cyan-500 text-zinc-950 font-semibold hover:bg-cyan-400 disabled:opacity-50 cursor-pointer flex items-center gap-1"
                                                                    >
                                                                        {savingEdit && <Loader2 className="w-3 h-3 animate-spin" />}
                                                                        Save
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        m.content && (
                                                            <p className="whitespace-pre-wrap break-words leading-relaxed">
                                                                {formatMessageText(m.content)}
                                                            </p>
                                                        )
                                                    )}

                                                    {m.attachments?.length > 0 && (
                                                        <div className="mt-2 space-y-2">
                                                            {m.attachments.map((att, aIdx) =>
                                                                att.fileType === "image" ? (
                                                                    <a key={aIdx} href={att.url} target="_blank" rel="noreferrer">
                                                                        <img
                                                                            src={att.url}
                                                                            alt={att.name}
                                                                            className="max-h-56 rounded-xl border border-white/10 object-cover"
                                                                        />
                                                                    </a>
                                                                ) : (
                                                                    <a
                                                                        key={aIdx}
                                                                        href={att.url}
                                                                        target="_blank"
                                                                        rel="noreferrer"
                                                                        className="flex items-center gap-2 p-2 rounded-xl bg-black/30 border border-white/10 hover:border-cyan-500/30"
                                                                    >
                                                                        <FileText className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                                                                        <span className="truncate flex-1">{att.name}</span>
                                                                        <Download className="w-3.5 h-3.5 text-zinc-400" />
                                                                    </a>
                                                                )
                                                            )}
                                                        </div>
                                                    )}

                                                    <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-zinc-400">
                                                        {m.editedAt && <span>Edited</span>}
                                                        <span>{moment(m.createdAt).format("HH:mm")}</span>
                                                        {isOwn && !m.deletedAt && (
                                                            m._optimistic ? (
                                                                <Loader2 className="w-3 h-3 animate-spin text-zinc-400" />
                                                            ) : m.readBy?.length > 1 ? (
                                                                <CheckCheck className="w-3 h-3 text-cyan-400" />
                                                            ) : (
                                                                <Check className="w-3 h-3 text-zinc-400" />
                                                            )
                                                        )}
                                                    </div>

                                                    {/* Hover Actions */}
                                                    {!m.deletedAt && (
                                                        <div className={`hidden group-hover:flex items-center gap-0.5 absolute -top-7 ${isOwn ? "right-0" : "left-0"} bg-zinc-950 border border-white/10 rounded-xl px-1.5 py-1 shadow-lg z-20`}>
                                                            {QUICK_EMOJIS.slice(0, 3).map((em) => (
                                                                <button key={em} onClick={() => handleReaction(m._id, em)} className="px-1 hover:scale-110 cursor-pointer">
                                                                    {em}
                                                                </button>
                                                            ))}
                                                            <button onClick={() => setReplyTo(m)} title="Reply" className="p-1 text-zinc-400 hover:text-white cursor-pointer">
                                                                <Reply className="w-3 h-3" />
                                                            </button>
                                                            <button onClick={() => setForwardMsg(m)} title="Forward" className="p-1 text-zinc-400 hover:text-white cursor-pointer">
                                                                <Forward className="w-3 h-3" />
                                                            </button>
                                                            <button onClick={() => handleBookmarkMsg(m._id)} title="Bookmark" className="p-1 text-zinc-400 hover:text-cyan-400 cursor-pointer">
                                                                <Bookmark className="w-3 h-3" />
                                                            </button>
                                                            <button onClick={() => handlePinMsg(m._id)} title="Pin" className="p-1 text-zinc-400 hover:text-amber-400 cursor-pointer">
                                                                <Pin className="w-3 h-3" />
                                                            </button>
                                                            {isOwn && (
                                                                <button
                                                                    onClick={() => {
                                                                        setEditingMsg(m);
                                                                        setEditText(m.content || "");
                                                                    }}
                                                                    title="Edit"
                                                                    className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                                                                >
                                                                    <Edit2 className="w-3 h-3" />
                                                                </button>
                                                            )}
                                                            {(isOwn || isActiveGroupAdmin) && (
                                                                <button onClick={() => handleDeleteMsg(m._id)} title="Delete" className="p-1 text-zinc-400 hover:text-red-400 cursor-pointer">
                                                                    <Trash2 className="w-3 h-3" />
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Reactions */}
                                                {m.reactions?.length > 0 && (
                                                    <div className="flex flex-wrap gap-1 mt-1">
                                                        {m.reactions.map((r) => (
                                                            <button
                                                                key={r.emoji}
                                                                onClick={() => handleReaction(m._id, r.emoji)}
                                                                className="px-1.5 py-0.5 rounded-full bg-zinc-900 border border-white/10 text-[11px] flex items-center gap-1 cursor-pointer hover:border-cyan-500/40"
                                                            >
                                                                <span>{r.emoji}</span>
                                                                <span className="text-[10px] text-zinc-400">{r.users?.length || 0}</span>
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </React.Fragment>
                                    );
                                })}
                                <div ref={messagesEndRef} />
                            </div>

                            {/* Typing indicator */}
                            {typingList.length > 0 && (
                                <div className="px-4 py-1 text-[11px] text-cyan-400 italic">
                                    {typingList.join(", ")} {typingList.length === 1 ? "is" : "are"} typing...
                                </div>
                            )}

                            {/* Reply Banner */}
                            {replyTo && (
                                <div className="px-4 py-2 bg-zinc-900/80 border-t border-white/10 flex items-center justify-between text-xs">
                                    <div className="truncate">
                                        <span className="text-cyan-400 font-semibold">
                                            {`Replying to ${replyTo.sender?.name}: `}
                                        </span>
                                        <span className="text-zinc-400">{replyTo.content}</span>
                                    </div>
                                    <button
                                        onClick={() => setReplyTo(null)}
                                        className="text-zinc-400 hover:text-white cursor-pointer"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            )}

                            {/* Pending Attachments */}
                            {pendingAttachments.length > 0 && (
                                <div className="px-4 py-2 bg-zinc-900/60 border-t border-white/10 flex flex-wrap gap-2">
                                    {pendingAttachments.map((att, idx) => (
                                        <div key={idx} className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800 text-xs text-zinc-200">
                                            <span className="truncate max-w-[140px]">{att.name}</span>
                                            <button
                                                onClick={() => setPendingAttachments((p) => p.filter((_, i) => i !== idx))}
                                                className="text-zinc-400 hover:text-red-400 cursor-pointer"
                                            >
                                                <X className="w-3 h-3" />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Failed Send Retry Bar */}
                            {failedPayload && (
                                <div className="px-4 py-2 bg-red-500/10 border-t border-red-500/20 flex items-center justify-between text-xs text-red-300">
                                    <span>Message failed to send.</span>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => dispatchMessagePayload(failedPayload, true)}
                                            className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 font-semibold cursor-pointer"
                                        >
                                            Retry
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setFailedPayload(null)}
                                            className="text-zinc-400 hover:text-white cursor-pointer"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Composer */}
                            <form onSubmit={handleSend} className="p-3 border-t border-white/10 flex items-end gap-2 bg-zinc-950/80 relative">
                                <input ref={fileInputRef} type="file" onChange={handleFileUpload} className="hidden" />
                                <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    disabled={uploadingFile}
                                    className="p-2.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-400 hover:text-cyan-400 cursor-pointer flex-shrink-0"
                                    title="Attach file"
                                >
                                    {uploadingFile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
                                </button>

                                <div className="relative flex-shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => setShowEmojiPicker((v) => !v)}
                                        className="p-2.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-400 hover:text-cyan-400 cursor-pointer"
                                        title="Insert emoji"
                                    >
                                        <Smile className="w-4 h-4" />
                                    </button>
                                    {showEmojiPicker && (
                                        <div className="absolute bottom-12 left-0 bg-zinc-900 border border-white/10 rounded-xl p-2 flex gap-1.5 shadow-xl z-30">
                                            {QUICK_EMOJIS.map((em) => (
                                                <button
                                                    type="button"
                                                    key={em}
                                                    onClick={() => {
                                                        setCurrentDraft(currentDraft + em);
                                                        setShowEmojiPicker(false);
                                                    }}
                                                    className="text-base hover:scale-125 transition-transform cursor-pointer"
                                                >
                                                    {em}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <textarea
                                    rows={1}
                                    value={currentDraft}
                                    onChange={(e) => setCurrentDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && !e.shiftKey) {
                                            e.preventDefault();
                                            handleSend(e);
                                        }
                                    }}
                                    placeholder={
                                        activeConv.announcementOnly && !isActiveGroupAdmin
                                            ? "Only group admins can send messages here"
                                            : "Type a message... (Shift+Enter for new line)"
                                    }
                                    disabled={activeConv.announcementOnly && !isActiveGroupAdmin}
                                    className="flex-1 min-w-0 max-h-32 resize-none px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-white/10 text-xs sm:text-sm text-white placeholder-zinc-500 outline-none focus:border-cyan-500/50"
                                />

                                <button
                                    type="submit"
                                    disabled={
                                        sending ||
                                        (activeConv.announcementOnly && !isActiveGroupAdmin) ||
                                        (!currentDraft.trim() && pendingAttachments.length === 0)
                                    }
                                    className="p-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white hover:opacity-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0"
                                    title="Send message"
                                >
                                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                                </button>
                            </form>
                        </>
                    )}
                </div>

                {/* RIGHT PANEL: Group / Chat Info */}
                {infoOpen && activeConv && (
                    <div className="w-72 lg:w-80 border-l border-white/10 bg-zinc-950/90 overflow-y-auto p-4 space-y-5 flex-shrink-0">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-white">Details</h3>
                            <button onClick={() => setInfoOpen(false)} className="text-zinc-400 hover:text-white cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {groupDetails?.description && (
                            <p className="text-xs text-zinc-400 leading-relaxed">{groupDetails.description}</p>
                        )}

                        {/* Quick Controls */}
                        <div className="grid grid-cols-3 gap-2">
                            <button
                                onClick={async () => {
                                    await axiosInstance.patch(API_PATHS.MESSAGING.MUTE(activeConvId));
                                    fetchConversations();
                                    toast.success("Updated mute preference");
                                }}
                                className="p-2 rounded-xl bg-zinc-900 border border-white/10 text-[11px] text-zinc-300 flex flex-col items-center gap-1 cursor-pointer hover:border-cyan-500/30"
                            >
                                {activeConv.isMuted ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                                {activeConv.isMuted ? "Unmute" : "Mute"}
                            </button>
                            <button
                                onClick={async () => {
                                    await axiosInstance.patch(API_PATHS.MESSAGING.ARCHIVE(activeConvId));
                                    setActiveConvId(null);
                                    fetchConversations();
                                    toast.success("Conversation archived");
                                }}
                                className="p-2 rounded-xl bg-zinc-900 border border-white/10 text-[11px] text-zinc-300 flex flex-col items-center gap-1 cursor-pointer hover:border-cyan-500/30"
                            >
                                <Archive className="w-3.5 h-3.5" />
                                Archive
                            </button>
                            <button
                                onClick={async () => {
                                    await axiosInstance.post(API_PATHS.MESSAGING.CLEAR(activeConvId));
                                    setMessages([]);
                                    toast.success("Local view cleared");
                                }}
                                className="p-2 rounded-xl bg-zinc-900 border border-white/10 text-[11px] text-zinc-300 flex flex-col items-center gap-1 cursor-pointer hover:border-cyan-500/30"
                            >
                                <Eraser className="w-3.5 h-3.5" />
                                Clear
                            </button>
                        </div>

                        {/* Members */}
                        {activeConv.type === "group" && (
                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-[11px] font-mono uppercase text-zinc-500">
                                        Members ({groupDetails?.participants?.length || activeConv.participants?.length})
                                    </span>
                                    {isActiveGroupAdmin && (
                                        <button
                                            onClick={() => setAddMemberOpen(true)}
                                            className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
                                        >
                                            <UserPlus className="w-3.5 h-3.5" /> Add
                                        </button>
                                    )}
                                </div>
                                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                                    {(groupDetails?.participants || activeConv.participants || []).map((p) => (
                                        <div key={p.user?._id || p.user} className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-zinc-900/60 text-xs">
                                            <div className="truncate">
                                                <p className="text-zinc-200 font-medium truncate">{p.user?.name}</p>
                                                <p className="text-[10px] text-zinc-500">{p.role}</p>
                                            </div>
                                            {isActiveGroupAdmin && String(p.user?._id) !== String(groupDetails?.createdBy) && (
                                                <button
                                                    onClick={() => handleRemoveMember(p.user?._id)}
                                                    className="text-zinc-500 hover:text-red-400 cursor-pointer"
                                                    title="Remove member"
                                                >
                                                    <UserMinus className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Pinned Messages */}
                        {groupDetails?.pinnedMessages?.length > 0 && (
                            <div>
                                <p className="text-[11px] font-mono uppercase text-zinc-500 mb-2">Pinned Messages</p>
                                <div className="space-y-1.5">
                                    {groupDetails.pinnedMessages.map((pm) => (
                                        <div key={pm._id} className="p-2.5 rounded-xl bg-zinc-900/60 border border-white/5 text-xs">
                                            <p className="text-cyan-300 text-[10px] font-semibold">{pm.sender?.name}</p>
                                            <p className="text-zinc-300 line-clamp-2 mt-0.5">{pm.content}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Shared Media */}
                        {sharedMedia.length > 0 && (
                            <div>
                                <p className="text-[11px] font-mono uppercase text-zinc-500 mb-2">Shared Files</p>
                                <div className="space-y-1.5">
                                    {sharedMedia.slice(0, 8).map((sm) =>
                                        sm.attachments?.map((att, idx) => (
                                            <a
                                                key={`${sm._id}-${idx}`}
                                                href={att.url}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="flex items-center gap-2 p-2 rounded-xl bg-zinc-900/60 border border-white/5 hover:border-cyan-500/30 text-xs text-zinc-300"
                                            >
                                                <FileText className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                                                <span className="truncate flex-1">{att.name}</span>
                                            </a>
                                        ))
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Create Group Modal (Admin) — Portaled to document.body */}
            {createGroupOpen && createPortal(
                <div
                    className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
                    onClick={() => !creatingGroup && setCreateGroupOpen(false)}
                >
                    <form
                        onSubmit={handleCreateGroup}
                        onClick={(e) => e.stopPropagation()}
                        className="bg-zinc-950 border border-white/15 rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-[0_25px_70px_rgba(0,0,0,0.9)] max-h-[90vh] overflow-y-auto my-auto"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <h3 className="text-base font-bold text-white">Create Team Group</h3>
                                <p className="text-xs text-zinc-400 mt-0.5">
                                    Start a private group conversation with authorized teammates.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => !creatingGroup && setCreateGroupOpen(false)}
                                className="p-1.5 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {groupFormError && (
                            <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                                {groupFormError}
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-zinc-300 block">
                                Group Name <span className="text-red-400">*</span>
                            </label>
                            <input
                                type="text"
                                value={newGroupName}
                                onChange={(e) => {
                                    setNewGroupName(e.target.value);
                                    if (groupFormError) setGroupFormError("");
                                }}
                                placeholder="e.g. Engineering, Product Launch, Design"
                                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-white/10 text-sm text-white placeholder-zinc-500 outline-none focus:border-cyan-500/50"
                                required
                            />
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-zinc-300 block">
                                Description <span className="text-zinc-500">(optional)</span>
                            </label>
                            <textarea
                                value={newGroupDesc}
                                onChange={(e) => setNewGroupDesc(e.target.value)}
                                placeholder="What is this group for?"
                                rows={2}
                                className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-white/10 text-sm text-white placeholder-zinc-500 outline-none focus:border-cyan-500/50 resize-none"
                            />
                        </div>

                        <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-zinc-900/60 border border-white/5 text-xs text-zinc-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={newGroupAnnouncementOnly}
                                onChange={(e) => setNewGroupAnnouncementOnly(e.target.checked)}
                                className="accent-cyan-500"
                            />
                            <span>Announcement-only mode (only group admins can post)</span>
                        </label>

                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <label className="text-xs font-medium text-zinc-300">
                                    Select Teammates <span className="text-red-400">*</span>
                                </label>
                                <span className="text-[11px] font-mono text-cyan-400">
                                    Selected ({newGroupMembers.length})
                                </span>
                            </div>

                            {newGroupMembers.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                    {newGroupMembers.map((id) => {
                                        const tm = teammates.find((t) => String(t._id) === String(id));
                                        if (!tm) return null;
                                        return (
                                            <span
                                                key={id}
                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-[11px] text-cyan-300"
                                            >
                                                {tm.name}
                                                <button
                                                    type="button"
                                                    onClick={() => setNewGroupMembers((p) => p.filter((x) => x !== id))}
                                                    className="hover:text-white cursor-pointer"
                                                >
                                                    <X className="w-3 h-3" />
                                                </button>
                                            </span>
                                        );
                                    })}
                                </div>
                            )}

                            <div className="relative">
                                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={groupMemberSearch}
                                    onChange={(e) => setGroupMemberSearch(e.target.value)}
                                    placeholder="Search teammates by name or email..."
                                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-500/40"
                                />
                            </div>

                            <div className="max-h-44 overflow-y-auto space-y-1 border border-white/10 rounded-xl p-2 bg-zinc-900/50">
                                {teammates
                                    .filter((t) => String(t._id) !== String(user?._id))
                                    .filter((t) => {
                                        const q = groupMemberSearch.trim().toLowerCase();
                                        return !q || t.name?.toLowerCase().includes(q) || t.email?.toLowerCase().includes(q);
                                    })
                                    .map((t) => {
                                        const checked = newGroupMembers.includes(t._id);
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
                                                        if (e.target.checked) setNewGroupMembers((p) => [...p, t._id]);
                                                        else setNewGroupMembers((p) => p.filter((id) => id !== t._id));
                                                        if (groupFormError) setGroupFormError("");
                                                    }}
                                                    className="accent-cyan-500"
                                                />
                                                <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-cyan-500/30 to-blue-600/30 flex items-center justify-center text-[11px] font-bold text-cyan-300 uppercase flex-shrink-0">
                                                    {t.name?.charAt(0)}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="font-medium truncate">{t.name}</p>
                                                    <p className="text-[10px] text-zinc-500 truncate">{t.email}</p>
                                                </div>
                                                <span className="text-[10px] font-mono uppercase text-zinc-400">{t.role}</span>
                                            </label>
                                        );
                                    })}
                                {teammates.filter((t) => String(t._id) !== String(user?._id)).length === 0 && (
                                    <p className="text-xs text-zinc-500 text-center py-4">No other teammates in this team yet.</p>
                                )}
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                            <button
                                type="button"
                                disabled={creatingGroup}
                                onClick={() => setCreateGroupOpen(false)}
                                className="px-4 py-2 rounded-xl bg-zinc-900 text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={creatingGroup}
                                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-xs font-semibold text-white hover:opacity-90 cursor-pointer disabled:opacity-50"
                            >
                                {creatingGroup && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                {creatingGroup ? "Creating..." : "Create Group"}
                            </button>
                        </div>
                    </form>
                </div>,
                document.body
            )}

            {/* New Direct Message Modal — Portaled */}
            {newDmOpen && createPortal(
                <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setNewDmOpen(false)}>
                    <div onClick={(e) => e.stopPropagation()} className="bg-zinc-950 border border-white/15 rounded-3xl max-w-sm w-full p-5 space-y-3 shadow-2xl">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-white">Start Direct Message</h3>
                            <button onClick={() => setNewDmOpen(false)} className="text-zinc-400 hover:text-white cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <input
                            type="text"
                            value={dmSearch}
                            onChange={(e) => setDmSearch(e.target.value)}
                            placeholder="Search teammate..."
                            className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white placeholder-zinc-500 outline-none"
                        />
                        <div className="max-h-72 overflow-y-auto space-y-1">
                            {teammates
                                .filter((t) => String(t._id) !== String(user?._id))
                                .filter((t) => !dmSearch.trim() || t.name?.toLowerCase().includes(dmSearch.trim().toLowerCase()))
                                .map((t) => (
                                    <button
                                        key={t._id}
                                        onClick={() => handleStartDirect(t._id)}
                                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-900 flex items-center gap-3 cursor-pointer"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-cyan-500/20 text-cyan-300 flex items-center justify-center font-bold text-xs uppercase">
                                            {t.name?.charAt(0)}
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-xs font-semibold text-white truncate">{t.name}</p>
                                            <p className="text-[11px] text-zinc-500 truncate">{t.email}</p>
                                        </div>
                                    </button>
                                ))}
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Forward Message Modal — Portaled */}
            {forwardMsg && createPortal(
                <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setForwardMsg(null)}>
                    <div onClick={(e) => e.stopPropagation()} className="bg-zinc-950 border border-white/15 rounded-3xl max-w-sm w-full p-5 space-y-3 shadow-2xl">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-white">Forward Message To</h3>
                            <button onClick={() => setForwardMsg(null)} className="text-zinc-400 hover:text-white cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="max-h-64 overflow-y-auto space-y-1">
                            {conversations.map((c) => {
                                const d = getConvDisplay(c);
                                return (
                                    <button
                                        key={c._id}
                                        onClick={() => handleForwardTo(c._id)}
                                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-900 text-xs text-zinc-200 cursor-pointer"
                                    >
                                        {d.title}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Add Group Members Modal — Portaled */}
            {addMemberOpen && createPortal(
                <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setAddMemberOpen(false)}>
                    <div onClick={(e) => e.stopPropagation()} className="bg-zinc-950 border border-white/15 rounded-3xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-white">Add Members</h3>
                            <button onClick={() => setAddMemberOpen(false)} className="text-zinc-400 hover:text-white cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="max-h-56 overflow-y-auto space-y-1">
                            {teammates
                                .filter((t) => !groupDetails?.participants?.some((p) => String(p.user?._id) === String(t._id)))
                                .map((t) => (
                                    <label key={t._id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-zinc-900 text-xs text-zinc-200 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={selectedAddMembers.includes(t._id)}
                                            onChange={(e) => {
                                                if (e.target.checked) setSelectedAddMembers((p) => [...p, t._id]);
                                                else setSelectedAddMembers((p) => p.filter((id) => id !== t._id));
                                            }}
                                        />
                                        <span>{t.name}</span>
                                    </label>
                                ))}
                        </div>
                        <div className="flex justify-end gap-2">
                            <button onClick={() => setAddMemberOpen(false)} className="px-3 py-1.5 rounded-xl bg-zinc-900 text-xs text-zinc-300 cursor-pointer">
                                Cancel
                            </button>
                            <button onClick={handleAddMembers} className="px-3 py-1.5 rounded-xl bg-cyan-500 text-zinc-950 font-semibold text-xs cursor-pointer">
                                Add Selected
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </DashboardLayout>
    );
};

export default Messaging;
