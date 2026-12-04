"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Check,
  ChevronDown,
  Coins,
  Landmark,
  Layers,
  Plus,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ALL_ASSET_CLASSES,
  INVESTMENT_CLASSES,
  formatBRL,
  formatPct,
} from "@/lib/domain/types";
import {
  type AggregatedContributionPoint,
  type AggregatedEvolutionPoint,
  EVOLUTION_SERIES_LABELS,
  type EvolutionChartMode,
  type EvolutionData,
  type EvolutionGranularity,
  type EvolutionRange,
  type EvolutionSeriesKey,
  aggregateEvolutionView,
  getEvolutionSeriesColor,
} from "@/lib/domain/evolution";
import type { FixedIncomeInitialData } from "@/lib/fixed-income-loader";
import {
  type PropSyncOverride,
  resolvePropSyncedValue,
} from "@/lib/formatters";
import { CompactKpiStrip } from "@/components/compact-kpi-strip";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import {
  ZoomableChartContainer,
  useChartZoom,
} from "@/components/zoomable-chart";
import type { BenchmarkRates } from "@/lib/domain/fixed-income";
import { MASKED_COMPACT, maskBRL, maskSignedBRL } from "@/lib/privacy";
import type { ThemeId } from "@/lib/themes";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

const TabLoadingFallback = () => (
  <div className="space-y-4">
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="h-20 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900"
        />
      ))}
    </div>
    <div className="h-72 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900" />
  </div>
);

const FixedIncomeProjectionView = dynamic(
  () =>
    import("@/components/fixed-income-projection-view").then(
      (mod) => mod.FixedIncomeProjectionView
    ),
  { loading: TabLoadingFallback }
);

const LongTermProjectionView = dynamic(
  () =>
    import("@/components/long-term-projection-view").then(
      (mod) => mod.LongTermProjectionView
    ),
  { loading: TabLoadingFallback }
);

const getEvolutionRangeLabel = (pt: AggregatedEvolutionPoint) => pt.tooltipLabel;
const getContributionRangeLabel = (pt: AggregatedContributionPoint) =>
  pt.tooltipLabel;

const RANGE_OPTIONS: Array<{ value: EvolutionRange; label: string }> = [
  { value: "1M", label: "1M" },
  { value: "3M", label: "3M" },
  { value: "6M", label: "6M" },
  { value: "YTD", label: "YTD" },
  { value: "1A", label: "1A" },
  { value: "2A", label: "2A" },
  { value: "5A", label: "5A" },
  { value: "ALL", label: "Tudo" },
];

const CHART_MODES: Array<{ value: EvolutionChartMode; label: string }> = [
  { value: "PATRIMONIO", label: "Patrimônio" },
  { value: "GANHO", label: "Ganho (R$)" },
  { value: "RENTABILIDADE", label: "Retorno (%)" },
];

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

interface EvolutionTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: AggregatedEvolutionPoint }>;
  splitByClass?: boolean;
  activeClasses?: EvolutionSeriesKey[];
  chartMode?: EvolutionChartMode;
  isPrivate?: boolean;
  theme?: ThemeId;
}

