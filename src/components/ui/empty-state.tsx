import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "px-3 py-5" : "rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-5 py-8 dark:border-slate-800 dark:bg-slate-900/40",
        className
      )}
    >
      <div
        className={cn(
          "flex items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500",
          compact ? "h-10 w-10" : "h-12 w-12"
        )}
      >
        {icon}
      </div>
      <p
        className={cn(
          "font-semibold text-slate-800 dark:text-slate-200",
          compact ? "mt-2.5 text-xs" : "mt-3 text-sm"
        )}
      >
        {title}
      </p>
      {description && (
        <p
          className={cn(
            "max-w-sm leading-relaxed text-slate-500 dark:text-slate-400",
            compact ? "mt-1 text-[11px]" : "mt-1 text-xs"
          )}
        >
          {description}
        </p>
      )}
      {action && <div className={compact ? "mt-3" : "mt-4"}>{action}</div>}
    </div>
  );
}
