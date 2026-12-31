import React, { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, X, Users, MessageSquare, CheckSquare, Video, Megaphone, FileText, Loader2 } from "lucide-react";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { UserContext } from "../../context/userContext.jsx";

const GlobalSearchModal = ({ open, onClose }) => {
    const { user } = useContext(UserContext);
    const [query, setQuery] = useState("");
    const [loading, setLoading] = useState(false);
    const [results, setResults] = useState(null);
    const navigate = useNavigate();

    useEffect(() => {
        if (!open) {
            setQuery("");
            setResults(null);
        }
    }, [open]);

    useEffect(() => {
        const handleKey = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                if (open) onClose();
            } else if (e.key === "Escape" && open) {
                onClose();
            }
        };
        window.addEventListener("keydown", handleKey);
        return () => window.removeEventListener("keydown", handleKey);
    }, [open, onClose]);

    useEffect(() => {
        const q = query.trim();
        if (q.length < 2) {
            setResults(null);
            return;
        }
        const timer = setTimeout(async () => {
            try {
                setLoading(true);
                const res = await axiosInstance.get(API_PATHS.WORKSPACE.SEARCH, { params: { q } });
                setResults(res.data);
            } catch {
                // silent
            } finally {
                setLoading(false);
            }
        }, 280);
        return () => clearTimeout(timer);
    }, [query]);

    if (!open) return null;

    const prefix = user?.role === "admin" ? "/admin" : "/user";

    const go = (path) => {
        onClose();
        navigate(path);
    };

    const hasAny =
        results &&
        (results.teammates?.length ||
            results.groups?.length ||
            results.messages?.length ||
            results.tasks?.length ||
            results.meetings?.length ||
            results.announcements?.length ||
            results.files?.length);

    return (
        <div className="fixed inset-0 z-[90] flex items-start justify-center pt-20 px-4 bg-black/75 backdrop-blur-sm" onClick={onClose}>
            <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-2xl bg-zinc-950 border border-white/10 rounded-3xl shadow-[0_25px_80px_rgba(0,0,0,0.9)] overflow-hidden"
            >
                <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
                    <Search className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                    <input
                        autoFocus
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search teammates, messages, groups, tasks, meetings, files..."
                        className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 outline-none"
                    />
                    {loading && <Loader2 className="w-4 h-4 text-cyan-400 animate-spin" />}
                    <button onClick={onClose} className="p-1 text-zinc-400 hover:text-white cursor-pointer">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="max-h-[420px] overflow-y-auto p-3 space-y-4">
                    {query.trim().length < 2 ? (
                        <div className="py-10 text-center text-xs text-zinc-500">
                            Type at least 2 characters to search across your team workspace.
                        </div>
                    ) : !loading && !hasAny ? (
                        <div className="py-10 text-center text-xs text-zinc-500">
                            No matching results found for "{query}".
                        </div>
                    ) : (
                        <>
                            {results?.teammates?.length > 0 && (
                                <Section title="Teammates" icon={<Users className="w-3.5 h-3.5" />}>
                                    {results.teammates.map((t) => (
                                        <Item key={t._id} title={t.name} sub={t.email} onClick={() => go(`${prefix}/teammates`)} />
                                    ))}
                                </Section>
                            )}
                            {results?.groups?.length > 0 && (
                                <Section title="Groups" icon={<MessageSquare className="w-3.5 h-3.5" />}>
                                    {results.groups.map((g) => (
                                        <Item key={g._id} title={g.name} sub={g.description} onClick={() => go(`${prefix}/messaging?c=${g._id}`)} />
                                    ))}
                                </Section>
                            )}
                            {results?.messages?.length > 0 && (
                                <Section title="Messages" icon={<MessageSquare className="w-3.5 h-3.5" />}>
                                    {results.messages.map((m) => (
                                        <Item
                                            key={m._id}
                                            title={m.content}
                                            sub={`${m.sender?.name || "Member"} in ${m.conversationId?.name || "Direct Message"}`}
                                            onClick={() => go(`${prefix}/messaging?c=${m.conversationId?._id || m.conversationId}`)}
                                        />
                                    ))}
                                </Section>
                            )}
                            {results?.tasks?.length > 0 && (
                                <Section title="Tasks" icon={<CheckSquare className="w-3.5 h-3.5" />}>
                                    {results.tasks.map((t) => (
                                        <Item
                                            key={t._id}
                                            title={t.title}
                                            sub={`${t.status} • ${t.priority}`}
                                            onClick={() => go(user?.role === "admin" ? "/admin/tasks" : `/user/task-details/${t._id}`)}
                                        />
                                    ))}
                                </Section>
                            )}
                            {results?.meetings?.length > 0 && (
                                <Section title="Meetings" icon={<Video className="w-3.5 h-3.5" />}>
                                    {results.meetings.map((m) => (
                                        <Item
                                            key={m._id}
                                            title={m.title}
                                            sub={`${new Date(m.startTime).toLocaleString()} • ${m.status}`}
                                            onClick={() => go(`${prefix}/team-meetings?m=${m._id}`)}
                                        />
                                    ))}
                                </Section>
                            )}
                            {results?.announcements?.length > 0 && (
                                <Section title="Announcements" icon={<Megaphone className="w-3.5 h-3.5" />}>
                                    {results.announcements.map((a) => (
                                        <Item key={a._id} title={a.title} sub="Team Announcement" onClick={() => go(`${prefix}/dashboard`)} />
                                    ))}
                                </Section>
                            )}
                            {results?.files?.length > 0 && (
                                <Section title="Files" icon={<FileText className="w-3.5 h-3.5" />}>
                                    {results.files.map((f) => (
                                        <Item
                                            key={f._id}
                                            title={f.title || f.originalName}
                                            sub={f.fileType}
                                            onClick={() => go(user?.role === "admin" ? "/admin/file-manager" : "/user/files")}
                                        />
                                    ))}
                                </Section>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

const Section = ({ title, icon, children }) => (
    <div>
        <div className="flex items-center gap-1.5 px-2 pb-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
            {icon}
            <span>{title}</span>
        </div>
        <div className="space-y-1">{children}</div>
    </div>
);

const Item = ({ title, sub, onClick }) => (
    <button
        onClick={onClick}
        className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-900 border border-transparent hover:border-white/10 transition-colors cursor-pointer"
    >
        <p className="text-xs font-medium text-zinc-100 truncate">{title}</p>
        {sub && <p className="text-[11px] text-zinc-500 truncate">{sub}</p>}
    </button>
);

export default GlobalSearchModal;
