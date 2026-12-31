import React, { useContext, useEffect, useState } from "react";
import { MessageSquare, Send, Trash2 } from "lucide-react";
import moment from "moment";
import toast from "react-hot-toast";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { UserContext } from "../../context/userContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";

const TaskComments = ({ taskId, initialComments = [] }) => {
    const { user } = useContext(UserContext);
    const { socket } = useSocket() || {};
    const [comments, setComments] = useState(initialComments);
    const [text, setText] = useState("");
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        setComments(initialComments);
    }, [initialComments]);

    useEffect(() => {
        if (!socket) return;
        const onComment = ({ taskId: tid, comment }) => {
            if (String(tid) === String(taskId) && comment) {
                setComments((prev) => (prev.some((c) => c._id === comment._id) ? prev : [...prev, comment]));
            }
        };
        socket.on("task:comment", onComment);
        return () => socket.off("task:comment", onComment);
    }, [socket, taskId]);

    const handleAdd = async (e) => {
        e.preventDefault();
        if (!text.trim()) return;
        try {
            setSubmitting(true);
            const res = await axiosInstance.post(API_PATHS.TASKS.ADD_COMMENT(taskId), { text: text.trim() });
            if (res.data?.comment) {
                setComments((prev) => (prev.some((c) => c._id === res.data.comment._id) ? prev : [...prev, res.data.comment]));
            }
            setText("");
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to post comment");
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async (commentId) => {
        try {
            await axiosInstance.delete(API_PATHS.TASKS.DELETE_COMMENT(taskId, commentId));
            setComments((prev) => prev.filter((c) => c._id !== commentId));
        } catch {
            toast.error("Failed to delete comment");
        }
    };

    return (
        <div className="mt-6 bg-zinc-950/70 border border-white/10 rounded-3xl p-5 space-y-4">
            <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-bold text-white">Task Discussion ({comments.length})</h3>
            </div>

            <div className="space-y-2.5 max-h-64 overflow-y-auto">
                {comments.length === 0 ? (
                    <p className="text-xs text-zinc-500">No comments yet. Start the discussion below.</p>
                ) : (
                    comments.map((c) => {
                        const isOwn = String(c.author?._id || c.author) === String(user?._id);
                        return (
                            <div key={c._id} className="p-3 rounded-xl bg-zinc-900/70 border border-white/5 flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-semibold text-white">{c.author?.name || "Teammate"}</span>
                                        <span className="text-[10px] text-zinc-500">{moment(c.createdAt).fromNow()}</span>
                                    </div>
                                    <p className="text-xs text-zinc-300 mt-1 whitespace-pre-wrap">{c.text}</p>
                                </div>
                                {(isOwn || user?.role === "admin") && (
                                    <button onClick={() => handleDelete(c._id)} className="text-zinc-500 hover:text-red-400 cursor-pointer">
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                        );
                    })
                )}
            </div>

            <form onSubmit={handleAdd} className="flex gap-2">
                <input
                    type="text"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Write a comment or update..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none focus:border-cyan-500/50"
                />
                <button
                    type="submit"
                    disabled={submitting}
                    className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                    <Send className="w-3.5 h-3.5" />
                    Post
                </button>
            </form>
        </div>
    );
};

export default TaskComments;
