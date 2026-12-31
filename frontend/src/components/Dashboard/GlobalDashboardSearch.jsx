import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    Search,
    X,
    CheckSquare,
    Users,
    Hash,
    Video,
    Megaphone,
    FileText,
    Loader2,
} from "lucide-react";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";

const GlobalDashboardSearch = ({ isAdmin = false }) => {
    const navigate = useNavigate();
    const baseRoute = isAdmin ? "/admin" : "/user";
    const [query, setQuery] = useState("");
    const [results, setResults] = useState(null);
    const [loading, setLoading] = useState(false);
    const [open, setOpen] = useState(false);
    const containerRef = useRef(null);

    useEffect(() => {
        const onClickOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        const onKeyDown = (e) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", onClickOutside);
        window.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onClickOutside);
            window.removeEventListener("keydown", onKeyDown);
        };
    }, []);

    useEffect(() => {
        const trimmed = query.trim();
        if (trimmed.length < 2) {
            setResults(null);
            setLoading(false);
            return;
        }
        const timer = setTimeout(async () => {
            try {
                setLoading(true);
                const res = await axiosInstance.get(API_PATHS.WORKSPACE.SEARCH, {
                    params: { q: trimmed },
                });
                setResults(res.data || {});
                setOpen(true);
            } catch {
                // silent
            } finally {
                setLoading(false);
            }
        }, 250);
        return () => clearTimeout(timer);
    }, [query]);

    const sections = results
        ? [
              {
                  key: "tasks",
                  label: "Tasks",
                  icon: CheckSquare,
                  items: results.tasks || [],
                  getLabel: (t) => t.title,
                  getSub: (t) => `${t.status} • ${t.priority}`,
                  onClick: (t) =>
                      navigate(isAdmin ? "/admin/tasks" : `/user/task-details/${t._id}`),
              },
              {
                  key: "teammates",
                  label: "Teammates",
                  icon: Users,
                  items: results.teammates || [],
                  getLabel: (u) => u.name,
                  getSub: (u) => u.designation || u.email,
                  onClick: () => navigate(`${baseRoute}/teammates`),
              },
              {
                  key: "groups",
                  label: "Groups",
                  icon: Hash,
                  items: results.groups || [],
                  getLabel: (g) => g.name,
                  getSub: (g) => g.description || "Team Group",
                  onClick: (g) => navigate(`${baseRoute}/messaging?c=${g._id}`),
              },
              {
                  key: "meetings",
                  label: "Meetings",
                  icon: Video,
                  items: results.meetings || [],
                  getLabel: (m) => m.title,
                  getSub: (m) => m.status,
                  onClick: (m) => navigate(`${baseRoute}/team-meetings?m=${m._id}`),
              },
              {
                  key: "announcements",
                  label: "Announcements",
                  icon: Megaphone,
                  items: results.announcements || [],
                  getLabel: (a) => a.title,
                  getSub: (a) => a.priority || "Announcement",
                  onClick: () => navigate(`${baseRoute}/team-hub?tab=announcements`),
              },
              {
                  key: "files",
                  label: "Files",
                  icon: FileText,
                  items: results.files || [],
                  getLabel: (f) => f.name,
                  getSub: (f) => f.fileType || "File",
                  onClick: () => navigate(isAdmin ? "/admin/file-manager" : "/user/files"),
              },
          ].filter((s) => s.items.length > 0)
        : [];

    return (
        <div ref={containerRef} className="relative w-full lg:max-w-md">
            <div className="relative">
                <Search className="w-4 h-4 text-cyan-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                    type="text"
                    value={query}
                    onFocus={() => results && setOpen(true)}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search tasks, teammates, groups, meetings..."
                    className="w-full h-11 pl-11 pr-9 rounded-3xl border border-white/10 bg-zinc-950/80 backdrop-blur-xl text-xs sm:text-sm text-white placeholder-zinc-500 outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-400/60 transition-all"
                />
                {loading ? (
                    <Loader2 className="w-4 h-4 text-cyan-400 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
                ) : (
                    query && (
                        <button
                            type="button"
                            onClick={() => {
                                setQuery("");
                                setResults(null);
                                setOpen(false);
                            }}
                            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                            aria-label="Clear search"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )
                )}
            </div>

            {open && query.trim().length >= 2 && (
                <div className="absolute left-0 right-0 mt-2 bg-zinc-950/95 backdrop-blur-2xl border border-white/15 rounded-3xl shadow-2xl z-50 max-h-96 overflow-y-auto p-3 space-y-3">
                    {sections.length === 0 ? (
                        <p className="text-xs text-zinc-500 text-center py-6">
                            No authorized results found for "{query.trim()}".
                        </p>
                    ) : (
                        sections.map((sec) => {
                            const SecIcon = sec.icon;
                            return (
                                <div key={sec.key} className="space-y-1">
                                    <p className="text-[10px] font-mono uppercase tracking-wider text-cyan-400 px-2 flex items-center gap-1.5">
                                        <SecIcon className="w-3 h-3" />
                                        {sec.label}
                                    </p>
                                    {sec.items.map((item) => (
                                        <button
                                            key={item._id}
                                            type="button"
                                            onClick={() => {
                                                setOpen(false);
                                                sec.onClick(item);
                                            }}
                                            className="w-full text-left px-3 py-2 rounded-2xl hover:bg-white/5 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                                        >
                                            <span className="text-xs font-medium text-white truncate">
                                                {sec.getLabel(item)}
                                            </span>
                                            <span className="text-[10px] text-zinc-400 capitalize flex-shrink-0">
                                                {sec.getSub(item)}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            );
                        })
                    )}
                </div>
            )}
        </div>
    );
};

export default GlobalDashboardSearch;
