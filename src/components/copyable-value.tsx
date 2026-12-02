"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useCopyFeedback } from "@/components/copy-feedback-provider";
import { usePrivacy } from "@/components/privacy-provider";
import {
  copyTextToClipboard,
  formatCopyableCurrency,
  triggerCopyHaptic,
} from "@/lib/clipboard";
import type { CurrencyCode } from "@/lib/domain/types";
import { maskCurrency } from "@/lib/privacy";
import { cn } from "@/lib/utils";

export interface CopyableValueProps {
  /** Raw numeric value formatted and copied to clipboard on tap. */
  value: number | null | undefined;
  /** Optional pre-formatted display string; defaults to maskCurrency(value, currency, isPrivate). */
  display?: string;
  /** Currency formatting rule for display and clipboard separator. Defaults to "BRL". */
  currency?: CurrencyCode;
  /** Optional custom clipboard text override (e.g., quantities or percentages). */
  copyText?: string;
  /** Optional accessible label describing what this number represents. */
  label?: string;
  /** Optional visual prefix rendered inside the element without being copied (e.g., "+"). */
  prefix?: string;
  /** Optional visual suffix rendered inside the element without being copied (e.g., "/mês"). */
  suffix?: string;
  /** Disables copying and renders a plain non-interactive <span>. */
  disabled?: boolean;
  /** Explicit privacy override; defaults to PrivacyProvider state. */
  isPrivate?: boolean;
  className?: string;
}

const FLASH_DURATION_MS = 700;

export function CopyableValue({
  value,
  display,
  currency = "BRL",
  copyText,
  label,
  prefix,
  suffix,
  disabled = false,
  isPrivate,
  className,
}: CopyableValueProps) {
  const { isPrivate: contextPrivate } = usePrivacy();
  const { notifyCopied, notifyCopyError } = useCopyFeedback();
  const [justCopied, setJustCopied] = useState(false);
  const flashTimerRef = useRef<number | null>(null);

  const effectivePrivate = isPrivate ?? contextPrivate;
  const hasFiniteValue =
    value !== null && value !== undefined && Number.isFinite(value);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const resolvedDisplay =
    display ??
    (hasFiniteValue ? maskCurrency(value, currency, effectivePrivate) : "—");

  // Block clipboard access when Privacy Mode is active or the value is non-numeric/disabled
  if (effectivePrivate || disabled || !hasFiniteValue) {
    return (
      <span className={className}>
        {prefix}
        {resolvedDisplay}
        {suffix}
      </span>
    );
  }

  const textToCopy = copyText ?? formatCopyableCurrency(value, currency);
  const ariaLabel = label
    ? `Copiar ${label}: ${resolvedDisplay}`
    : `Copiar ${resolvedDisplay}`;

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();

    // Invoke clipboard write directly inside the click handler for iOS Safari PWA compatibility
    void copyTextToClipboard(textToCopy).then((copied) => {
      if (copied) {
        triggerCopyHaptic();
        setJustCopied(true);
        if (flashTimerRef.current !== null) {
          window.clearTimeout(flashTimerRef.current);
        }
        flashTimerRef.current = window.setTimeout(() => {
          setJustCopied(false);
          flashTimerRef.current = null;
        }, FLASH_DURATION_MS);
        notifyCopied({ copiedText: textToCopy, label });
      } else {
        notifyCopyError();
      }
    });
  }

  return (
    <button
      type="button"
      data-no-dnd="true"
      data-copyable-value="true"
      onClick={handleClick}
      title="Toque para copiar"
      aria-label={ariaLabel}
      className={cn(
        "inline max-w-full cursor-pointer rounded-sm text-left align-baseline transition-colors hover:underline hover:decoration-dotted hover:underline-offset-4 active:bg-slate-200/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 dark:active:bg-slate-700/60",
        className,
        justCopied && "text-emerald-600 dark:text-emerald-400"
      )}
    >
      {prefix}
      {resolvedDisplay}
      {suffix}
    </button>
  );
}
