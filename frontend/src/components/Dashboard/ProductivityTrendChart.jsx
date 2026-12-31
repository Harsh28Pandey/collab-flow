import React from "react";
import {
    ResponsiveContainer,
    AreaChart,
    Area,
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
} from "recharts";

const DarkTooltip = ({ active, payload, label }) => {
    if (!active || !payload || !payload.length) return null;
    return (
        <div className="bg-zinc-950/95 border border-white/15 rounded-2xl px-3.5 py-2.5 shadow-xl text-xs">
            <p className="font-semibold text-white mb-1">{label}</p>
            {payload.map((entry, idx) => (
                <p key={idx} className="flex items-center gap-2 text-zinc-300">
                    <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: entry.color }}
                    />
                    <span className="capitalize">{entry.name}:</span>
                    <span className="font-bold text-white">{entry.value}</span>
                </p>
            ))}
        </div>
    );
};

export const ProductivityTrendChart = ({ data = [], height = 240 }) => {
    if (!data.length) {
        return (
            <div className="h-56 flex items-center justify-center text-xs text-zinc-500">
                No trend data available for this period.
            </div>
        );
    }

    return (
        <ResponsiveContainer width="100%" height={height}>
            <AreaChart data={data} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                <defs>
                    <linearGradient id="cfCompletedGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="cfCreatedGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                    </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: "#9ca3af", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: "#9ca3af", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip content={<DarkTooltip />} />
                <Area
                    type="monotone"
                    dataKey="created"
                    name="Created"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#cfCreatedGrad)"
                />
                <Area
                    type="monotone"
                    dataKey="completed"
                    name="Completed"
                    stroke="#10b981"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#cfCompletedGrad)"
                />
            </AreaChart>
        </ResponsiveContainer>
    );
};

export const MemberBreakdownBarChart = ({ data = [], height = 240, onBarClick }) => {
    if (!data.length) {
        return (
            <div className="h-56 flex items-center justify-center text-xs text-zinc-500">
                No member task data available yet.
            </div>
        );
    }

    return (
        <ResponsiveContainer width="100%" height={height}>
            <BarChart data={data} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: "#9ca3af", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: "#9ca3af", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip content={<DarkTooltip />} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
                <Bar
                    dataKey="completed"
                    name="Completed"
                    fill="#10b981"
                    radius={[6, 6, 0, 0]}
                    onClick={onBarClick}
                    className="cursor-pointer"
                />
                <Bar
                    dataKey="pending"
                    name="Pending"
                    fill="#8b5cf6"
                    radius={[6, 6, 0, 0]}
                    onClick={onBarClick}
                    className="cursor-pointer"
                />
            </BarChart>
        </ResponsiveContainer>
    );
};

export default ProductivityTrendChart;
