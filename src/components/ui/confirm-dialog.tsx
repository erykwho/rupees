"use client";

import type { ReactNode } from "react";
import { AlertTriangle, Info, Loader2, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

export type ConfirmDialogTone = "danger" | "warning" | "brand";

export interface ConfirmDialogSecondaryAction {
  label: string;
  onClick: () => void | Promise<void>;
  disabled?: boolean;
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: ReactNode;
  details?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmDialogTone;
  loading?: boolean;
  secondaryAction?: ConfirmDialogSecondaryAction;
}

const TONE_CONFIG: Record<
  ConfirmDialogTone,
  {
    iconBg: string;
    button: string;
    Icon: typeof Trash2;
  }
> = {
  danger: {
    iconBg: "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400",
    button:
      "bg-rose-600 text-white hover:bg-rose-700 focus-visible:ring-rose-500/40",
    Icon: Trash2,
  },
  warning: {
    iconBg:
      "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400",
    button:
      "bg-amber-600 text-white hover:bg-amber-700 focus-visible:ring-amber-500/40",
    Icon: AlertTriangle,
  },
  brand: {
    iconBg:
      "bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400",
    button:
      "bg-brand-600 text-white hover:bg-brand-700 focus-visible:ring-brand-500/40",
    Icon: Info,
  },
};

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  details,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  tone = "danger",
  loading = false,
  secondaryAction,
}: ConfirmDialogProps) {
  const { iconBg, button, Icon } = TONE_CONFIG[tone];

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      mobileVariant="center"
      preventClose={loading}
      title={title}
      icon={
        <div
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-xl",
            iconBg
          )}
        >
          <Icon className="h-4 w-4" />
        </div>
      }
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {cancelLabel}
          </button>
          {secondaryAction && (
            <button
              type="button"
              onClick={() => void secondaryAction.onClick()}
              disabled={loading || secondaryAction.disabled}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-slate-100 px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100 dark:hover:bg-slate-600"
            >
              {secondaryAction.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={loading}
            className={cn(
              "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:opacity-50",
              button
            )}
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        <div>{description}</div>
        {details && (
          <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
            {details}
          </div>
        )}
      </div>
    </Modal>
  );
}
