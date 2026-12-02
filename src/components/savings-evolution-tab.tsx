"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Calendar,
  Check,
  ChevronDown,
  Coins,
  PiggyBank,
  Shield,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SavingsGoalInput, SavingsSummary } from "@/lib/domain/savings";
import {
  type AggregatedSavingsEvolutionPoint,
  type SavingsEvolutionChartMode,
  type SavingsEvolutionGranularity,
  type SavingsEvolutionRange,
  aggregateSavingsEvolution,
  getDefaultSavingsEvolutionGranularity,
  getSavingsGoalColor,
  getSavingsTotalColor,
} from "@/lib/domain/savings-evolution";
import { formatPct } from "@/lib/domain/types";
import { CompactKpiStrip } from "@/components/compact-kpi-strip";
import { CopyableValue } from "@/components/copyable-value";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import {
  ZoomableChartContainer,
  useChartZoom,
} from "@/components/zoomable-chart";
import { MASKED_COMPACT, maskBRL, maskSignedBRL } from "@/lib/privacy";
import { getThemeDefinition } from "@/lib/themes";
import { cn } from "@/lib/utils";

export interface SavingsEvolutionTabProps {
  summary: SavingsSummary;
  selectedGoalIds: string[];
  onSelectedGoalIdsChange: (next: string[]) => void;
  onOpenMovementModal: () => void;
}

const RANGE_OPTIONS: ReadonlyArray<{
  value: SavingsEvolutionRange;
  label: string;
}> = [
  { value: "1M", label: "1M" },
  { value: "3M", label: "3M" },
  { value: "6M", label: "6M" },
  { value: "YTD", label: "YTD" },
  { value: "1A", label: "1A" },
  { value: "2A", label: "2A" },
  { value: "5A", label: "5A" },
  { value: "ALL", label: "Tudo" },
];

const CHART_MODES: ReadonlyArray<{
  value: SavingsEvolutionChartMode;
  label: string;
}> = [
  { value: "TOTAL", label: "Total" },
  { value: "STACKED", label: "Empilhado" },
  { value: "BY_GOAL", label: "Por caixinha" },
];

const getPointRangeLabel = (pt: AggregatedSavingsEvolutionPoint) =>
  pt.tooltipLabel;

function formatCompactBRL(value: number): string {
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

interface SavingsTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: AggregatedSavingsEvolutionPoint }>;
  activeGoals: SavingsGoalInput[];
  colorByGoalId: Map<string, string>;
  chartMode: SavingsEvolutionChartMode;
  hasYieldHistory: boolean;
  isPrivate: boolean;
  totalAccentColor: string;
}

