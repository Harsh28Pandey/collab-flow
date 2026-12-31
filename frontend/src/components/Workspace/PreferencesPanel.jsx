import React, { useContext, useEffect, useState } from "react";
import { Bell, ShieldCheck, Save, Loader2 } from "lucide-react";
import moment from "moment";
import toast from "react-hot-toast";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { UserContext } from "../../context/userContext.jsx";

const PreferencesPanel = () => {
    const { user } = useContext(UserContext);
    const isAdmin = user?.role === "admin";

    const [prefs, setPrefs] = useState({
        directMessages: true,
        groupMessages: true,
        taskAssignments: true,
        meetingReminders: true,
        announcements: true,
        emailNotifications: false,
        soundEnabled: true,
    });
    const [uiPrefs, setUiPrefs] = useState({
        density: "comfortable",
        defaultMessagingView: "all",
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        language: "en",
    });
    const [saving, setSaving] = useState(false);
    const [auditLogs, setAuditLogs] = useState([]);
    const [loadingAudit, setLoadingAudit] = useState(false);

    useEffect(() => {
        if (user?.notificationPreferences) {
            setPrefs((prev) => ({ ...prev, ...user.notificationPreferences }));
        }
        if (user?.uiPreferences) {
            setUiPrefs((prev) => ({ ...prev, ...user.uiPreferences }));
        }
        if (isAdmin) {
            setLoadingAudit(true);
            axiosInstance
                .get(API_PATHS.WORKSPACE.AUDIT_LOGS, { params: { limit: 20 } })
                .then((res) => setAuditLogs(res.data?.logs || []))
                .catch(() => {})
                .finally(() => setLoadingAudit(false));
        }
    }, [user, isAdmin]);

    const handleSave = async () => {
        try {
            setSaving(true);
            await axiosInstance.patch(API_PATHS.WORKSPACE.PREFERENCES, {
                notificationPreferences: prefs,
                uiPreferences: uiPrefs,
            });
            toast.success("Preferences saved");
        } catch {
            toast.error("Failed to save preferences");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="mt-8 space-y-6">
            <div className="bg-zinc-950/70 border border-white/10 rounded-3xl p-6 space-y-5">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <Bell className="w-4 h-4 text-cyan-400" />
                        <h3 className="text-base font-bold text-white">Notification & Interface Preferences</h3>
                    </div>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        Save Preferences
                    </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {[
                        { key: "directMessages", label: "Direct message notifications" },
                        { key: "groupMessages", label: "Group message notifications" },
                        { key: "taskAssignments", label: "Task assignment notifications" },
                        { key: "meetingReminders", label: "Meeting reminders" },
                        { key: "announcements", label: "Team announcements" },
                        { key: "emailNotifications", label: "Email notifications (Nodemailer)" },
                        { key: "soundEnabled", label: "Notification sound" },
                    ].map((item) => (
                        <label
                            key={item.key}
                            className="flex items-center justify-between px-4 py-3 rounded-xl bg-zinc-900/70 border border-white/5 text-xs text-zinc-200 cursor-pointer"
                        >
                            <span>{item.label}</span>
                            <input
                                type="checkbox"
                                checked={!!prefs[item.key]}
                                onChange={(e) => setPrefs((p) => ({ ...p, [item.key]: e.target.checked }))}
                            />
                        </label>
                    ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                    <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">Layout Density</label>
                        <select
                            value={uiPrefs.density}
                            onChange={(e) => setUiPrefs((u) => ({ ...u, density: e.target.value }))}
                            className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white"
                        >
                            <option value="comfortable">Comfortable</option>
                            <option value="compact">Compact</option>
                        </select>
                    </div>
                    <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">Default Messaging View</label>
                        <select
                            value={uiPrefs.defaultMessagingView}
                            onChange={(e) => setUiPrefs((u) => ({ ...u, defaultMessagingView: e.target.value }))}
                            className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white"
                        >
                            <option value="all">All Conversations</option>
                            <option value="groups">Groups</option>
                            <option value="direct">Direct Messages</option>
                        </select>
                    </div>
                    <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">Timezone</label>
                        <input
                            type="text"
                            value={uiPrefs.timezone}
                            onChange={(e) => setUiPrefs((u) => ({ ...u, timezone: e.target.value }))}
                            className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white"
                        />
                    </div>
                </div>
            </div>

            {isAdmin && (
                <div className="bg-zinc-950/70 border border-white/10 rounded-3xl p-6 space-y-4">
                    <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-cyan-400" />
                        <h3 className="text-base font-bold text-white">Security Audit Logs (Append-Only)</h3>
                    </div>
                    {loadingAudit ? (
                        <p className="text-xs text-zinc-500">Loading audit logs...</p>
                    ) : auditLogs.length === 0 ? (
                        <p className="text-xs text-zinc-500">No audit events recorded yet.</p>
                    ) : (
                        <div className="space-y-2 max-h-72 overflow-y-auto">
                            {auditLogs.map((log) => (
                                <div key={log._id} className="px-4 py-2.5 rounded-xl bg-zinc-900/70 border border-white/5 flex items-center justify-between gap-3 text-xs">
                                    <div className="min-w-0">
                                        <span className="font-mono text-cyan-300 mr-2">{log.action}</span>
                                        <span className="text-zinc-300">by {log.actor?.name || "Admin"}</span>
                                    </div>
                                    <span className="text-[10px] text-zinc-500 flex-shrink-0">
                                        {moment(log.createdAt).format("MMM D, HH:mm")}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default PreferencesPanel;
