"use client";

import type { ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type InlineAlertTone = "error" | "success" | "warning" | "info";

export interface InlineAlertProps {
  tone: InlineAlertTone;
  title?: string;
  children: ReactNode;
  onDismiss?: () => void;
  action?: ReactNode;
  className?: string;
}

const TONE_STYLES: Record<
  InlineAlertTone,
  {
    container: string;
    icon: string;
    Icon: typeof AlertCircle;
    role: "alert" | "status";
  }
> = {
  error: {
    container:
      "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200",
    icon: "text-rose-600 dark:text-rose-400",
    Icon: AlertCircle,
    role: "alert",
  },
  success: {
    container:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200",
    icon: "text-emerald-600 dark:text-emerald-400",
    Icon: CheckCircle2,
    role: "status",
  },
  warning: {
    container:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200",
    icon: "text-amber-600 dark:text-amber-400",
    Icon: AlertTriangle,
    role: "status",
  },
  info: {
    container:
      "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/50 dark:text-sky-200",
    icon: "text-sky-600 dark:text-sky-400",
    Icon: Info,
    role: "status",
  },
};

export function InlineAlert({
  tone,
  title,
  children,
  onDismiss,
  action,
  className,
}: InlineAlertProps) {
  const { container, icon, Icon, role } = TONE_STYLES[tone];

  return (
    <div
      role={role}
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs",
        container,
        className
      )}
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", icon)} />
      <div className="min-w-0 flex-1 space-y-0.5 leading-relaxed">
        {title && <p className="font-semibold">{title}</p>}
        <div>{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fechar aviso"
          className="shrink-0 rounded-md p-0.5 opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
