"use client";

import { useState, type ReactNode } from "react";
import { Eye } from "lucide-react";
import { cn } from "@/lib/utils";

interface PrivacyMaskedFieldProps {
  isPrivate: boolean;
  label: string;
  maskedText?: string;
  className?: string;
  children: ReactNode;
}

function PrivateFieldGate({
  label,
  maskedText = "•••••",
  className,
  children,
}: Omit<PrivacyMaskedFieldProps, "isPrivate">) {
  const [revealed, setRevealed] = useState(false);

  if (revealed) {
    return <>{children}</>;
  }

  return (
    <button
      type="button"
      onClick={() => setRevealed(true)}
      aria-label={`${label} — Oculto no Modo Privacidade — clique para editar`}
      title="Oculto no Modo Privacidade — clique para editar"
      className={cn(
        "flex w-full items-center justify-between gap-1.5 text-left font-mono transition-colors hover:border-brand-400 focus:border-brand-500 focus:outline-none",
        className
      )}
    >
      <span className="truncate tracking-wider text-slate-500 dark:text-slate-400">
        {maskedText}
      </span>
      <Eye className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
    </button>
  );
}

/**
 * Shields pre-filled personal numeric inputs when Privacy Mode is active so the
 * real value is never rendered into the DOM until the user explicitly clicks to
 * reveal/edit. Unmounts the inner gate when `isPrivate` flips to `false`,
 * automatically re-masking on the next `false -> true` toggle without using
 * `setState` inside `useEffect`.
 */
export function PrivacyMaskedField({
  isPrivate,
  label,
  maskedText,
  className,
  children,
}: PrivacyMaskedFieldProps) {
  if (!isPrivate) {
    return <>{children}</>;
  }

  return (
    <PrivateFieldGate
      label={label}
      maskedText={maskedText}
      className={className}
    >
      {children}
    </PrivateFieldGate>
  );
}
