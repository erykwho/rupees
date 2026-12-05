/**
 * Canonical visual styles for the three Rupees financial pillars plus the
 * decoupled Private Pension sub-module.
 *
 * Keeps pillar color semantics consistent across Events Timeline, Offline
 * Outbox Drawer, Navigation, and Home widgets:
 * - TODAY (Monthly Budget / /mes): amber
 * - TOMORROW (Savings / /caixinhas): teal
 * - LONG_TERM (Portfolio / /carteira, /lancamentos, /aporte, ...): emerald
 * - PENSION (Private Pension / /previdencia): pension (cyan/theme-aligned)
 */

export type PillarStyleKey = "TODAY" | "TOMORROW" | "LONG_TERM" | "PENSION";

export interface PillarStyleTokens {
  label: string;
  iconBox: string;
  badge: string;
  text: string;
  dot: string;
  bar: string;
}

export const PILLAR_STYLES: Record<PillarStyleKey, PillarStyleTokens> = {
  TODAY: {
    label: "Mês",
    iconBox:
      "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
    badge:
      "border-amber-200/80 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300",
    text: "text-amber-700 dark:text-amber-300",
    dot: "bg-amber-500",
    bar: "bg-amber-500",
  },
  TOMORROW: {
    label: "Caixinhas",
    iconBox: "bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300",
    badge:
      "border-teal-200/80 bg-teal-50 text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/50 dark:text-teal-300",
    text: "text-teal-700 dark:text-teal-300",
    dot: "bg-teal-500",
    bar: "bg-teal-500",
  },
  LONG_TERM: {
    label: "Longo Prazo",
    iconBox:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    badge:
      "border-emerald-200/80 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300",
    text: "text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
    bar: "bg-emerald-500",
  },
  PENSION: {
    label: "Previdência",
    iconBox: "bg-pension-50 text-pension-700 dark:bg-pension-950/60 dark:text-pension-300",
    badge:
      "border-pension-200/80 bg-pension-50 text-pension-800 dark:border-pension-900/60 dark:bg-pension-950/50 dark:text-pension-300",
    text: "text-pension-700 dark:text-pension-300",
    dot: "bg-pension-500",
    bar: "bg-pension-500",
  },
};

export function getPillarStyle(key: PillarStyleKey): PillarStyleTokens {
  return PILLAR_STYLES[key];
}
