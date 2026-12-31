import React from "react";
import { ArrowRight, RefreshCw } from "lucide-react";

const DashboardWidget = ({
    title,
    subtitle,
    icon: Icon,
    actionLabel,
    onAction,
    headerRight,
    loading = false,
    error = "",
    onRetry,
    empty = false,
    emptyIcon: EmptyIcon,
    emptyMessage = "No data available yet.",
    className = "",
    children,
}) => {
    return (
        <section
            className={`bg-zinc-950/60 backdrop-blur-2xl border border-white/10 rounded-3xl p-5 sm:p-6 shadow-[0_10px_35px_rgba(0,0,0,0.45)] flex flex-col ${className}`}
        >
            <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-center gap-2.5 min-w-0">
                    {Icon && (
                        <div className="w-9 h-9 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 flex-shrink-0">
                            <Icon className="w-4 h-4" />
                        </div>
                    )}
                    <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-white tracking-tight truncate">
                            {title}
                        </h3>
                        {subtitle && (
                            <p className="text-[11px] text-zinc-400 truncate mt-0.5">{subtitle}</p>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                    {headerRight}
                    {actionLabel && onAction && (
                        <button
                            type="button"
                            onClick={onAction}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 transition-colors cursor-pointer"
                        >
                            <span>{actionLabel}</span>
                            <ArrowRight className="w-3 h-3" />
                        </button>
                    )}
                </div>
            </div>

            {loading ? (
                <div className="space-y-2.5 flex-1">
                    {[1, 2, 3].map((i) => (
                        <div key={i} className="h-12 rounded-2xl bg-zinc-900/70 animate-pulse" />
                    ))}
                </div>
            ) : error ? (
                <div className="flex-1 flex flex-col items-center justify-center py-8 text-center space-y-2.5">
                    <p className="text-xs text-red-300">{error}</p>
                    {onRetry && (
                        <button
                            type="button"
                            onClick={onRetry}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-zinc-900 border border-white/10 text-xs text-cyan-300 hover:bg-zinc-800 cursor-pointer"
                        >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Retry
                        </button>
                    )}
                </div>
            ) : empty ? (
                <div className="flex-1 flex flex-col items-center justify-center py-8 text-center space-y-2">
                    {EmptyIcon && <EmptyIcon className="w-8 h-8 text-zinc-600" />}
                    <p className="text-xs text-zinc-500">{emptyMessage}</p>
                </div>
            ) : (
                <div className="flex-1 min-w-0">{children}</div>
            )}
        </section>
    );
};

export default DashboardWidget;
