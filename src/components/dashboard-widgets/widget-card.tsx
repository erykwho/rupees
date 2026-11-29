"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  DASHBOARD_PILLAR_LABELS,
  type DashboardPillarKey,
} from "@/lib/domain/dashboard-config";
import { cn } from "@/lib/utils";

const PILLAR_ICON_STYLES: Record<DashboardPillarKey, string> = {
  TODAY:
    "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400",
  TOMORROW:
    "bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400",
  LONG_TERM:
    "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400",
};

const PILLAR_TEXT_STYLES: Record<DashboardPillarKey, string> = {
  TODAY: "text-amber-700 dark:text-amber-400",
  TOMORROW: "text-teal-700 dark:text-teal-400",
  LONG_TERM: "text-emerald-700 dark:text-emerald-400",
};

const PILLAR_PILL_STYLES: Record<DashboardPillarKey, string> = {
  TODAY:
    "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  TOMORROW:
    "bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300",
  LONG_TERM:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
};

export function PillarBadge({
  pillar,
  className,
}: {
  pillar: DashboardPillarKey;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase",
        PILLAR_PILL_STYLES[pillar],
        className
      )}
    >
      {DASHBOARD_PILLAR_LABELS[pillar]}
    </span>
  );
}

interface WidgetCardProps {
  pillar: DashboardPillarKey;
  title: string;
  icon: ReactNode;
  href: string;
  linkLabel: string;
  spanFull?: boolean;
  children: ReactNode;
}

export function WidgetCard({
  pillar,
  title,
  icon,
  href,
  linkLabel,
  spanFull = false,
  children,
}: WidgetCardProps) {
  return (
    <section
      className={cn(
        "flex h-full flex-col rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900",
        spanFull && "lg:col-span-2"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
              PILLAR_ICON_STYLES[pillar]
            )}
          >
            {icon}
          </span>
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn(
                "shrink-0 text-[10px] font-bold tracking-wider uppercase",
                PILLAR_TEXT_STYLES[pillar]
              )}
            >
              {DASHBOARD_PILLAR_LABELS[pillar]}
            </span>
            <span className="shrink-0 text-[11px] text-slate-400">·</span>
            <h2 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
              {title}
            </h2>
          </div>
        </div>

        <Link
          href={href}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800 dark:text-brand-400 dark:hover:text-brand-300"
        >
          <span>{linkLabel}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="mt-3.5 flex flex-1 flex-col justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
        {children}
      </div>
    </section>
  );
}