function SavingsEvolutionTooltip({
  active,
  payload,
  activeGoals,
  colorByGoalId,
  chartMode,
  hasYieldHistory,
  isPrivate,
  totalAccentColor,
}: SavingsTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const showGoalBreakdown = activeGoals.length > 1;
  const sortedGoals = showGoalBreakdown
    ? activeGoals
        .map((goal) => ({
          goal,
          value: pt.byGoal[goal.id] ?? 0,
          color: colorByGoalId.get(goal.id) ?? totalAccentColor,
        }))
        .filter((item) => Math.abs(item.value) >= 0.005)
        .sort((a, b) => b.value - a.value)
    : [];

  const maxVisibleGoals = 8;
  const visibleGoals = sortedGoals.slice(0, maxVisibleGoals);
  const hiddenGoals = sortedGoals.slice(maxVisibleGoals);
  const hiddenSum = hiddenGoals.reduce((sum, item) => sum + item.value, 0);
  const positiveTotal = sortedGoals.reduce(
    (sum, item) => sum + (item.value > 0 ? item.value : 0),
    0
  );

  return (
    <div className="pointer-events-none hidden min-w-[190px] max-w-[260px] rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-2 text-[11px] shadow-md backdrop-blur-xs sm:block dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-slate-100 pb-1 dark:border-slate-800">
        <span className="font-semibold text-slate-800 dark:text-slate-100">
          {pt.tooltipLabel}
        </span>
      </div>

      <div className="space-y-1 tabular-nums">
        {showGoalBreakdown && visibleGoals.length > 0 && (
          <div className="space-y-0.5 border-b border-slate-100 pb-1 dark:border-slate-800">
            {visibleGoals.map(({ goal, value, color }) => {
              const sharePct =
                chartMode === "STACKED" && positiveTotal > 0.005 && value > 0
                  ? (value / positiveTotal) * 100
                  : null;
              return (
                <div
                  key={goal.id}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="flex min-w-0 items-center gap-1.5 text-slate-600 dark:text-slate-400">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    <span className="truncate">{goal.name}</span>
                  </span>
                  <span className="shrink-0 font-mono font-medium text-slate-900 dark:text-slate-100">
                    {maskBRL(value, isPrivate)}
                    {sharePct !== null && !isPrivate && (
                      <span className="ml-1 text-[10px] font-normal text-slate-400 dark:text-slate-500">
                        ({formatPct(sharePct, 0)})
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
            {hiddenGoals.length > 0 && (
              <div className="flex items-center justify-between gap-3 text-slate-500 dark:text-slate-400">
                <span>+{hiddenGoals.length} outras</span>
                <span className="font-mono font-medium">
                  {maskBRL(hiddenSum, isPrivate)}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{
                backgroundColor:
                  activeGoals.length === 1
                    ? (colorByGoalId.get(activeGoals[0].id) ?? totalAccentColor)
                    : totalAccentColor,
              }}
            />
            {showGoalBreakdown ? "Total" : "Saldo"}
          </span>
          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
            {maskBRL(pt.totalBalanceBRL, isPrivate)}
          </span>
        </div>

        {hasYieldHistory && (
          <>
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                Aportado
              </span>
              <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                {maskBRL(pt.totalNetDepositsBRL, isPrivate)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-1 dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">
                Rendimentos
              </span>
              <span
                className={cn(
                  "font-mono font-semibold",
                  pt.totalYieldBRL >= 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                )}
              >
                {maskSignedBRL(pt.totalYieldBRL, isPrivate)}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

interface SavingsMobileReadoutProps {
  point: AggregatedSavingsEvolutionPoint | null;
  isPointActive: boolean;
  activeGoals: SavingsGoalInput[];
  colorByGoalId: Map<string, string>;
  chartMode: SavingsEvolutionChartMode;
  hasYieldHistory: boolean;
  isPrivate: boolean;
  totalAccentColor: string;
}

function SavingsEvolutionMobileReadout({
  point,
  isPointActive,
  activeGoals,
  colorByGoalId,
  chartMode,
  hasYieldHistory,
  isPrivate,
  totalAccentColor,
}: SavingsMobileReadoutProps) {
  if (!point) return null;

  const showPerGoal = chartMode !== "TOTAL" && activeGoals.length > 1;

  if (showPerGoal) {
    const items = activeGoals
      .map((goal) => ({
        goal,
        value: point.byGoal[goal.id] ?? 0,
        color: colorByGoalId.get(goal.id) ?? totalAccentColor,
      }))
      .filter((item) => Math.abs(item.value) >= 0.005)
      .sort((a, b) => b.value - a.value);

    return (
      <div
        className={cn(
          "rounded-lg border px-2.5 py-1.5 text-[11px] tabular-nums transition-colors",
          isPointActive
            ? "border-brand-200 bg-brand-50/50 dark:border-brand-800/70 dark:bg-brand-950/25"
            : "border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/40"
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            {point.tooltipLabel}
          </span>
          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
            {maskBRL(point.totalBalanceBRL, isPrivate)}
          </span>
        </div>
        {items.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            {items.slice(0, 5).map(({ goal, value, color }) => (
              <span
                key={goal.id}
                className="inline-flex max-w-full items-center gap-1 text-[10px]"
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span className="max-w-[78px] truncate text-slate-500 dark:text-slate-400">
                  {goal.name}
                </span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {maskBRL(value, isPrivate)}
                </span>
              </span>
            ))}
            {items.length > 5 && (
              <span className="text-[10px] text-slate-400 dark:text-slate-500">
                +{items.length - 5}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] tabular-nums transition-colors",
        isPointActive
          ? "border-teal-200 bg-teal-50/60 dark:border-teal-800/70 dark:bg-teal-950/25"
          : "border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/40"
      )}
    >
      <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
        {point.tooltipLabel}
      </span>
      <div className="flex shrink-0 items-center gap-2 font-mono">
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {maskBRL(point.totalBalanceBRL, isPrivate)}
        </span>
        {hasYieldHistory && (
          <span className="text-slate-400 dark:text-slate-500">
            / {maskBRL(point.totalNetDepositsBRL, isPrivate)}
          </span>
        )}
      </div>
    </div>
  );
}

export function SavingsEvolutionTab({
  summary,
  selectedGoalIds,
  onSelectedGoalIdsChange,
  onOpenMovementModal,
}: SavingsEvolutionTabProps) {
  const { isPrivate } = usePrivacy();
  const { theme } = useTheme();
  const themeCfg = getThemeDefinition(theme);

  const [range, setRange] = useState<SavingsEvolutionRange>("ALL");
  const [granularity, setGranularity] = useState<SavingsEvolutionGranularity>(
    () => getDefaultSavingsEvolutionGranularity(summary.movements)
  );
  const [chartMode, setChartMode] =
    useState<SavingsEvolutionChartMode>("TOTAL");
  const [includeClosedGoals, setIncludeClosedGoals] = useState(false);
  const [goalsSheetOpen, setGoalsSheetOpen] = useState(false);

  const hasClosedWithMovements = useMemo(
    () => summary.closedGoals.some((g) => g.movementCount > 0),
    [summary.closedGoals]
  );

  // If a closed goal was explicitly pre-selected, include closed goals automatically
  const effectiveIncludeClosed = useMemo(() => {
    if (includeClosedGoals) return true;
    const closedIds = new Set(summary.closedGoals.map((g) => g.id));
    return selectedGoalIds.some((id) => closedIds.has(id));
  }, [includeClosedGoals, summary.closedGoals, selectedGoalIds]);

  const evolution = useMemo(
    () =>
      aggregateSavingsEvolution({
        goals: summary.goals,
        movements: summary.movements,
        selectedGoalIds,
        includeClosedGoals: effectiveIncludeClosed,
        range,
        granularity,
      }),
    [
      summary.goals,
      summary.movements,
      selectedGoalIds,
      effectiveIncludeClosed,
      range,
      granularity,
    ]
  );

  // Stable color map derived from the full ordered goal list so filtering never changes a bucket's color
  const colorByGoalId = useMemo(() => {
    const map = new Map<string, string>();
    let regularIdx = 0;
    for (const goal of summary.goals) {
      if (goal.isEmergencyReserve) {
        map.set(goal.id, getSavingsGoalColor(goal, 0, theme));
      } else {
        map.set(goal.id, getSavingsGoalColor(goal, regularIdx, theme));
        regularIdx += 1;
      }
    }
    return map;
  }, [summary.goals, theme]);

  const totalAccentColor = getSavingsTotalColor(theme);
  const gridStroke = themeCfg.chartPalette.grid;
  const axisTickFill = themeCfg.chartPalette.axisTick;
  const refLineStroke = themeCfg.chartPalette.refLine;
  const costLineColor = themeCfg.chartPalette.cost;

  const { eligibleGoals, activeGoals, series, kpis, goalBreakdowns } =
    evolution;

  const canSplitByGoal = activeGoals.length > 1;
  const effectiveChartMode: SavingsEvolutionChartMode = canSplitByGoal
    ? chartMode
    : "TOTAL";

  const isAllSelected = selectedGoalIds.length === 0;
  const singleSelectedGoal =
    activeGoals.length === 1 ? activeGoals[0] : null;

  const mobileSelectionLabel = useMemo(() => {
    if (isAllSelected) return "Todas caixinhas";
    if (selectedGoalIds.length === 1) {
      const found = eligibleGoals.find((g) => g.id === selectedGoalIds[0]);
      return found?.name ?? "1 caixinha";
    }
    return `${selectedGoalIds.length} caixinhas`;
  }, [isAllSelected, selectedGoalIds, eligibleGoals]);

  useEffect(() => {
    if (!goalsSheetOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setGoalsSheetOpen(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [goalsSheetOpen]);

  function toggleGoalSelection(goalId: string) {
    const exists = selectedGoalIds.includes(goalId);
    const next = exists
      ? selectedGoalIds.filter((id) => id !== goalId)
      : [...selectedGoalIds, goalId];
    if (next.length >= eligibleGoals.length) {
      onSelectedGoalIdsChange([]);
      return;
    }
    onSelectedGoalIdsChange(next);
  }

  function handleIsolateOrResetGoal(goalId: string) {
    if (selectedGoalIds.length === 1 && selectedGoalIds[0] === goalId) {
      onSelectedGoalIdsChange([]);
      return;
    }
    onSelectedGoalIdsChange([goalId]);
  }

  function handleToggleClosedGoals() {
    const next = !effectiveIncludeClosed;
    setIncludeClosedGoals(next);
    if (!next) {
      const closedIds = new Set(summary.closedGoals.map((g) => g.id));
      const remaining = selectedGoalIds.filter((id) => !closedIds.has(id));
      if (remaining.length !== selectedGoalIds.length) {
        onSelectedGoalIdsChange(remaining);
      }
    }
  }

  const zoomResetKey = `${range}|${granularity}|${effectiveChartMode}|${effectiveIncludeClosed}|${selectedGoalIds.join(",")}`;

  const chartZoom = useChartZoom(series, {
    resetKey: zoomResetKey,
    minVisiblePoints: 4,
    getRangeLabel: getPointRangeLabel,
  });

  // Only show the single-goal Target ReferenceLine when it won't severely squash the curve
  const singleGoalTargetToPlot = useMemo(() => {
    if (
      effectiveChartMode !== "TOTAL" ||
      !singleSelectedGoal ||
      singleSelectedGoal.targetAmount === null ||
      singleSelectedGoal.targetAmount <= 0 ||
      chartZoom.visibleData.length === 0
    ) {
      return null;
    }
    const maxVisible = chartZoom.visibleData.reduce(
      (max, pt) => Math.max(max, pt.totalBalanceBRL),
      0
    );
    if (maxVisible <= 0) return null;
    const target = singleSelectedGoal.targetAmount;
    if (target > maxVisible * 2.5) return null;
    return target;
  }, [effectiveChartMode, singleSelectedGoal, chartZoom.visibleData]);

  const singleGoalColor = singleSelectedGoal
    ? (colorByGoalId.get(singleSelectedGoal.id) ?? totalAccentColor)
    : totalAccentColor;

  const isDeltaPositive = kpis.periodDeltaBRL >= 0;

  if (summary.movements.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center dark:border-slate-700 dark:bg-slate-900">
        <TrendingUp className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
        <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
          Nenhuma movimentação registrada ainda
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Registre aportes, resgates ou rendimentos nas suas caixinhas para
          acompanhar a evolução do total e de cada objetivo.
        </p>
        {summary.goals.length > 0 && (
          <button
            type="button"
            onClick={onOpenMovementModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Registrar primeira movimentação
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Mobile Compact Single-Row Filter Bar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-2 shadow-2xs md:hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1.5">
          {/* Caixinhas Multi-Select Trigger */}
          <button
            type="button"
            onClick={() => setGoalsSheetOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={goalsSheetOpen}
            className={cn(
              "flex h-8 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
              !isAllSelected || effectiveIncludeClosed
                ? "border-brand-300 bg-brand-50/70 text-brand-800 dark:border-brand-700/80 dark:bg-brand-950/40 dark:text-brand-200"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200"
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {isAllSelected ? (
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
              ) : selectedGoalIds.length === 1 ? (
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor:
                      colorByGoalId.get(selectedGoalIds[0]) ?? totalAccentColor,
                  }}
                />
              ) : (
                <span className="flex shrink-0 -space-x-1">
                  {selectedGoalIds.slice(0, 3).map((id) => (
                    <span
                      key={id}
                      className="h-2 w-2 rounded-full ring-1 ring-white dark:ring-slate-900"
                      style={{
                        backgroundColor:
                          colorByGoalId.get(id) ?? totalAccentColor,
                      }}
                    />
                  ))}
                </span>
              )}
              <span className="truncate">{mobileSelectionLabel}</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
          </button>

          {/* Native Period Select */}
          <div className="relative shrink-0">
            <Calendar
              aria-hidden="true"
              className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-brand-600 dark:text-brand-400"
            />
            <select
              aria-label="Período"
              value={range}
              onChange={(e) =>
                setRange(e.target.value as SavingsEvolutionRange)
              }
              className="h-8 appearance-none rounded-lg border border-slate-200 bg-white pl-7 pr-6 text-xs font-semibold text-slate-700 transition-colors focus:border-brand-500 focus:outline-none dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200"
            >
              {RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500"
            />
          </div>

          {/* Compact Granularity Toggle */}
          <div className="inline-flex h-8 shrink-0 items-center rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setGranularity("DAILY")}
              aria-label="Visão diária"
              aria-pressed={granularity === "DAILY"}
              className={cn(
                "h-7 rounded-md px-2 transition-colors",
                granularity === "DAILY"
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              Dia
            </button>
            <button
              type="button"
              onClick={() => setGranularity("MONTHLY")}
              aria-label="Visão mensal"
              aria-pressed={granularity === "MONTHLY"}
              className={cn(
                "h-7 rounded-md px-2 transition-colors",
                granularity === "MONTHLY"
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              Mês
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Filter Bar */}
      <div className="hidden space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs md:block dark:border-slate-800 dark:bg-slate-900">
        {/* Row 1: Caixinhas Multi-Select Chips + Closed Goals Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSelectedGoalIdsChange([])}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                isAllSelected
                  ? "bg-slate-900 text-white shadow-2xs dark:bg-slate-100 dark:text-slate-900"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              )}
            >
              Todas as caixinhas
            </button>

            {eligibleGoals.map((goal) => {
              const active = selectedGoalIds.includes(goal.id);
              const color = colorByGoalId.get(goal.id) ?? totalAccentColor;
              return (
                <button
                  key={goal.id}
                  type="button"
                  onClick={() => toggleGoalSelection(goal.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-slate-900 bg-slate-900 text-white shadow-2xs dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  )}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  <span className="max-w-[160px] truncate">{goal.name}</span>
                </button>
              );
            })}
          </div>

          {hasClosedWithMovements && (
            <button
              type="button"
              onClick={handleToggleClosedGoals}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                effectiveIncludeClosed
                  ? "border-slate-700 bg-slate-100 text-slate-900 dark:border-slate-500 dark:bg-slate-800 dark:text-slate-100"
                  : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              )}
            >
              <Archive className="h-3.5 w-3.5" />
              {effectiveIncludeClosed
                ? "Encerradas incluídas"
                : "Incluir encerradas"}
            </button>
          )}
        </div>

        {/* Row 2: Period Range + Daily/Monthly Granularity */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Calendar className="h-3.5 w-3.5" />
              Período:
            </span>
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRange(opt.value)}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors",
                  range === opt.value
                    ? "bg-brand-600 text-white shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs font-semibold dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setGranularity("DAILY")}
              className={cn(
                "rounded-lg px-3 py-1 transition-colors",
                granularity === "DAILY"
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              Diária
            </button>
            <button
              type="button"
              onClick={() => setGranularity("MONTHLY")}
              className={cn(
                "rounded-lg px-3 py-1 transition-colors",
                granularity === "MONTHLY"
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              Mensal
            </button>
          </div>
        </div>
      </div>

      {/* Period Summary KPIs */}
      <CompactKpiStrip
        columns={4}
        items={[
          {
            id: "evo-balance",
            label: isAllSelected ? "Saldo no recorte" : "Saldo selecionado",
            value: maskBRL(kpis.currentBalanceBRL, isPrivate),
            copyValue: kpis.currentBalanceBRL,
            icon: (
              <PiggyBank className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            ),
            subtext: !isAllSelected
              ? mobileSelectionLabel
              : `${activeGoals.length} ${activeGoals.length === 1 ? "caixinha" : "caixinhas"}`,
          },
          {
            id: "evo-delta",
            label: kpis.isSubPeriod
              ? "Variação no período"
              : "Saldo acumulado",
            value: maskSignedBRL(kpis.periodDeltaBRL, isPrivate),
            copyValue: kpis.periodDeltaBRL,
            icon: isDeltaPositive ? (
              <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <ArrowDownRight className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
            ),
            valueClassName: isDeltaPositive
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400",
            subtext:
              kpis.periodDeltaPct !== null
                ? `${kpis.periodDeltaPct >= 0 ? "+" : ""}${formatPct(kpis.periodDeltaPct, 1)}`
                : null,
          },
          {
            id: "evo-deposits",
            label: kpis.isSubPeriod
              ? "Aportes líq. (período)"
              : "Aportes líquidos",
            value: maskSignedBRL(kpis.periodNetDepositsBRL, isPrivate),
            copyValue: kpis.periodNetDepositsBRL,
            icon: (
              <Coins className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            ),
            subtext: kpis.isSubPeriod
              ? `Acum.: ${maskBRL(kpis.totalNetDepositsBRL, isPrivate)}`
              : null,
          },
          {
            id: "evo-yield",
            label: kpis.isSubPeriod
              ? "Rendimentos (período)"
              : "Rendimentos",
            value: maskSignedBRL(kpis.periodYieldBRL, isPrivate),
            copyValue: kpis.periodYieldBRL,
            icon:
              kpis.periodYieldBRL >= 0 ? (
                <Sparkles className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
              ),
            valueClassName:
              kpis.periodYieldBRL > 0
                ? "text-emerald-700 dark:text-emerald-400"
                : kpis.periodYieldBRL < 0
                  ? "text-rose-600 dark:text-rose-400"
                  : undefined,
            subtext: kpis.isSubPeriod
              ? `Acum.: ${maskSignedBRL(kpis.totalYieldBRL, isPrivate)}`
              : null,
          },
        ]}
      />

      {/* Main Evolution Chart Card */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
              {singleSelectedGoal
                ? `Evolução — ${singleSelectedGoal.name}`
                : effectiveChartMode === "STACKED"
                  ? "Composição das Caixinhas"
                  : effectiveChartMode === "BY_GOAL"
                    ? "Evolução por Caixinha"
                    : "Evolução das Caixinhas"}
            </h2>
          </div>

          <div className="grid w-full grid-cols-3 rounded-xl bg-slate-100 p-0.5 text-xs font-semibold sm:inline-flex sm:w-auto dark:bg-slate-800">
            {CHART_MODES.map((m) => {
              const disabled = m.value !== "TOTAL" && !canSplitByGoal;
              return (
                <button
                  key={m.value}
                  type="button"
                  disabled={disabled}
                  title={
                    disabled
                      ? "Selecione mais de uma caixinha (ou Todas) para visualizar por caixinha"
                      : undefined
                  }
                  onClick={() => setChartMode(m.value)}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-2 py-1.5 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:px-2.5",
                    effectiveChartMode === m.value
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {series.length === 0 ? (
          <div className="flex h-64 items-center justify-center text-xs text-slate-400 dark:text-slate-500">
            Nenhuma movimentação encontrada para a seleção atual.
          </div>
        ) : (
          <>
            <ZoomableChartContainer
              containerRef={chartZoom.containerRef}
              isZoomed={chartZoom.isZoomed}
              isInteracting={chartZoom.isInteracting}
              rangeLabel={chartZoom.rangeLabel}
              onResetZoom={chartZoom.resetZoom}
              mobileReadout={
                <SavingsEvolutionMobileReadout
                  point={chartZoom.displayPoint}
                  isPointActive={chartZoom.isPointActive}
                  activeGoals={activeGoals}
                  colorByGoalId={colorByGoalId}
                  chartMode={effectiveChartMode}
                  hasYieldHistory={kpis.hasYieldHistory}
                  isPrivate={isPrivate}
                  totalAccentColor={totalAccentColor}
                />
              }
              className="h-72 sm:h-80"
            >
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={chartZoom.visibleData}
                  margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                  {...chartZoom.chartEventHandlers}
                >
                  <defs>
                    <linearGradient
                      id="savTotalGrad"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor={singleGoalColor}
                        stopOpacity={0.24}
                      />
                      <stop
                        offset="100%"
                        stopColor={singleGoalColor}
                        stopOpacity={0.02}
                      />
                    </linearGradient>
                    {activeGoals.map((goal, idx) => {
                      const color =
                        colorByGoalId.get(goal.id) ?? totalAccentColor;
                      return (
                        <linearGradient
                          key={goal.id}
                          id={`savGoalGrad-${idx}`}
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor={color}
                            stopOpacity={0.45}
                          />
                          <stop
                            offset="100%"
                            stopColor={color}
                            stopOpacity={0.14}
                          />
                        </linearGradient>
                      );
                    })}
                  </defs>

                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={gridStroke}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: axisTickFill }}
                    tickLine={false}
                    axisLine={{ stroke: gridStroke }}
                    minTickGap={28}
                  />
                  <YAxis
                    domain={
                      chartZoom.isZoomed ? ["auto", "auto"] : undefined
                    }
                    tick={{ fontSize: 11, fill: axisTickFill }}
                    tickLine={false}
                    axisLine={false}
                    width={68}
                    tickFormatter={(val: number) =>
                      isPrivate ? MASKED_COMPACT : formatCompactBRL(val)
                    }
                  />
                  <Tooltip
                    offset={28}
                    position={{ y: 4 }}
                    wrapperStyle={{
                      pointerEvents: "none",
                      ...(chartZoom.isInteracting ? { display: "none" } : {}),
                    }}
                    content={
                      <SavingsEvolutionTooltip
                        activeGoals={activeGoals}
                        colorByGoalId={colorByGoalId}
                        chartMode={effectiveChartMode}
                        hasYieldHistory={kpis.hasYieldHistory}
                        isPrivate={isPrivate}
                        totalAccentColor={totalAccentColor}
                      />
                    }
                  />

                  {kpis.hasNegativeBalanceInRange &&
                    effectiveChartMode !== "STACKED" && (
                      <ReferenceLine
                        y={0}
                        stroke={refLineStroke}
                        strokeDasharray="3 3"
                      />
                    )}

                  {singleGoalTargetToPlot !== null && (
                    <ReferenceLine
                      y={singleGoalTargetToPlot}
                      stroke={refLineStroke}
                      strokeDasharray="4 4"
                      ifOverflow="extendDomain"
                      label={{
                        value: isPrivate
                          ? "Meta"
                          : `Meta ${formatCompactBRL(singleGoalTargetToPlot)}`,
                        position: "insideTopRight",
                        fill: axisTickFill,
                        fontSize: 10,
                      }}
                    />
                  )}

                  {effectiveChartMode === "TOTAL" && (
                    <>
                      <Area
                        type="monotone"
                        dataKey="totalBalanceBRL"
                        name={singleSelectedGoal ? singleSelectedGoal.name : "Saldo Total"}
                        stroke={singleGoalColor}
                        strokeWidth={2.2}
                        fill="url(#savTotalGrad)"
                        dot={
                          chartZoom.visibleData.length === 1
                            ? { r: 4, fill: singleGoalColor, strokeWidth: 0 }
                            : false
                        }
                        isAnimationActive={
                          !chartZoom.isInteracting && !chartZoom.isZoomed
                        }
                        activeDot={{
                          r: 4,
                          strokeWidth: 0,
                          fill: singleGoalColor,
                        }}
                      />
                      {kpis.hasYieldHistory && (
                        <Area
                          type="monotone"
                          dataKey="totalNetDepositsBRL"
                          name="Aportado"
                          stroke={costLineColor}
                          strokeWidth={1.7}
                          strokeDasharray="5 4"
                          fill="none"
                          dot={false}
                          isAnimationActive={
                            !chartZoom.isInteracting && !chartZoom.isZoomed
                          }
                          activeDot={{
                            r: 3.5,
                            strokeWidth: 0,
                            fill: costLineColor,
                          }}
                        />
                      )}
                    </>
                  )}

                  {effectiveChartMode === "STACKED" &&
                    activeGoals.map((goal, idx) => {
                      const color =
                        colorByGoalId.get(goal.id) ?? totalAccentColor;
                      return (
                        <Area
                          key={goal.id}
                          type="monotone"
                          stackId="savings"
                          dataKey={(d: AggregatedSavingsEvolutionPoint) =>
                            d.byGoalStacked[goal.id] ?? 0
                          }
                          name={goal.name}
                          stroke={color}
                          strokeWidth={1.6}
                          fill={`url(#savGoalGrad-${idx})`}
                          dot={false}
                          isAnimationActive={
                            !chartZoom.isInteracting && !chartZoom.isZoomed
                          }
                          activeDot={{
                            r: 3.5,
                            strokeWidth: 0,
                            fill: color,
                          }}
                        />
                      );
                    })}

                  {effectiveChartMode === "BY_GOAL" &&
                    activeGoals.map((goal) => {
                      const color =
                        colorByGoalId.get(goal.id) ?? totalAccentColor;
                      return (
                        <Area
                          key={goal.id}
                          type="monotone"
                          dataKey={(d: AggregatedSavingsEvolutionPoint) =>
                            d.byGoal[goal.id] ?? 0
                          }
                          name={goal.name}
                          stroke={color}
                          strokeWidth={2}
                          fill="none"
                          dot={
                            chartZoom.visibleData.length === 1
                              ? { r: 3.5, fill: color, strokeWidth: 0 }
                              : false
                          }
                          isAnimationActive={
                            !chartZoom.isInteracting && !chartZoom.isZoomed
                          }
                          activeDot={{
                            r: 4,
                            strokeWidth: 0,
                            fill: color,
                          }}
                        />
                      );
                    })}
                </AreaChart>
              </ResponsiveContainer>
            </ZoomableChartContainer>

            {/* Compact Chart Legend Footer */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {effectiveChartMode === "TOTAL" ? (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: singleGoalColor }}
                      />
                      <span>
                        {singleSelectedGoal
                          ? singleSelectedGoal.name
                          : "Saldo total"}
                      </span>
                    </span>
                    {kpis.hasYieldHistory && (
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-0.5 w-3 border-t-2 border-dashed"
                          style={{ borderColor: costLineColor }}
                        />
                        <span>Aportado líquido</span>
                      </span>
                    )}
                  </>
                ) : (
                  activeGoals.map((goal) => {
                    const color =
                      colorByGoalId.get(goal.id) ?? totalAccentColor;
                    return (
                      <button
                        key={goal.id}
                        type="button"
                        onClick={() => handleIsolateOrResetGoal(goal.id)}
                        className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        title={`Focar em ${goal.name}`}
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="max-w-[130px] truncate">
                          {goal.name}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
              {kpis.hasNegativeBalanceInRange &&
                effectiveChartMode === "STACKED" && (
                  <span className="text-[10px] text-amber-600 dark:text-amber-400">
                    Saldos negativos exibidos em zero no empilhado.
                  </span>
                )}
            </div>
          </>
        )}
      </section>

      {/* Per-Caixinha Breakdown Card */}
      {goalBreakdowns.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <div>
              <h3 className="text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-slate-300">
                Resumo por Caixinha
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Toque em uma caixinha para focar o gráfico nela.
              </p>
            </div>
            {!isAllSelected && (
              <button
                type="button"
                onClick={() => onSelectedGoalIdsChange([])}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Ver todas
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {goalBreakdowns.map((item) => {
              const color =
                colorByGoalId.get(item.goalId) ?? totalAccentColor;
              const isIsolated =
                selectedGoalIds.length === 1 &&
                selectedGoalIds[0] === item.goalId;
              const deltaPos = item.periodDeltaBRL >= 0;

              return (
                <div
                  key={item.goalId}
                  onClick={() => handleIsolateOrResetGoal(item.goalId)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleIsolateOrResetGoal(item.goalId);
                    }
                  }}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40",
                    isIsolated && "bg-brand-50/40 dark:bg-brand-950/20"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      {item.isEmergencyReserve && (
                        <Shield className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                      )}
                      <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                        {item.goalName}
                      </span>
                      {item.isClosed && (
                        <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          Encerrada
                        </span>
                      )}
                    </div>

                    {goalBreakdowns.length > 1 && (
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.min(100, Math.max(0, item.sharePct))}%`,
                              backgroundColor: color,
                            }}
                          />
                        </div>
                        <span className="w-10 shrink-0 text-right font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                          {formatPct(item.sharePct, 1)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div
                    className="shrink-0 text-right font-mono tabular-nums"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-100">
                      <CopyableValue
                        value={item.currentBalanceBRL}
                        display={maskBRL(item.currentBalanceBRL, isPrivate)}
                        isPrivate={isPrivate}
                        label={item.goalName}
                      />
                    </div>
                    <div
                      className={cn(
                        "mt-0.5 text-[10px] font-semibold",
                        item.periodDeltaBRL === 0
                          ? "text-slate-400 dark:text-slate-500"
                          : deltaPos
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {maskSignedBRL(item.periodDeltaBRL, isPrivate)}
                      {kpis.isSubPeriod ? " no período" : ""}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Mobile Bottom Sheet for Caixinhas Multi-Select */}
      {goalsSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[1px] md:hidden"
          onClick={() => setGoalsSheetOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Filtrar caixinhas"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82vh] w-full flex-col rounded-t-2xl border-t border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Filtrar Caixinhas
              </h3>
              <button
                type="button"
                onClick={() => setGoalsSheetOpen(false)}
                aria-label="Fechar filtros"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto px-4 py-3">
              <button
                type="button"
                onClick={() => onSelectedGoalIdsChange([])}
                className={cn(
                  "flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-colors",
                  isAllSelected
                    ? "border-brand-500 bg-brand-50/70 text-brand-800 dark:border-brand-500 dark:bg-brand-950/40 dark:text-brand-200"
                    : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                )}
              >
                <span>Todas as caixinhas</span>
                {isAllSelected && <Check className="h-4 w-4 shrink-0" />}
              </button>

              <div className="space-y-1.5 pt-1">
                {eligibleGoals.map((goal) => {
                  const selected = selectedGoalIds.includes(goal.id);
                  const color =
                    colorByGoalId.get(goal.id) ?? totalAccentColor;
                  const goalSummary = summary.goals.find(
                    (g) => g.id === goal.id
                  );

                  return (
                    <button
                      key={goal.id}
                      type="button"
                      onClick={() => toggleGoalSelection(goal.id)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition-colors",
                        selected
                          ? "border-brand-500 bg-brand-50/70 text-brand-900 dark:border-brand-500 dark:bg-brand-950/40 dark:text-brand-100"
                          : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="truncate font-semibold">
                          {goal.name}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {goalSummary && (
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                            {maskBRL(goalSummary.currentBalanceBRL, isPrivate)}
                          </span>
                        )}
                        <span
                          className={cn(
                            "flex h-4 w-4 items-center justify-center rounded border",
                            selected
                              ? "border-brand-600 bg-brand-600 text-white"
                              : "border-slate-300 dark:border-slate-600"
                          )}
                        >
                          {selected && <Check className="h-3 w-3" />}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {hasClosedWithMovements && (
                <div className="border-t border-slate-100 pt-2.5 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={handleToggleClosedGoals}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors",
                      effectiveIncludeClosed
                        ? "border-slate-700 bg-slate-100 text-slate-900 dark:border-slate-500 dark:bg-slate-800 dark:text-slate-100"
                        : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <Archive className="h-3.5 w-3.5" />
                      Incluir caixinhas encerradas
                    </span>
                    <span
                      className={cn(
                        "flex h-4 w-4 items-center justify-center rounded border",
                        effectiveIncludeClosed
                          ? "border-slate-800 bg-slate-800 text-white dark:border-slate-200 dark:bg-slate-200 dark:text-slate-900"
                          : "border-slate-300 dark:border-slate-600"
                      )}
                    >
                      {effectiveIncludeClosed && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 p-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setGoalsSheetOpen(false)}
                className="w-full rounded-xl bg-brand-600 py-2.5 text-xs font-semibold text-white hover:bg-brand-700"
              >
                Aplicar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