function EvolutionTooltip({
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

function EvolutionMobileReadout({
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

function ContributionTooltip({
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

function ContributionMobileReadout({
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

const FALLBACK_BENCHMARKS: BenchmarkRates = {
  selic: 14.25,
  cdi: 14.15,
  ipca: 4.5,
  updatedAt: null,
  source: "fallback",
};

interface EvolutionViewProps {
  initialData: EvolutionData;
  initialBenchmarks?: BenchmarkRates;
  initialFixedIncome?: FixedIncomeInitialData | null;
}

export function EvolutionView({
  initialData,
  initialBenchmarks,
  initialFixedIncome = null,
}: EvolutionViewProps) {
  const router = useRouter();
  const { theme, themeDefinition } = useTheme();
  const { isPrivate } = usePrivacy();
  const { chartPalette } = themeDefinition;

  const [activeTab, setActiveTab] = useState<
    "HISTORICO" | "PROJECAO" | "RENDA_FIXA"
  >("HISTORICO");
  const [overrideData, setOverrideData] =
    useState<PropSyncOverride<EvolutionData> | null>(null);
  const data = resolvePropSyncedValue(initialData, overrideData);
  const [refreshing, setRefreshing] = useState(false);

  // Lazy-loaded Fixed Income projection data (Tab 3)
  const [loadedFixedIncome, setLoadedFixedIncome] =
    useState<FixedIncomeInitialData | null>(initialFixedIncome);
  const [loadingFixedIncome, setLoadingFixedIncome] = useState(false);
  const [fixedIncomeError, setFixedIncomeError] = useState<string | null>(null);

  // On-demand Private Pension evolution series (Tab 1 + Tab 2 toggle)
  const [loadingPensionSeries, setLoadingPensionSeries] = useState(false);
  const [pensionSeriesError, setPensionSeriesError] = useState<string | null>(
    null
  );

  // Filters
  const [selectedClasses, setSelectedClasses] = useState<EvolutionSeriesKey[]>(
    []
  );
  const [includeReserve, setIncludeReserve] = useState(false);
  const [includePension, setIncludePension] = useState(false);
  const [range, setRange] = useState<EvolutionRange>("ALL");
  const [granularity, setGranularity] = useState<EvolutionGranularity>("DAILY");
  const [chartMode, setChartMode] = useState<EvolutionChartMode>("PATRIMONIO");
  const [splitByClass, setSplitByClass] = useState(false);
  const [classesSheetOpen, setClassesSheetOpen] = useState(false);

  const hasPensionData = Boolean(data.hasPensionData);
  const hasLoadedPensionPoints = useMemo(
    () =>
      data.points.some(
        (pt) =>
          pt.pension !== undefined &&
          (pt.pension.marketValueBRL > 0 || pt.pension.investedCostBRL > 0)
      ),
    [data.points]
  );
  const effectiveIncludePension = includePension && hasPensionData;

  const effectiveBenchmarks =
    loadedFixedIncome?.benchmarks ?? initialBenchmarks ?? FALLBACK_BENCHMARKS;

  const eligibleClasses: EvolutionSeriesKey[] = useMemo(() => {
    const base: EvolutionSeriesKey[] = includeReserve
      ? [...ALL_ASSET_CLASSES]
      : [...INVESTMENT_CLASSES];
    return effectiveIncludePension ? [...base, "PENSION"] : base;
  }, [includeReserve, effectiveIncludePension]);

  const isTotalSelected = selectedClasses.length === 0;

  const mobileClassesLabel = useMemo(() => {
    if (isTotalSelected) return "Todas as classes";
    if (selectedClasses.length === 1) {
      return EVOLUTION_SERIES_LABELS[selectedClasses[0]];
    }
    return `${selectedClasses.length} classes`;
  }, [isTotalSelected, selectedClasses]);

  async function ensureFixedIncomeLoaded() {
    if (loadedFixedIncome || loadingFixedIncome) return;
    setLoadingFixedIncome(true);
    setFixedIncomeError(null);
    try {
      const { resilientFetch } = await import("@/lib/offline/resilient-fetch");
      const res = await resilientFetch("/api/fixed-income");
      if (!res.ok) {
        setFixedIncomeError(
          "Os dados de Projeção RF exigem conexão (ou uma consulta prévia salva offline)."
        );
        return;
      }
      const json = (await res.json()) as FixedIncomeInitialData;
      setLoadedFixedIncome(json);
    } catch {
      setFixedIncomeError(
        "Sem conexão no momento. A aba Projeção RF é carregada sob demanda — reconecte-se para consultá-la (Histórico e Projeção continuam disponíveis offline)."
      );
    } finally {
      setLoadingFixedIncome(false);
    }
  }

  async function ensurePensionSeriesLoaded() {
    if (!hasPensionData || hasLoadedPensionPoints || loadingPensionSeries) {
      return;
    }
    setLoadingPensionSeries(true);
    setPensionSeriesError(null);
    try {
      const { resilientFetch } = await import("@/lib/offline/resilient-fetch");
      const res = await resilientFetch("/api/evolution?includePension=1");
      if (!res.ok) {
        setPensionSeriesError(
          "A série de Previdência é carregada sob demanda e exige conexão (ou uma consulta prévia salva offline)."
        );
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        evolution?: EvolutionData;
      } | null;
      if (json?.evolution) {
        setOverrideData({ base: initialData, value: json.evolution });
      }
    } catch {
      setPensionSeriesError(
        "Sem conexão para carregar a série de Previdência sob demanda. O restante da Evolução continua funcionando offline."
      );
    } finally {
      setLoadingPensionSeries(false);
    }
  }

  function handleSelectTab(tab: "HISTORICO" | "PROJECAO" | "RENDA_FIXA") {
    setActiveTab(tab);
    if (tab === "RENDA_FIXA") {
      void ensureFixedIncomeLoaded();
    }
  }

  function toggleClass(cls: EvolutionSeriesKey) {
    setSelectedClasses((prev) => {
      const exists = prev.includes(cls);
      const next = exists ? prev.filter((c) => c !== cls) : [...prev, cls];
      if (next.length >= eligibleClasses.length) {
        return [];
      }
      return next;
    });
  }

  function handleToggleReserve() {
    setIncludeReserve((prev) => {
      const next = !prev;
      if (!next) {
        setSelectedClasses((curr) =>
          curr.filter((c) => c !== "EMERGENCY_RESERVE")
        );
      }
      return next;
    });
  }

  function handleTogglePension() {
    const next = !includePension;
    setIncludePension(next);
    if (!next) {
      setSelectedClasses((curr) => curr.filter((c) => c !== "PENSION"));
      setPensionSeriesError(null);
    } else {
      void ensurePensionSeriesLoaded();
    }
  }

  async function handleRefresh() {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    setRefreshing(true);
    try {
      const { resilientFetch } = await import("@/lib/offline/resilient-fetch");
      const url = includePension
        ? "/api/evolution?refresh=1&includePension=1"
        : "/api/evolution?refresh=1";
      const res = await resilientFetch(url);
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          evolution?: EvolutionData;
        } | null;
        if (json?.evolution) {
          setOverrideData({ base: initialData, value: json.evolution });
        }
        router.refresh();
      }
    } catch {
      // Surface via global NetworkStatusBar
    } finally {
      setRefreshing(false);
    }
  }

  const aggregated = useMemo(
    () =>
      aggregateEvolutionView(data.points, {
        selectedClasses,
        includeReserve,
        includePension: effectiveIncludePension,
        range,
        granularity,
        contributionGrouping: "MONTHLY",
      }),
    [
      data.points,
      selectedClasses,
      includeReserve,
      effectiveIncludePension,
      range,
      granularity,
    ]
  );

  const { kpis, evolutionSeries, contributionSeries, activeClasses } =
    aggregated;

  const evolutionResetKey = `${range}|${granularity}|${includeReserve}|${effectiveIncludePension}|${selectedClasses.join(",")}`;
  const contributionResetKey = `${range}|MONTHLY|${includeReserve}|${effectiveIncludePension}|${selectedClasses.join(",")}`;

  const evolutionZoom = useChartZoom(evolutionSeries, {
    resetKey: evolutionResetKey,
    minVisiblePoints: granularity === "DAILY" ? 5 : 3,
    plotLeftInset: 72,
    plotRightInset: 12,
    getRangeLabel: getEvolutionRangeLabel,
  });

  const contributionZoom = useChartZoom(contributionSeries, {
    resetKey: contributionResetKey,
    minVisiblePoints: 3,
    plotLeftInset: 72,
    plotRightInset: 12,
    getRangeLabel: getContributionRangeLabel,
  });

  const selectionDescription = useMemo(() => {
    if (isTotalSelected) {
      const extras: string[] = [];
      if (includeReserve) extras.push("Reserva");
      if (effectiveIncludePension) extras.push("Previdência");
      return extras.length > 0
        ? `Total investido + ${extras.join(" + ")}`
        : "Total investido";
    }
    return activeClasses.map((c) => EVOLUTION_SERIES_LABELS[c]).join(" + ");
  }, [isTotalSelected, includeReserve, effectiveIncludePension, activeClasses]);

  const gainValue = kpis.isSubPeriod
    ? kpis.periodGainBRL
    : kpis.totalProfitLossBRL;
  const isGainPositive = gainValue >= 0;
  const isTotalReturnPositive = kpis.totalProfitLossPct >= 0;

  const gridStroke = chartPalette.grid;
  const axisTickFill = chartPalette.axisTick;
  const refLineStroke = chartPalette.refLine;
  const emeraldChartColor = chartPalette.positive;
  const emeraldGradColor = chartPalette.positiveGrad;
  const roseChartColor = chartPalette.negative;
  const roseGradColor = chartPalette.negativeGrad;
  const blueChartColor = chartPalette.secondary;
  const blueGradColor = chartPalette.secondaryGrad;
  const costLineColor = chartPalette.cost;

  return (
    <>
      <div className="space-y-4 sm:space-y-5">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
          Evolução
        </h1>

        {activeTab === "HISTORICO" && (
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            title="Atualizar dados históricos"
            aria-label="Atualizar dados históricos"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
            />
          </button>
        )}
      </div>

      {/* Main View Tabs */}
      <div className="grid w-full grid-cols-3 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:inline-flex sm:w-auto dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setActiveTab("HISTORICO")}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition sm:px-3.5",
            activeTab === "HISTORICO"
              ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          )}
        >
          <TrendingUp className="h-3.5 w-3.5 shrink-0" />
          Histórico
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("PROJECAO")}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition sm:px-3.5",
            activeTab === "PROJECAO"
              ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          )}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          Projeção
        </button>
        <button
          type="button"
          onClick={() => handleSelectTab("RENDA_FIXA")}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition sm:px-3.5",
            activeTab === "RENDA_FIXA"
              ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          )}
        >
          <Landmark className="h-3.5 w-3.5 shrink-0" />
          Projeção RF
        </button>
      </div>

      {pensionSeriesError && activeTab !== "RENDA_FIXA" && (
        <InlineAlert
          tone="info"
          onDismiss={() => setPensionSeriesError(null)}
        >
          {pensionSeriesError}
        </InlineAlert>
      )}

      {activeTab === "RENDA_FIXA" ? (
        loadedFixedIncome ? (
          <FixedIncomeProjectionView initialData={loadedFixedIncome} />
        ) : fixedIncomeError ? (
          <InlineAlert
            tone="info"
            title="Projeção RF indisponível offline"
            action={
              <button
                type="button"
                onClick={() => void ensureFixedIncomeLoaded()}
                className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-50 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-200"
              >
                Tentar novamente
              </button>
            }
          >
            {fixedIncomeError}
          </InlineAlert>
        ) : (
          <TabLoadingFallback />
        )
      ) : activeTab === "PROJECAO" ? (
        <LongTermProjectionView
          evolutionData={data}
          benchmarks={effectiveBenchmarks}
          onRequestPensionSeries={() => void ensurePensionSeriesLoaded()}
        />
      ) : data.points.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
          <TrendingUp className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            Sem histórico de lançamentos
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
            Registre seus aportes na tela de Lançamentos para visualizar a
            evolução diária e mensal do patrimônio e rendimentos.
          </p>
          <Link
            href="/lancamentos?novo=1"
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" />
            Registrar primeiro lançamento
          </Link>
        </div>
      ) : (
        <>
          {/* Mobile Compact Sticky Filter Bar */}
          <div className="sticky top-[60px] z-20 md:hidden">
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 p-1.5 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
              {/* Classes Bottom Sheet Trigger */}
              <button
                type="button"
                onClick={() => setClassesSheetOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={classesSheetOpen}
                aria-label={`Filtrar classes de ativo: ${selectionDescription}`}
                className={cn(
                  "flex h-8 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                  !isTotalSelected || includeReserve || effectiveIncludePension
                    ? "border-slate-300 bg-slate-100/90 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200"
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {isTotalSelected ? (
                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                  ) : selectedClasses.length === 1 ? (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor: getEvolutionSeriesColor(
                          selectedClasses[0],
                          theme
                        ),
                      }}
                    />
                  ) : (
                    <span className="flex shrink-0 -space-x-1">
                      {selectedClasses.slice(0, 3).map((cls) => (
                        <span
                          key={cls}
                          className="h-2 w-2 rounded-full ring-1 ring-white dark:ring-slate-900"
                          style={{
                            backgroundColor: getEvolutionSeriesColor(
                              cls,
                              theme
                            ),
                          }}
                        />
                      ))}
                    </span>
                  )}
                  <span className="truncate">{mobileClassesLabel}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {includeReserve && (
                    <Shield
                      className="h-3 w-3 text-brand-600 dark:text-brand-400"
                      aria-label="Reserva incluída"
                    />
                  )}
                  {effectiveIncludePension && (
                    <Landmark
                      className="h-3 w-3 text-cyan-600 dark:text-cyan-400"
                      aria-label="Previdência incluída"
                    />
                  )}
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                </span>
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
                  onChange={(e) => setRange(e.target.value as EvolutionRange)}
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
          <div className="hidden space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 md:block">
            {/* Row 1: Asset Class Multi-Select Chips + Reserve/Pension Toggles */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedClasses([])}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                    isTotalSelected
                      ? "bg-slate-900 text-white shadow-2xs dark:bg-slate-100 dark:text-slate-900"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  )}
                >
                  Todas as classes
                </button>

                {eligibleClasses.map((cls) => {
                  const active = selectedClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => toggleClass(cls)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                        active
                          ? "border-slate-900 bg-slate-900 text-white shadow-2xs dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      )}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: getEvolutionSeriesColor(cls, theme),
                        }}
                      />
                      {EVOLUTION_SERIES_LABELS[cls]}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {hasPensionData && (
                  <button
                    type="button"
                    onClick={handleTogglePension}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                      effectiveIncludePension
                        ? "border-cyan-600/60 bg-cyan-50 text-cyan-900 dark:border-cyan-500/60 dark:bg-cyan-950/50 dark:text-cyan-200"
                        : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    )}
                  >
                    <Landmark
                      className={cn(
                        "h-3.5 w-3.5",
                        effectiveIncludePension
                          ? "text-cyan-600 dark:text-cyan-400"
                          : "text-slate-400 dark:text-slate-500"
                      )}
                    />
                    {effectiveIncludePension
                      ? "Previdência incluída"
                      : "Incluir Previdência"}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleToggleReserve}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                    includeReserve
                      ? "border-slate-700 bg-slate-100 text-slate-900 dark:border-slate-500 dark:bg-slate-800 dark:text-slate-100"
                      : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  )}
                >
                  <Shield
                    className={cn(
                      "h-3.5 w-3.5",
                      includeReserve
                        ? "text-slate-700 dark:text-slate-200"
                        : "text-slate-400 dark:text-slate-500"
                    )}
                  />
                  {includeReserve ? "Reserva incluída" : "Incluir Reserva"}
                </button>
              </div>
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

          {/* KPI Strip */}
          <CompactKpiStrip
            columns={4}
            items={[
              {
                id: "market-value",
                label: "Patrimônio Atual",
                value: maskBRL(kpis.currentMarketValueBRL, isPrivate),
                icon: (
                  <Wallet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ),
                subtext: !isTotalSelected ? selectionDescription : null,
              },
              {
                id: "cost",
                label: kpis.isSubPeriod
                  ? "Aportado no Período"
                  : "Custo Aportado",
                value: maskBRL(
                  kpis.isSubPeriod
                    ? kpis.periodContributionBRL
                    : kpis.totalInvestedCostBRL,
                  isPrivate
                ),
                icon: (
                  <Coins className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                ),
                subtext: kpis.isSubPeriod
                  ? `Acum.: ${maskBRL(kpis.totalInvestedCostBRL, isPrivate)}`
                  : null,
              },
              {
                id: "gain",
                label: kpis.isSubPeriod
                  ? "Rendimento no Período"
                  : "Rendimento Acumulado",
                value: maskSignedBRL(gainValue, isPrivate),
                icon: isGainPositive ? (
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                ),
                valueClassName: isGainPositive
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400",
                subtext: kpis.isSubPeriod
                  ? `Acum.: ${maskSignedBRL(kpis.totalProfitLossBRL, isPrivate)}`
                  : null,
              },
              {
                id: "return-pct",
                label: "Rentabilidade Acumulada",
                value: `${isTotalReturnPositive ? "+" : ""}${formatPct(
                  kpis.totalProfitLossPct,
                  2
                )}`,
                icon: isTotalReturnPositive ? (
                  <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <ArrowDownRight className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                ),
                valueClassName: isTotalReturnPositive
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400",
                subtext: kpis.isSubPeriod
                  ? `Período: ${
                      kpis.periodReturnPct >= 0 ? "+" : ""
                    }${formatPct(kpis.periodReturnPct, 2)}`
                  : null,
              },
            ]}
          />

          {/* Chart 1: Patrimônio vs Aportado / Ganho / Rentabilidade */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <div className="flex items-center justify-between gap-2 sm:block">
                <h2 className="text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                  {chartMode === "PATRIMONIO" &&
                    (splitByClass && activeClasses.length > 1
                      ? "Patrimônio por Classe"
                      : "Patrimônio vs. Aportado")}
                  {chartMode === "GANHO" &&
                    (splitByClass && activeClasses.length > 1
                      ? "Ganho por Classe"
                      : "Ganho Acumulado")}
                  {chartMode === "RENTABILIDADE" &&
                    (splitByClass && activeClasses.length > 1
                      ? "Retorno por Classe"
                      : "Retorno Acumulado")}
                </h2>

                {/* Mobile Por classe toggle beside title */}
                <button
                  type="button"
                  onClick={() => setSplitByClass((prev) => !prev)}
                  disabled={activeClasses.length <= 1}
                  title={
                    activeClasses.length <= 1
                      ? "Selecione mais de uma classe (ou Todas as classes) para comparar linhas por classe"
                      : "Alternar entre visão consolidada e uma linha por classe de ativo"
                  }
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:hidden",
                    splitByClass && activeClasses.length > 1
                      ? "border-brand-600 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-950/60 dark:text-brand-300"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  )}
                >
                  <Layers className="h-3 w-3 shrink-0" />
                  Por classe
                </button>
              </div>

              <div className="flex items-center gap-2">
                {/* Desktop Por classe toggle */}
                <button
                  type="button"
                  onClick={() => setSplitByClass((prev) => !prev)}
                  disabled={activeClasses.length <= 1}
                  title={
                    activeClasses.length <= 1
                      ? "Selecione mais de uma classe (ou Todas as classes) para comparar linhas por classe"
                      : "Alternar entre visão consolidada e uma linha por classe de ativo"
                  }
                  className={cn(
                    "hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:inline-flex",
                    splitByClass && activeClasses.length > 1
                      ? "border-brand-600 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-950/60 dark:text-brand-300"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  )}
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  Por classe
                </button>

                <div className="grid w-full grid-cols-3 rounded-xl bg-slate-100 p-0.5 text-xs font-semibold sm:inline-flex sm:w-auto dark:bg-slate-800">
                  {CHART_MODES.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setChartMode(m.value)}
                      className={cn(
                        "whitespace-nowrap rounded-lg px-2 py-1.5 text-center transition-colors sm:px-2.5",
                        chartMode === m.value
                          ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                          : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {evolutionSeries.length === 0 ? (
              <div className="flex h-72 items-center justify-center text-sm text-slate-400 dark:text-slate-500">
                Sem dados para o filtro selecionado.
              </div>
            ) : (
              <>
                <ZoomableChartContainer
                  containerRef={evolutionZoom.containerRef}
                  isZoomed={evolutionZoom.isZoomed}
                  isInteracting={evolutionZoom.isInteracting}
                  rangeLabel={evolutionZoom.rangeLabel}
                  onResetZoom={evolutionZoom.resetZoom}
                  mobileReadout={
                    <EvolutionMobileReadout
                      point={evolutionZoom.displayPoint}
                      isPointActive={evolutionZoom.isPointActive}
                      splitByClass={splitByClass && activeClasses.length > 1}
                      activeClasses={activeClasses}
                      chartMode={chartMode}
                      isPrivate={isPrivate}
                      theme={theme}
                    />
                  }
                  className="h-80"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={evolutionZoom.visibleData}
                      margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                      {...evolutionZoom.chartEventHandlers}
                    >
                      <defs>
                        <linearGradient
                          id="evoEmeraldGrad"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor={emeraldGradColor}
                            stopOpacity={0.22}
                          />
                          <stop
                            offset="100%"
                            stopColor={emeraldGradColor}
                            stopOpacity={0.01}
                          />
                        </linearGradient>
                        <linearGradient
                          id="evoRoseGrad"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor={roseGradColor}
                            stopOpacity={0.2}
                          />
                          <stop
                            offset="100%"
                            stopColor={roseGradColor}
                            stopOpacity={0.01}
                          />
                        </linearGradient>
                        <linearGradient
                          id="evoBlueGrad"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor={blueGradColor}
                            stopOpacity={0.22}
                          />
                          <stop
                            offset="100%"
                            stopColor={blueGradColor}
                            stopOpacity={0.01}
                          />
                        </linearGradient>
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
                          evolutionZoom.isZoomed ? ["auto", "auto"] : undefined
                        }
                        tick={{ fontSize: 11, fill: axisTickFill }}
                        tickLine={false}
                        axisLine={false}
                        width={68}
                        tickFormatter={(val: number) =>
                          chartMode === "RENTABILIDADE"
                            ? `${val.toFixed(0)}%`
                            : isPrivate
                              ? MASKED_COMPACT
                              : formatCompactBRL(val)
                        }
                      />
                      <Tooltip
                        offset={28}
                        position={{ y: 4 }}
                        wrapperStyle={{
                          pointerEvents: "none",
                          ...(evolutionZoom.isInteracting
                            ? { display: "none" }
                            : {}),
                        }}
                        content={
                          <EvolutionTooltip
                            splitByClass={splitByClass && activeClasses.length > 1}
                            activeClasses={activeClasses}
                            chartMode={chartMode}
                            isPrivate={isPrivate}
                            theme={theme}
                          />
                        }
                      />

                      {splitByClass && activeClasses.length > 1 ? (
                        <>
                          {chartMode !== "PATRIMONIO" && (
                            <ReferenceLine
                              y={0}
                              stroke={refLineStroke}
                              strokeDasharray="3 3"
                            />
                          )}
                          {activeClasses.map((cls) => {
                            const classColor = getEvolutionSeriesColor(
                              cls,
                              theme
                            );
                            return (
                              <Area
                                key={cls}
                                type="monotone"
                                dataKey={(d: AggregatedEvolutionPoint) =>
                                  chartMode === "PATRIMONIO"
                                    ? d.classMarketValue[cls]
                                    : chartMode === "GANHO"
                                      ? d.classProfitLoss[cls]
                                      : d.classProfitLossPct[cls]
                                }
                                name={EVOLUTION_SERIES_LABELS[cls]}
                                stroke={classColor}
                                strokeWidth={2}
                                fill="none"
                                dot={false}
                                isAnimationActive={
                                  !evolutionZoom.isInteracting &&
                                  !evolutionZoom.isZoomed
                                }
                                activeDot={{
                                  r: 4,
                                  strokeWidth: 0,
                                  fill: classColor,
                                }}
                              />
                            );
                          })}
                        </>
                      ) : (
                        <>
                          {chartMode === "PATRIMONIO" && (
                            <>
                              <Area
                                type="monotone"
                                dataKey="marketValueBRL"
                                name="Patrimônio"
                                stroke={emeraldChartColor}
                                strokeWidth={2.2}
                                fill="url(#evoEmeraldGrad)"
                                dot={false}
                                isAnimationActive={
                                  !evolutionZoom.isInteracting &&
                                  !evolutionZoom.isZoomed
                                }
                                activeDot={{
                                  r: 4,
                                  strokeWidth: 0,
                                  fill: emeraldChartColor,
                                }}
                              />
                              <Area
                                type="monotone"
                                dataKey="investedCostBRL"
                                name="Aportado"
                                stroke={costLineColor}
                                strokeWidth={1.8}
                                strokeDasharray="5 4"
                                fill="none"
                                dot={false}
                                isAnimationActive={
                                  !evolutionZoom.isInteracting &&
                                  !evolutionZoom.isZoomed
                                }
                                activeDot={{
                                  r: 4,
                                  strokeWidth: 0,
                                  fill: costLineColor,
                                }}
                              />
                            </>
                          )}

                          {chartMode === "GANHO" && (
                            <>
                              <ReferenceLine
                                y={0}
                                stroke={refLineStroke}
                                strokeDasharray="3 3"
                              />
                              <Area
                                type="monotone"
                                dataKey="profitLossBRL"
                                name="Rendimento (R$)"
                                stroke={
                                  kpis.totalProfitLossBRL >= 0
                                    ? emeraldChartColor
                                    : roseChartColor
                                }
                                strokeWidth={2.2}
                                fill={
                                  kpis.totalProfitLossBRL >= 0
                                    ? "url(#evoEmeraldGrad)"
                                    : "url(#evoRoseGrad)"
                                }
                                dot={false}
                                isAnimationActive={
                                  !evolutionZoom.isInteracting &&
                                  !evolutionZoom.isZoomed
                                }
                                activeDot={{
                                  r: 4,
                                  strokeWidth: 0,
                                  fill:
                                    kpis.totalProfitLossBRL >= 0
                                      ? emeraldChartColor
                                      : roseChartColor,
                                }}
                              />
                            </>
                          )}

                          {chartMode === "RENTABILIDADE" && (
                            <>
                              <ReferenceLine
                                y={0}
                                stroke={refLineStroke}
                                strokeDasharray="3 3"
                              />
                              <Area
                                type="monotone"
                                dataKey="profitLossPct"
                                name="Rentabilidade (%)"
                                stroke={blueChartColor}
                                strokeWidth={2.2}
                                fill="url(#evoBlueGrad)"
                                dot={false}
                                isAnimationActive={
                                  !evolutionZoom.isInteracting &&
                                  !evolutionZoom.isZoomed
                                }
                                activeDot={{
                                  r: 4,
                                  strokeWidth: 0,
                                  fill: blueChartColor,
                                }}
                              />
                            </>
                          )}
                        </>
                      )}
                    </AreaChart>
                  </ResponsiveContainer>
                </ZoomableChartContainer>

                {splitByClass && activeClasses.length > 1 ? (
                  <div className="mt-3 hidden flex-wrap items-center justify-center gap-4 text-xs text-slate-600 sm:flex dark:text-slate-400">
                    {activeClasses.map((cls) => (
                      <span
                        key={cls}
                        className="inline-flex items-center gap-1.5"
                      >
                        <span
                          className="h-0.5 w-4 rounded-full"
                          style={{
                            backgroundColor: getEvolutionSeriesColor(
                              cls,
                              theme
                            ),
                          }}
                        />
                        {EVOLUTION_SERIES_LABELS[cls]}
                      </span>
                    ))}
                  </div>
                ) : (
                  chartMode === "PATRIMONIO" && (
                    <div className="mt-3 hidden flex-wrap items-center justify-center gap-5 text-xs text-slate-600 sm:flex dark:text-slate-400">
                      <span className="inline-flex items-center gap-2">
                        <span className="h-0.5 w-4 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                        Patrimônio
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-500 dark:border-slate-400" />
                        Aportado
                      </span>
                    </div>
                  )
                )}
              </>
            )}
          </div>

          {/* Chart 2: Monthly Contributions */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
              Aportes Mensais
            </h2>

            {contributionSeries.length === 0 ? (
              <div className="flex h-56 items-center justify-center text-sm text-slate-400 dark:text-slate-500">
                Nenhum aporte no período selecionado.
              </div>
            ) : (
              <>
                <ZoomableChartContainer
                  containerRef={contributionZoom.containerRef}
                  isZoomed={contributionZoom.isZoomed}
                  isInteracting={contributionZoom.isInteracting}
                  rangeLabel={contributionZoom.rangeLabel}
                  onResetZoom={contributionZoom.resetZoom}
                  mobileReadout={
                    <ContributionMobileReadout
                      row={contributionZoom.displayPoint}
                      isPointActive={contributionZoom.isPointActive}
                      isPrivate={isPrivate}
                    />
                  }
                  className="h-64 sm:h-72"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={contributionZoom.visibleData}
                      margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                      stackOffset="sign"
                      {...contributionZoom.chartEventHandlers}
                    >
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
                        minTickGap={20}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: axisTickFill }}
                        tickLine={false}
                        axisLine={false}
                        width={68}
                        tickFormatter={(val: number) =>
                          isPrivate ? MASKED_COMPACT : formatCompactBRL(val)
                        }
                      />
                      <ReferenceLine y={0} stroke={refLineStroke} />
                      <Tooltip
                        offset={28}
                        position={{ y: 4 }}
                        wrapperStyle={{
                          pointerEvents: "none",
                          ...(contributionZoom.isInteracting
                            ? { display: "none" }
                            : {}),
                        }}
                        content={
                          <ContributionTooltip
                            activeClasses={activeClasses}
                            isPrivate={isPrivate}
                            theme={theme}
                          />
                        }
                      />
                      {activeClasses.map((cls) => (
                        <Bar
                          key={cls}
                          dataKey={cls}
                          name={EVOLUTION_SERIES_LABELS[cls]}
                          stackId="aportes"
                          fill={getEvolutionSeriesColor(cls, theme)}
                          maxBarSize={42}
                          isAnimationActive={
                            !contributionZoom.isInteracting &&
                            !contributionZoom.isZoomed
                          }
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </ZoomableChartContainer>

                {/* Desktop Legend */}
                <div className="mt-3 hidden flex-wrap items-center justify-center gap-4 text-xs text-slate-600 sm:flex dark:text-slate-400">
                  {activeClasses.map((cls) => (
                    <span
                      key={cls}
                      className="inline-flex items-center gap-1.5"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-xs"
                        style={{
                          backgroundColor: getEvolutionSeriesColor(cls, theme),
                        }}
                      />
                      {EVOLUTION_SERIES_LABELS[cls]}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}
      </div>

      {/* Mobile Classes Bottom Sheet */}
      <Modal
        open={activeTab === "HISTORICO" && classesSheetOpen}
        onClose={() => setClassesSheetOpen(false)}
        title="Classes de Ativo"
        subtitle={selectionDescription}
        ariaLabel="Selecionar classes de ativo"
        size="md"
        mobileVariant="sheet"
        bodyClassName="space-y-1.5"
        footer={
          <button
            type="button"
            onClick={() => setClassesSheetOpen(false)}
            className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
          >
            Concluir
          </button>
        }
      >
        {/* Total option */}
              <button
                type="button"
                onClick={() => setSelectedClasses([])}
                className={cn(
                  "flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors",
                  isTotalSelected
                    ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                )}
              >
                <span>
                  {includeReserve && effectiveIncludePension
                    ? "Todas as classes (+ Reserva e Previdência)"
                    : includeReserve
                      ? "Todas as classes (+ Reserva)"
                      : effectiveIncludePension
                        ? "Todas as classes (+ Previdência)"
                        : "Todas as classes"}
                </span>
                <span
                  className={cn(
                    "flex h-5 w-5 items-center justify-center rounded-full border transition-colors",
                    isTotalSelected
                      ? "border-white bg-white text-slate-900 dark:border-slate-900 dark:bg-slate-900 dark:text-slate-100"
                      : "border-slate-300 dark:border-slate-600"
                  )}
                >
                  {isTotalSelected && <Check className="h-3 w-3" />}
                </span>
              </button>

              {/* Individual asset classes */}
              <div className="space-y-1 pt-1">
                {eligibleClasses.map((cls) => {
                  const active = selectedClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => toggleClass(cls)}
                      className={cn(
                        "flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition-colors",
                        active
                          ? "border-brand-600/70 bg-brand-50/70 text-slate-900 dark:border-brand-500/60 dark:bg-brand-950/35 dark:text-slate-100"
                          : "border-slate-200/80 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      )}
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: getEvolutionSeriesColor(
                              cls,
                              theme
                            ),
                          }}
                        />
                        {EVOLUTION_SERIES_LABELS[cls]}
                      </span>
                      <span
                        className={cn(
                          "flex h-5 w-5 items-center justify-center rounded-md border transition-colors",
                          active
                            ? "border-brand-600 bg-brand-600 text-white"
                            : "border-slate-300 dark:border-slate-600"
                        )}
                      >
                        {active && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Include Pension Switch */}
              {hasPensionData && (
                <div className="pt-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={effectiveIncludePension}
                    onClick={handleTogglePension}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-3 text-left transition-colors hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800"
                  >
                    <span className="flex items-center gap-2.5">
                      <Landmark
                        className={cn(
                          "h-4 w-4 shrink-0",
                          effectiveIncludePension
                            ? "text-cyan-600 dark:text-cyan-400"
                            : "text-slate-400 dark:text-slate-500"
                        )}
                      />
                      <span>
                        <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                          Incluir Previdência
                        </span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400">
                          Soma os fundos de Previdência Privada aos gráficos
                        </span>
                      </span>
                    </span>
                    <span
                      className={cn(
                        "relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors",
                        effectiveIncludePension
                          ? "bg-cyan-600"
                          : "bg-slate-300 dark:bg-slate-600"
                      )}
                    >
                      <span
                        className={cn(
                          "inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
                          effectiveIncludePension
                            ? "translate-x-5"
                            : "translate-x-1"
                        )}
                      />
                    </span>
                  </button>
                </div>
              )}

              {/* Include Reserve Switch */}
              <div className="pt-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={includeReserve}
                  onClick={handleToggleReserve}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-3 text-left transition-colors hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    <Shield
                      className={cn(
                        "h-4 w-4 shrink-0",
                        includeReserve
                          ? "text-brand-600 dark:text-brand-400"
                          : "text-slate-400 dark:text-slate-500"
                      )}
                    />
                    <span>
                      <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                        Incluir Reserva
                      </span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">
                        Soma a Reserva de Emergência aos gráficos
                      </span>
                    </span>
                  </span>
                  <span
                    className={cn(
                      "relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors",
                      includeReserve
                        ? "bg-brand-600"
                        : "bg-slate-300 dark:bg-slate-600"
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
                        includeReserve ? "translate-x-5" : "translate-x-1"
                      )}
                    />
                  </span>
                </button>
              </div>
      </Modal>
    </>
  );
}
