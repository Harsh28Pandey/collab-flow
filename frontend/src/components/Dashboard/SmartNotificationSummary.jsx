import React from "react";
import { useNavigate } from "react-router-dom";
import { Bell, MessageSquare, Megaphone, Activity } from "lucide-react";

const SmartNotificationSummary = ({ summary = {}, isAdmin = false }) => {
    const navigate = useNavigate();
    const baseRoute = isAdmin ? "/admin" : "/user";

    const items = [
        {
            key: "conversations",
            label: "Unread Chats",
            count: summary.unreadConversations || 0,
            icon: MessageSquare,
            accent: "text-cyan-400 bg-cyan-500/10",
            onClick: () => navigate(`${baseRoute}/messaging`),
        },
        {
            key: "announcements",
            label: "New Announcements",
            count: summary.unreadAnnouncements || 0,
            icon: Megaphone,
            accent: "text-amber-400 bg-amber-500/10",
            onClick: () => navigate(`${baseRoute}/team-hub?tab=announcements`),
        },
        {
            key: "activities",
            label: "Team Updates",
            count: summary.unreadActivities || 0,
            icon: Activity,
            accent: "text-purple-400 bg-purple-500/10",
            onClick: () => navigate(`${baseRoute}/team-hub?tab=activity`),
        },
        {
            key: "notifications",
            label: "Alerts & Reminders",
            count: summary.unreadNotifications || 0,
            icon: Bell,
            accent: "text-emerald-400 bg-emerald-500/10",
            onClick: () => navigate(`${baseRoute}/team-meetings`),
        },
    ];

    return (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {items.map((item) => {
                const Icon = item.icon;
                return (
                    <button
                        key={item.key}
                        type="button"
                        onClick={item.onClick}
                        className="bg-zinc-950/60 backdrop-blur-xl border border-white/10 hover:border-cyan-500/35 rounded-3xl p-4 flex items-center justify-between gap-3 text-left transition-all cursor-pointer group"
                    >
                        <div className="flex items-center gap-3 min-w-0">
                            <div
                                className={`w-9 h-9 rounded-2xl flex items-center justify-center flex-shrink-0 ${item.accent}`}
                            >
                                <Icon className="w-4 h-4" />
                            </div>
                            <span className="text-xs font-medium text-zinc-300 group-hover:text-white truncate">
                                {item.label}
                            </span>
                        </div>
                        <span
                            className={`min-w-[26px] h-6 px-2 rounded-full text-xs font-bold flex items-center justify-center flex-shrink-0 ${
                                item.count > 0
                                    ? "bg-cyan-500 text-zinc-950"
                                    : "bg-zinc-900 text-zinc-500"
                            }`}
                        >
                            {item.count > 99 ? "99+" : item.count}
                        </span>
                    </button>
                );
            })}
        </div>
    );
};

export default SmartNotificationSummary;
