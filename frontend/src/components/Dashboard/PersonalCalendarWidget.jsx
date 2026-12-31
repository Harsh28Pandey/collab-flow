import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import moment from "moment";
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, ArrowUpRight } from "lucide-react";

const EVENT_TYPE_STYLE = {
    task: "bg-cyan-500/20 text-cyan-300",
    meeting: "bg-purple-500/20 text-purple-300",
    announcement: "bg-amber-500/20 text-amber-300",
    deadline: "bg-rose-500/20 text-rose-300",
    event: "bg-emerald-500/20 text-emerald-300",
};

const PersonalCalendarWidget = ({ events = [] }) => {
    const navigate = useNavigate();
    const [view, setView] = useState("month"); // month | week | day
    const [cursor, setCursor] = useState(() => moment());
    const [selectedDay, setSelectedDay] = useState(() => moment().format("YYYY-MM-DD"));

    const eventsByDay = useMemo(() => {
        const map = {};
        for (const ev of events) {
            if (!ev.date) continue;
            const key = moment(ev.date).format("YYYY-MM-DD");
            if (!map[key]) map[key] = [];
            map[key].push(ev);
        }
        return map;
    }, [events]);

    const days = useMemo(() => {
        if (view === "day") return [cursor.clone()];
        if (view === "week") {
            const start = cursor.clone().startOf("week");
            return Array.from({ length: 7 }, (_, i) => start.clone().add(i, "days"));
        }
        const monthStart = cursor.clone().startOf("month");
        const gridStart = monthStart.clone().startOf("week");
        return Array.from({ length: 35 }, (_, i) => gridStart.clone().add(i, "days"));
    }, [view, cursor]);

    const step = (dir) => {
        const unit = view === "month" ? "months" : view === "week" ? "weeks" : "days";
        setCursor((c) => c.clone().add(dir, unit));
    };

    const selectedEvents = eventsByDay[selectedDay] || [];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => step(-1)}
                        className="p-1.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-300 hover:text-white cursor-pointer"
                        aria-label="Previous"
                    >
                        <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs sm:text-sm font-bold text-white min-w-[120px] text-center">
                        {view === "day"
                            ? cursor.format("MMM D, YYYY")
                            : cursor.format("MMMM YYYY")}
                    </span>
                    <button
                        type="button"
                        onClick={() => step(1)}
                        className="p-1.5 rounded-xl bg-zinc-900 border border-white/10 text-zinc-300 hover:text-white cursor-pointer"
                        aria-label="Next"
                    >
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>

                <div className="flex bg-zinc-900 rounded-2xl p-1 gap-1">
                    {["month", "week", "day"].map((v) => (
                        <button
                            key={v}
                            type="button"
                            onClick={() => setView(v)}
                            className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold capitalize cursor-pointer transition-colors ${
                                view === v
                                    ? "bg-cyan-500/20 text-cyan-300"
                                    : "text-zinc-400 hover:text-white"
                            }`}
                        >
                            {v}
                        </button>
                    ))}
                </div>
            </div>

            {view !== "day" && (
                <div className="grid grid-cols-7 gap-1.5 text-center">
                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                        <div key={d} className="text-[10px] font-mono text-zinc-500 py-1">
                            {d}
                        </div>
                    ))}
                    {days.map((d) => {
                        const key = d.format("YYYY-MM-DD");
                        const isToday = d.isSame(moment(), "day");
                        const isSelected = key === selectedDay;
                        const isCurrentMonth = d.month() === cursor.month();
                        const dayEvents = eventsByDay[key] || [];
                        return (
                            <button
                                key={key}
                                type="button"
                                onClick={() => setSelectedDay(key)}
                                className={`h-11 rounded-2xl flex flex-col items-center justify-center gap-0.5 text-xs transition-all cursor-pointer ${
                                    isSelected
                                        ? "bg-cyan-500/20 border border-cyan-400/60 text-white font-bold"
                                        : isToday
                                            ? "bg-zinc-900 border border-cyan-500/30 text-cyan-300 font-semibold"
                                            : isCurrentMonth || view === "week"
                                                ? "bg-zinc-900/40 hover:bg-zinc-900 text-zinc-200"
                                                : "text-zinc-600 hover:bg-zinc-900/30"
                                }`}
                            >
                                <span>{d.date()}</span>
                                {dayEvents.length > 0 && (
                                    <span className="flex gap-0.5">
                                        {dayEvents.slice(0, 3).map((ev, idx) => (
                                            <span
                                                key={idx}
                                                className={`w-1.5 h-1.5 rounded-full ${
                                                    ev.type === "meeting"
                                                        ? "bg-purple-400"
                                                        : ev.type === "announcement"
                                                            ? "bg-amber-400"
                                                            : "bg-cyan-400"
                                                }`}
                                            />
                                        ))}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Selected Day Events */}
            <div className="pt-2 border-t border-white/5 space-y-2">
                <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <CalendarIcon className="w-3.5 h-3.5 text-cyan-400" />
                    {moment(selectedDay).format("ddd, MMM D")} ({selectedEvents.length})
                </p>
                {selectedEvents.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-2">No scheduled items for this day.</p>
                ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                        {selectedEvents.map((ev) => (
                            <button
                                key={ev.id}
                                type="button"
                                onClick={() => ev.link && navigate(ev.link)}
                                className="w-full text-left px-3 py-2 rounded-2xl bg-zinc-900/60 hover:bg-zinc-900 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                            >
                                <div className="min-w-0">
                                    <p className="text-xs font-medium text-white truncate">{ev.title}</p>
                                    <div className="flex items-center gap-2 mt-0.5">
                                        <span
                                            className={`px-1.5 py-0.5 rounded-md text-[9px] font-mono uppercase ${
                                                EVENT_TYPE_STYLE[ev.type] || EVENT_TYPE_STYLE.event
                                            }`}
                                        >
                                            {ev.type}
                                        </span>
                                        <span className="text-[10px] text-zinc-400">
                                            {ev.time || moment(ev.date).format("HH:mm")}
                                        </span>
                                    </div>
                                </div>
                                <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500 flex-shrink-0" />
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export default PersonalCalendarWidget;
