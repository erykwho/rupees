"use client";

import {
  EVOLUTION_SERIES_LABELS,
  type AggregatedContributionPoint,
  type AggregatedEvolutionPoint,
  type EvolutionChartMode,
  type EvolutionSeriesKey,
  getEvolutionSeriesColor,
} from "@/lib/domain/evolution";
import { formatBRL, formatPct } from "@/lib/domain/types";
import { maskBRL, maskSignedBRL } from "@/lib/privacy";
import { type ThemeId } from "@/lib/themes";
import { cn } from "@/lib/utils";

export function formatCompactBRL(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    return `${sign}R$ ${(abs / 1_000_000).toLocaleString("pt-BR", {
      maximumFractionDigits: 1,
    })}M`;
  }
  if (abs >= 1_000) {
    return `${sign}R$ ${(abs / 1_000).toLocaleString("pt-BR", {
      maximumFractionDigits: 0,
    })}k`;
  }
  return `${sign}R$ ${abs.toFixed(0)}`;
}

interface EvolutionTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: AggregatedEvolutionPoint }>;
  splitByClass?: boolean;
  activeClasses?: EvolutionSeriesKey[];
  chartMode?: EvolutionChartMode;
  isPrivate?: boolean;
  theme?: ThemeId;
}

export function EvolutionTooltip({
  active,
  payload,
  splitByClass = false,
  activeClasses = [],
  chartMode = "PATRIMONIO",
  isPrivate = false,
  theme = "light",
}: EvolutionTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const isPositive = pt.profitLossBRL >= 0;

  return (
    <div className="pointer-events-none hidden min-w-[180px] max-w-[240px] rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-2 text-[11px] shadow-md backdrop-blur-xs sm:block dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-slate-100 pb-1 dark:border-slate-800">
        <span className="font-semibold text-slate-800 dark:text-slate-100">
          {pt.tooltipLabel}
        </span>
        <span className="text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
          USD {formatBRL(pt.usdBrl)}
        </span>
      </div>
      <div className="space-y-1 tabular-nums">
        {splitByClass && activeClasses.length > 1 && (
          <div className="space-y-0.5 border-b border-slate-100 pb-1 dark:border-slate-800">
            {activeClasses.map((cls) => {
              const value =
                chartMode === "PATRIMONIO"
                  ? pt.classMarketValue[cls]
                  : chartMode === "GANHO"
                    ? pt.classProfitLoss[cls]
                    : pt.classProfitLossPct[cls];
              const isPos = value >= 0;
              return (
                <div
                  key={cls}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: getEvolutionSeriesColor(cls, theme) }}
                    />
                    <span className="truncate">{EVOLUTION_SERIES_LABELS[cls]}</span>
                  </span>
                  <span
                    className={cn(
                      "font-medium",
                      chartMode === "PATRIMONIO"
                        ? "text-slate-900 dark:text-slate-100"
                        : isPos
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                    )}
                  >
                    {chartMode === "RENTABILIDADE"
                      ? `${isPos ? "+" : ""}${formatPct(value, 1)}`
                      : chartMode === "GANHO"
                        ? maskSignedBRL(value, isPrivate)
                        : maskBRL(value, isPrivate)}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
            {splitByClass ? "Total" : "Patrimônio"}
          </span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {maskBRL(pt.marketValueBRL, isPrivate)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
            <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
            Aportado
          </span>
          <span className="font-medium text-slate-700 dark:text-slate-300">
            {maskBRL(pt.investedCostBRL, isPrivate)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-1 dark:border-slate-800">
          <span className="text-slate-600 dark:text-slate-400">Rendimento</span>
          <span
            className={cn(
              "font-semibold",
              isPositive
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            )}
          >
            {maskSignedBRL(pt.profitLossBRL, isPrivate)} ({isPositive ? "+" : ""}
            {formatPct(pt.profitLossPct, 1)})
          </span>
        </div>
      </div>
    </div>
  );
}

interface EvolutionMobileReadoutProps {
  point: AggregatedEvolutionPoint | null;
  isPointActive: boolean;
  splitByClass: boolean;
  activeClasses: EvolutionSeriesKey[];
  chartMode: EvolutionChartMode;
  isPrivate: boolean;
  theme: ThemeId;
}

export function EvolutionMobileReadout({
  point,
  isPointActive,
  splitByClass,
  activeClasses,
  chartMode,
  isPrivate,
  theme,
}: EvolutionMobileReadoutProps) {
  if (!point) return null;
  const isPositive = point.profitLossBRL >= 0;

  if (splitByClass && activeClasses.length > 1) {
    return (
      <div
        className={cn(
          "rounded-lg border px-2.5 py-1.5 text-[11px] tabular-nums transition-colors",
          isPointActive
            ? "border-brand-200 bg-brand-50/50 dark:border-brand-800/70 dark:bg-brand-950/25"
            : "border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/40"
        )}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            {point.tooltipLabel}
          </span>
          {activeClasses.map((cls) => {
            const value =
              chartMode === "PATRIMONIO"
                ? point.classMarketValue[cls]
                : chartMode === "GANHO"
                  ? point.classProfitLoss[cls]
                  : point.classProfitLossPct[cls];
            const isPos = value >= 0;
            return (
              <span
                key={cls}
                className="inline-flex items-center gap-1 text-[10px]"
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: getEvolutionSeriesColor(cls, theme) }}
                />
                <span
                  className={cn(
                    "font-semibold",
                    chartMode === "PATRIMONIO"
                      ? "text-slate-800 dark:text-slate-200"
                      : isPos
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {chartMode === "RENTABILIDADE"
                    ? `${isPos ? "+" : ""}${formatPct(value, 1)}`
                    : chartMode === "GANHO"
                      ? maskSignedBRL(value, isPrivate)
                      : maskBRL(value, isPrivate)}
                </span>
              </span>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] tabular-nums transition-colors",
        isPointActive
          ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-800/70 dark:bg-emerald-950/25"
          : "border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/40"
      )}
    >
      <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
        {point.tooltipLabel}
      </span>
      <div className="flex shrink-0 items-center gap-2">
        {chartMode === "PATRIMONIO" && (
          <>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {maskBRL(point.marketValueBRL, isPrivate)}
            </span>
            <span className="text-slate-400 dark:text-slate-500">
              / {maskBRL(point.investedCostBRL, isPrivate)}
            </span>
          </>
        )}
        {chartMode === "GANHO" && (
          <span
            className={cn(
              "font-semibold",
              isPositive
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            )}
          >
            {maskSignedBRL(point.profitLossBRL, isPrivate)}
          </span>
        )}
        {chartMode === "RENTABILIDADE" && (
          <span
            className={cn(
              "font-semibold",
              isPositive
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            )}
          >
            {isPositive ? "+" : ""}
            {formatPct(point.profitLossPct, 1)}
          </span>
        )}
      </div>
    </div>
  );
}

interface ContributionTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: AggregatedContributionPoint }>;
  activeClasses: EvolutionSeriesKey[];
  isPrivate?: boolean;
  theme?: ThemeId;
}

export function ContributionTooltip({
  active,
  payload,
  activeClasses,
  isPrivate = false,
  theme = "light",
}: ContributionTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const nonZeroClasses = activeClasses.filter(
    (cls) => Math.abs(row[cls]) > 0.005
  );

  return (
    <div className="pointer-events-none hidden min-w-[165px] max-w-[225px] rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-2 text-[11px] shadow-md backdrop-blur-xs sm:block dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-slate-100 pb-1 dark:border-slate-800">
        <span className="font-semibold text-slate-800 dark:text-slate-100">
          {row.tooltipLabel}
        </span>
        <span
          className={cn(
            "font-semibold tabular-nums",
            row.totalBRL >= 0
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400"
          )}
        >
          {maskSignedBRL(row.totalBRL, isPrivate)}
        </span>
      </div>
      <div className="space-y-0.5 tabular-nums">
        {nonZeroClasses.length === 0 ? (
          <p className="text-slate-400 dark:text-slate-500">Sem movimentação</p>
        ) : (
          nonZeroClasses.map((cls) => {
            const val = row[cls];
            return (
              <div
                key={cls}
                className="flex items-center justify-between gap-3"
              >
                <span className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: getEvolutionSeriesColor(cls, theme) }}
                  />
                  <span className="truncate">{EVOLUTION_SERIES_LABELS[cls]}</span>
                </span>
                <span
                  className={cn(
                    "font-medium",
                    val >= 0
                      ? "text-slate-900 dark:text-slate-100"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {maskSignedBRL(val, isPrivate)}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

interface ContributionMobileReadoutProps {
  row: AggregatedContributionPoint | null;
  isPointActive: boolean;
  isPrivate: boolean;
}

export function ContributionMobileReadout({
  row,
  isPointActive,
  isPrivate,
}: ContributionMobileReadoutProps) {
  if (!row) return null;

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] tabular-nums transition-colors",
        isPointActive
          ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-800/70 dark:bg-emerald-950/25"
          : "border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/40"
      )}
    >
      <span className="font-semibold text-slate-700 dark:text-slate-200">
        {row.tooltipLabel}
      </span>
      <span
        className={cn(
          "font-semibold",
          row.totalBRL >= 0
            ? "text-emerald-700 dark:text-emerald-400"
            : "text-rose-600 dark:text-rose-400"
        )}
      >
        {maskSignedBRL(row.totalBRL, isPrivate)}
      </span>
    </div>
  );
}

