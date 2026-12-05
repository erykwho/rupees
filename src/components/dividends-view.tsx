"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Coins,
  Info,
  Percent,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  type MouseHandlerDataParam,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  type AggregatedDividendChartPoint,
  DIVIDEND_CADENCE_LABELS,
  DIVIDEND_EVENT_TYPE_LABELS,
  type DividendDashboardData,
  type DividendHistoryGranularity,
  type DividendHistoryRange,
  type DividendTaxMode,
  aggregateDividendHistory,
} from "@/lib/domain/dividends";
import {
  ASSET_CLASS_LABELS,
  VARIABLE_INCOME_CLASSES,
  type VariableIncomeClassKey,
  formatCurrency,
  formatPct,
  formatQty,
  getAssetClassColor,
} from "@/lib/domain/types";
import { CompactKpiStrip } from "@/components/compact-kpi-strip";
import { useNetworkStatus } from "@/components/network-status-provider";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import {
  ZoomableChartContainer,
  resolveIndexFromChartEvent,
  useChartZoom,
} from "@/components/zoomable-chart";
import { MASKED_COMPACT, maskBRL, maskCurrency } from "@/lib/privacy";
import { THEME_DEFINITIONS, type ThemeId } from "@/lib/themes";
import { cn } from "@/lib/utils";

type DividendsTab = "VISAO_GERAL" | "AGENDA" | "SIMULADOR";
type AssetSortKey = "EST_INCOME" | "RECEIVED_12M" | "DY" | "YOC";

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
    <div className="h-64 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900" />
  </div>
);

const DividendAgendaTab = dynamic(
  () =>
    import("@/components/dividend-agenda-tab").then(
      (mod) => mod.DividendAgendaTab
    ),
  { loading: TabLoadingFallback }
);

const DividendSimulatorTab = dynamic(
  () =>
    import("@/components/dividend-simulator-tab").then(
      (mod) => mod.DividendSimulatorTab
    ),
  { loading: TabLoadingFallback }
);

const RANGE_OPTIONS: Array<{ value: DividendHistoryRange; label: string }> = [
  { value: "12M", label: "12M" },
  { value: "YTD", label: "YTD" },
  { value: "2A", label: "2A" },
  { value: "5A", label: "5A" },
  { value: "ALL", label: "Tudo" },
];

const getChartRangeLabel = (pt: AggregatedDividendChartPoint) =>
  pt.tooltipLabel;

function formatCompactBRL(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toLocaleString("pt-BR", {
      maximumFractionDigits: 1,
    })}M`;
  }
  if (abs >= 1_000) {
    return `R$ ${(value / 1_000).toLocaleString("pt-BR", {
      maximumFractionDigits: 1,
    })}k`;
  }
  return `R$ ${value.toFixed(0)}`;
}

function formatDateBR(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function HistoryTooltip({
  active,
  payload,
  activeClasses,
  isPrivate,
  theme,
}: {
  active?: boolean;
  payload?: Array<{ payload?: AggregatedDividendChartPoint }>;
  activeClasses: VariableIncomeClassKey[];
  isPrivate: boolean;
  theme: ThemeId;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="pointer-events-none hidden min-w-[180px] max-w-[240px] rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-2 text-[11px] shadow-md backdrop-blur-xs sm:block dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-slate-100 pb-1 dark:border-slate-800">
        <span className="font-semibold text-slate-800 dark:text-slate-100">
          {pt.tooltipLabel}
        </span>
        <span className="font-mono font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
          {maskBRL(pt.totalBRL, isPrivate)}
        </span>
      </div>
      <div className="space-y-0.5 tabular-nums">
        {activeClasses
          .filter((cls) => pt[cls] > 0)
          .map((cls) => (
            <div key={cls} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: getAssetClassColor(cls, theme) }}
                />
                {ASSET_CLASS_LABELS[cls]}
              </span>
              <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                {maskBRL(pt[cls], isPrivate)}
              </span>
            </div>
          ))}
        <div className="mt-1 border-t border-slate-100 pt-1 text-[10px] text-slate-400 dark:border-slate-800 dark:text-slate-500">
          Clique para detalhar
        </div>
      </div>
    </div>
  );
}

interface DividendsViewProps {
  initialData: DividendDashboardData;
}

export function DividendsView({ initialData }: DividendsViewProps) {
  const { isPrivate } = usePrivacy();
  const { isOffline } = useNetworkStatus();
  const { theme } = useTheme();
  const chartPalette = THEME_DEFINITIONS[theme].chartPalette;

  const [overrideData, setOverrideData] = useState<{
    base: DividendDashboardData;
    value: DividendDashboardData;
  } | null>(null);
  const [goalOverride, setGoalOverride] = useState<{
    base: number | null;
    value: number | null;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [activeTab, setActiveTab] = useState<DividendsTab>("VISAO_GERAL");
  const [taxMode, setTaxMode] = useState<DividendTaxMode>("NET");
  const [range, setRange] = useState<DividendHistoryRange>("12M");
  const [granularity, setGranularity] =
    useState<DividendHistoryGranularity>("MONTHLY");
  const [selectedClasses, setSelectedClasses] = useState<
    VariableIncomeClassKey[]
  >([...VARIABLE_INCOME_CLASSES]);

  const [assetQuery, setAssetQuery] = useState("");
  const [assetSort, setAssetSort] = useState<AssetSortKey>("EST_INCOME");
  const [expandedAssetId, setExpandedAssetId] = useState<string | null>(null);

  const data =
    overrideData && overrideData.base === initialData
      ? overrideData.value
      : initialData;

  const savedGoalBRL =
    goalOverride && goalOverride.base === data.monthlyGoalBRL
      ? goalOverride.value
      : data.monthlyGoalBRL;

  async function handleRefresh() {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    setRefreshing(true);
    try {
      const { resilientFetch } = await import("@/lib/offline/resilient-fetch");
      const res = await resilientFetch("/api/dividends?refresh=1");
      if (res.ok) {
        const json = (await res.json()) as { data?: DividendDashboardData };
        if (json.data) {
          setOverrideData({ base: initialData, value: json.data });
        }
      }
      // The API already invalidated the per-user cache; render the fresh
      // payload directly instead of a second server render via router.refresh().
    } catch {
      // Surface via global NetworkStatusBar
    } finally {
      setRefreshing(false);
    }
  }

  function toggleClass(cls: VariableIncomeClassKey) {
    setSelectedClasses((prev) => {
      if (prev.includes(cls)) {
        if (prev.length === 1) return prev;
        return prev.filter((c) => c !== cls);
      }
      return VARIABLE_INCOME_CLASSES.filter(
        (c) => prev.includes(c) || c === cls
      );
    });
  }

  const aggregatedHistory = useMemo(
    () =>
      aggregateDividendHistory({
        monthlySeries: data.monthlySeries,
        yearlySeries: data.yearlySeries,
        asOfDate: data.asOfDate,
        range,
        granularity,
        selectedClasses,
        taxMode,
      }),
    [
      data.monthlySeries,
      data.yearlySeries,
      data.asOfDate,
      range,
      granularity,
      selectedClasses,
      taxMode,
    ]
  );

  const historyZoom = useChartZoom(aggregatedHistory.series, {
    resetKey: `${range}:${granularity}:${taxMode}:${selectedClasses.join(",")}`,
    getRangeLabel: getChartRangeLabel,
  });

  const [pinnedPeriodKey, setPinnedPeriodKey] = useState<string | null>(null);
  const lastHistoryTouchScrubAtRef = useRef(0);

  const selectedPeriodIdx = useMemo(() => {
    if (!pinnedPeriodKey) return -1;
    return aggregatedHistory.series.findIndex((p) => p.key === pinnedPeriodKey);
  }, [aggregatedHistory.series, pinnedPeriodKey]);

  const selectedPeriodPoint =
    selectedPeriodIdx >= 0
      ? aggregatedHistory.series[selectedPeriodIdx]
      : null;

  const handleHistoryChartClick = useCallback(
    (state: MouseHandlerDataParam, event: unknown) => {
      if (historyZoom.isInteracting) return;
      if (Date.now() - lastHistoryTouchScrubAtRef.current < 350) return;
      const idx = resolveIndexFromChartEvent(
        state,
        event,
        historyZoom.visibleData.length,
        "band",
        historyZoom.containerRef.current
      );
      if (idx === null) return;
      const clickedKey = historyZoom.visibleData[idx].key;
      setPinnedPeriodKey((prev) => (prev === clickedKey ? null : clickedKey));
    },
    [
      historyZoom.isInteracting,
      historyZoom.visibleData,
      historyZoom.containerRef,
    ]
  );

  const handleHistoryChartTouchMove = useCallback(
    (state: MouseHandlerDataParam, event: unknown) => {
      if (historyZoom.isZoomed || historyZoom.isInteracting) return;
      const idx = resolveIndexFromChartEvent(
        state,
        event,
        historyZoom.visibleData.length,
        "band",
        historyZoom.containerRef.current
      );
      if (idx === null) return;
      lastHistoryTouchScrubAtRef.current = Date.now();
      setPinnedPeriodKey(historyZoom.visibleData[idx].key);
    },
    [
      historyZoom.isZoomed,
      historyZoom.isInteracting,
      historyZoom.visibleData,
      historyZoom.containerRef,
    ]
  );

  const stepSelectedPeriod = useCallback(
    (delta: -1 | 1) => {
      if (selectedPeriodIdx < 0 || aggregatedHistory.series.length === 0) return;
      const nextIdx = Math.min(
        aggregatedHistory.series.length - 1,
        Math.max(0, selectedPeriodIdx + delta)
      );
      setPinnedPeriodKey(aggregatedHistory.series[nextIdx].key);
    },
    [selectedPeriodIdx, aggregatedHistory.series]
  );

  const filteredAssets = useMemo(() => {
    const q = assetQuery.trim().toUpperCase();
    const classSet = new Set(selectedClasses);
    return data.assetSummaries
      .filter((a) => classSet.has(a.assetClass))
      .filter((a) =>
        q
          ? a.ticker.toUpperCase().includes(q) ||
            a.sector.toUpperCase().includes(q)
          : true
      )
      .sort((a, b) => {
        if (assetSort === "EST_INCOME") {
          const av =
            taxMode === "NET"
              ? a.estimatedAnnualNetBRL
              : a.estimatedAnnualGrossBRL;
          const bv =
            taxMode === "NET"
              ? b.estimatedAnnualNetBRL
              : b.estimatedAnnualGrossBRL;
          if (bv !== av) return bv - av;
        } else if (assetSort === "RECEIVED_12M") {
          const av =
            taxMode === "NET" ? a.received12mNetBRL : a.received12mGrossBRL;
          const bv =
            taxMode === "NET" ? b.received12mNetBRL : b.received12mGrossBRL;
          if (bv !== av) return bv - av;
        } else if (assetSort === "DY") {
          const av = taxMode === "NET" ? a.dy12mNetPct : a.dy12mGrossPct;
          const bv = taxMode === "NET" ? b.dy12mNetPct : b.dy12mGrossPct;
          if (bv !== av) return bv - av;
        } else if (assetSort === "YOC") {
          const av = taxMode === "NET" ? a.yoc12mNetPct : a.yoc12mGrossPct;
          const bv = taxMode === "NET" ? b.yoc12mNetPct : b.yoc12mGrossPct;
          if (bv !== av) return bv - av;
        }
        return a.ticker.localeCompare(b.ticker);
      });
  }, [data.assetSummaries, selectedClasses, assetQuery, assetSort, taxMode]);

  const estMonthly =
    taxMode === "NET"
      ? data.kpis.estimatedMonthlyNetBRL
      : data.kpis.estimatedMonthlyGrossBRL;
  const estAnnual =
    taxMode === "NET"
      ? data.kpis.estimatedAnnualNetBRL
      : data.kpis.estimatedAnnualGrossBRL;
  const received12m =
    taxMode === "NET"
      ? data.kpis.received12mNetBRL
      : data.kpis.received12mGrossBRL;
  const receivedYtd =
    taxMode === "NET"
      ? data.kpis.receivedYtdNetBRL
      : data.kpis.receivedYtdGrossBRL;
  const dy12m =
    taxMode === "NET" ? data.kpis.dy12mNetPct : data.kpis.dy12mGrossPct;
  const yoc12m =
    taxMode === "NET" ? data.kpis.yoc12mNetPct : data.kpis.yoc12mGrossPct;

  const goalPct =
    savedGoalBRL !== null && savedGoalBRL > 0
      ? Math.min(100, (estMonthly / savedGoalBRL) * 100)
      : null;

  const syncSubtitle = data.coverage.lastSyncedAt
    ? `Atualizado em ${new Date(data.coverage.lastSyncedAt).toLocaleDateString(
        "pt-BR",
        { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }
      )}`
    : "Estimado automaticamente da carteira";

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Adaptive Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
            Proventos
          </h1>
          <p className="truncate text-[11px] text-slate-400 tabular-nums sm:text-xs dark:text-slate-500">
            {syncSubtitle}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* Compact Net / Gross Toggle */}
          <div
            role="group"
            aria-label="Modo de exibição de impostos"
            className="inline-flex h-8 items-center rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-700 dark:bg-slate-900"
          >
            <button
              type="button"
              onClick={() => setTaxMode("NET")}
              className={cn(
                "h-7 rounded-lg px-2 text-[11px] font-semibold whitespace-nowrap transition-colors",
                taxMode === "NET"
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              Líquido
            </button>
            <button
              type="button"
              onClick={() => setTaxMode("GROSS")}
              className={cn(
                "h-7 rounded-lg px-2 text-[11px] font-semibold whitespace-nowrap transition-colors",
                taxMode === "GROSS"
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              Bruto
            </button>
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing || isOffline}
            title="Atualizar proventos (B3 + Yahoo)"
            aria-label="Atualizar proventos"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
            />
          </button>
        </div>
      </div>

      {/* Persisted Passive Income Goal Progress Strip */}
      {savedGoalBRL !== null && savedGoalBRL > 0 && goalPct !== null && (
        <div className="rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
              <Target className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate">
                Meta mensal:{" "}
                <strong className="font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {maskBRL(estMonthly, isPrivate)}
                </strong>{" "}
                de {maskBRL(savedGoalBRL, isPrivate)}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setActiveTab("SIMULADOR")}
              className="shrink-0 font-mono text-xs font-bold text-emerald-700 tabular-nums hover:underline dark:text-emerald-400"
            >
              {formatPct((estMonthly / savedGoalBRL) * 100, 1)}
            </button>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all dark:bg-emerald-400"
              style={{ width: `${Math.max(2, goalPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Main 3-Tab Switcher (single-row mobile-first, identical to /evolucao) */}
      <div
        role="tablist"
        aria-label="Seções de Proventos"
        className="grid w-full grid-cols-3 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:inline-flex sm:w-auto dark:border-slate-800 dark:bg-slate-900"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "VISAO_GERAL"}
          onClick={() => setActiveTab("VISAO_GERAL")}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition sm:px-3.5",
            activeTab === "VISAO_GERAL"
              ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          )}
        >
          <Coins className="h-3.5 w-3.5 shrink-0" />
          Visão Geral
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "AGENDA"}
          onClick={() => setActiveTab("AGENDA")}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition sm:px-3.5",
            activeTab === "AGENDA"
              ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          )}
        >
          <Calendar className="h-3.5 w-3.5 shrink-0" />
          <span>Agenda</span>
          {data.kpis.upcomingCount > 0 && (
            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-800 tabular-nums dark:bg-emerald-950/80 dark:text-emerald-300">
              {data.kpis.upcomingCount}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "SIMULADOR"}
          onClick={() => setActiveTab("SIMULADOR")}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition sm:px-3.5",
            activeTab === "SIMULADOR"
              ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          )}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          Simulador
        </button>
      </div>

      {/* Empty portfolio state */}
      {data.coverage.totalRvAssets === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
          <Coins className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            Nenhum ativo de Renda Variável cadastrado
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Adicione Ações BR, FIIs, Stocks ou REITs na sua Carteira e lance
            suas compras para acompanhar proventos, DY e renda passiva
            automaticamente.
          </p>
          <Link
            href="/carteira"
            className="mt-4 inline-flex items-center rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
          >
            Ir para Carteira
          </Link>
        </div>
      ) : activeTab === "AGENDA" ? (
        <DividendAgendaTab data={data} taxMode={taxMode} />
      ) : activeTab === "SIMULADOR" ? (
        <DividendSimulatorTab
          data={data}
          taxMode={taxMode}
          savedGoalBRL={savedGoalBRL}
          onGoalSaved={(next) =>
            setGoalOverride({ base: data.monthlyGoalBRL, value: next })
          }
        />
      ) : (
        <div className="space-y-4">
          {/* KPI Strip */}
          <CompactKpiStrip
            columns={4}
            items={[
              {
                id: "est-monthly",
                label: "Média Mensal Est.",
                value: maskBRL(estMonthly, isPrivate),
                copyValue: estMonthly,
                icon: (
                  <Coins className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ),
                highlighted: true,
                valueClassName: "text-emerald-700 dark:text-emerald-400",
                subtext: `${maskBRL(estAnnual, isPrivate)}/ano (ritmo 12M)`,
              },
              {
                id: "received-12m",
                label: "Recebido 12M",
                value: maskBRL(received12m, isPrivate),
                copyValue: received12m,
                icon: <Calendar className="h-3.5 w-3.5 text-slate-400" />,
                subtext: `No ano (YTD): ${maskBRL(receivedYtd, isPrivate)}`,
              },
              {
                id: "dy-12m",
                label: "DY 12M (RV)",
                value: formatPct(dy12m, 2),
                icon: (
                  <Percent className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                ),
                subtext:
                  taxMode === "NET"
                    ? "Líquido sobre valor atual"
                    : "Bruto sobre valor atual",
              },
              {
                id: "yoc-12m",
                label: "Yield on Cost",
                value: formatPct(yoc12m, 2),
                icon: <TrendingUp className="h-3.5 w-3.5 text-slate-400" />,
                subtext: "Sobre seu custo médio em RV",
              },
            ]}
          />

          {/* Historical Chart Card */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Histórico de Proventos
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  Total no período:{" "}
                  <strong className="font-mono text-slate-800 dark:text-slate-200">
                    {maskBRL(aggregatedHistory.periodTotalBRL, isPrivate)}
                  </strong>{" "}
                  · Média/{granularity === "MONTHLY" ? "mês" : "ano"}:{" "}
                  <strong className="font-mono text-slate-800 dark:text-slate-200">
                    {maskBRL(aggregatedHistory.periodAverageBRL, isPrivate)}
                  </strong>
                </p>
              </div>

              {/* Single-row compact controls */}
              <div className="flex items-center justify-between gap-2 sm:justify-end">
                {/* Range selector: compact select on mobile, pills on sm+ */}
                <select
                  aria-label="Período do histórico"
                  value={range}
                  onChange={(e) => {
                    setRange(e.target.value as DividendHistoryRange);
                    setPinnedPeriodKey(null);
                    historyZoom.resetZoom();
                  }}
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-base sm:text-sm font-semibold text-slate-700 sm:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {RANGE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      Período: {opt.label}
                    </option>
                  ))}
                </select>

                <div className="hidden items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 sm:inline-flex dark:border-slate-700 dark:bg-slate-800">
                  {RANGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setRange(opt.value);
                        setPinnedPeriodKey(null);
                        historyZoom.resetZoom();
                      }}
                      className={cn(
                        "rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors",
                        range === opt.value
                          ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                          : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Granularity toggle: Mês / Ano */}
                <div className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setGranularity("MONTHLY");
                      setPinnedPeriodKey(null);
                      historyZoom.resetZoom();
                    }}
                    className={cn(
                      "rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors",
                      granularity === "MONTHLY"
                        ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                        : "text-slate-500 dark:text-slate-400"
                    )}
                  >
                    Mês
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGranularity("YEARLY");
                      setPinnedPeriodKey(null);
                      historyZoom.resetZoom();
                    }}
                    className={cn(
                      "rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors",
                      granularity === "YEARLY"
                        ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                        : "text-slate-500 dark:text-slate-400"
                    )}
                  >
                    Ano
                  </button>
                </div>
              </div>
            </div>

            {/* Class filter row */}
            <div className="mt-2.5 grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap">
              {VARIABLE_INCOME_CLASSES.map((cls) => {
                const active = selectedClasses.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => toggleClass(cls)}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors",
                      active
                        ? "border-slate-300 bg-slate-50 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                        : "border-slate-200/70 bg-transparent text-slate-400 dark:border-slate-800 dark:text-slate-500"
                    )}
                  >
                    <span
                      className={cn(
                        "h-2 w-2 shrink-0 rounded-full",
                        !active && "opacity-35"
                      )}
                      style={{
                        backgroundColor: getAssetClassColor(cls, theme),
                      }}
                    />
                    <span>{ASSET_CLASS_LABELS[cls]}</span>
                  </button>
                );
              })}
            </div>

            {aggregatedHistory.series.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/30 dark:text-slate-400">
                Nenhum provento recebido encontrado neste período para as
                classes selecionadas.
              </div>
            ) : (
              <div className="mt-3">
                <ZoomableChartContainer
                  containerRef={historyZoom.containerRef}
                  isZoomed={historyZoom.isZoomed}
                  isInteracting={historyZoom.isInteracting}
                  rangeLabel={historyZoom.rangeLabel}
                  onResetZoom={historyZoom.resetZoom}
                  className="h-56 w-full cursor-pointer sm:h-64"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={historyZoom.visibleData}
                      margin={{ top: 8, right: 6, left: -12, bottom: 0 }}
                      onClick={handleHistoryChartClick}
                      onTouchMove={handleHistoryChartTouchMove}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke={chartPalette.grid}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: chartPalette.axisTick }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: chartPalette.axisTick }}
                        tickLine={false}
                        axisLine={false}
                        width={56}
                        tickFormatter={(v: number) =>
                          isPrivate ? MASKED_COMPACT : formatCompactBRL(v)
                        }
                      />
                      <Tooltip
                        wrapperStyle={{
                          pointerEvents: "none",
                          ...(historyZoom.isInteracting
                            ? { display: "none" }
                            : {}),
                        }}
                        content={
                          <HistoryTooltip
                            activeClasses={selectedClasses}
                            isPrivate={isPrivate}
                            theme={theme}
                          />
                        }
                        cursor={{ fill: chartPalette.gridSoft, opacity: 0.45 }}
                      />
                      {selectedClasses.map((cls) => {
                        const color = getAssetClassColor(cls, theme);
                        return (
                          <Bar
                            key={cls}
                            dataKey={cls}
                            stackId="dividends"
                            fill={color}
                            maxBarSize={32}
                            isAnimationActive={
                              !historyZoom.isInteracting &&
                              !historyZoom.isZoomed
                            }
                          >
                            {historyZoom.visibleData.map((entry) => {
                              const isDimmed =
                                pinnedPeriodKey !== null &&
                                entry.key !== pinnedPeriodKey;
                              return (
                                <Cell
                                  key={entry.key}
                                  fill={color}
                                  fillOpacity={isDimmed ? 0.32 : 1}
                                />
                              );
                            })}
                          </Bar>
                        );
                      })}
                    </BarChart>
                  </ResponsiveContainer>
                </ZoomableChartContainer>

                {/* Interactive Period Detail Panel (Mobile + Desktop) */}
                {selectedPeriodPoint ? (
                  <div className="mt-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/25">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {selectedPeriodPoint.tooltipLabel}
                        </span>
                        <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                          {maskBRL(selectedPeriodPoint.totalBRL, isPrivate)}
                        </span>
                        {aggregatedHistory.periodAverageBRL > 0 && (
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums",
                              selectedPeriodPoint.totalBRL >=
                                aggregatedHistory.periodAverageBRL
                                ? "bg-emerald-100/80 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200"
                                : "bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            )}
                          >
                            {selectedPeriodPoint.totalBRL >=
                            aggregatedHistory.periodAverageBRL
                              ? "+"
                              : ""}
                            {formatPct(
                              ((selectedPeriodPoint.totalBRL -
                                aggregatedHistory.periodAverageBRL) /
                                aggregatedHistory.periodAverageBRL) *
                                100,
                              0
                            )}{" "}
                            vs média
                          </span>
                        )}
                        {selectedPeriodPoint.eventCount > 0 && (
                          <span className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                            · {selectedPeriodPoint.eventCount}{" "}
                            {selectedPeriodPoint.eventCount === 1
                              ? "pgto"
                              : "pgtos"}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          disabled={selectedPeriodIdx <= 0}
                          onClick={() => stepSelectedPeriod(-1)}
                          aria-label="Período anterior"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-slate-500 hover:bg-white/80 hover:text-slate-800 disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={
                            selectedPeriodIdx >=
                            aggregatedHistory.series.length - 1
                          }
                          onClick={() => stepSelectedPeriod(1)}
                          aria-label="Próximo período"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-slate-500 hover:bg-white/80 hover:text-slate-800 disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPinnedPeriodKey(null)}
                          aria-label="Limpar período selecionado"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 hover:bg-white/80 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Per-class breakdown for selected period */}
                    {selectedPeriodPoint.totalBRL > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {selectedClasses
                          .filter((cls) => selectedPeriodPoint[cls] > 0)
                          .map((cls) => {
                            const sharePct =
                              (selectedPeriodPoint[cls] /
                                selectedPeriodPoint.totalBRL) *
                              100;
                            return (
                              <span
                                key={cls}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200"
                              >
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{
                                    backgroundColor: getAssetClassColor(
                                      cls,
                                      theme
                                    ),
                                  }}
                                />
                                <span>{ASSET_CLASS_LABELS[cls]}:</span>
                                <strong className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                  {maskBRL(selectedPeriodPoint[cls], isPrivate)}
                                </strong>
                                <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                                  ({formatPct(sharePct, 0)})
                                </span>
                              </span>
                            );
                          })}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-right text-[10px] text-slate-400 dark:text-slate-500">
                    Toque ou clique em uma barra para detalhar
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Class Breakdown Grid */}
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            {data.classBreakdown.map((cls) => {
              const estM =
                taxMode === "NET"
                  ? cls.estimatedMonthlyNetBRL
                  : cls.estimatedMonthlyGrossBRL;
              const dy =
                taxMode === "NET" ? cls.dy12mNetPct : cls.dy12mGrossPct;
              const share =
                taxMode === "NET"
                  ? cls.shareOfEstimatedNetPct
                  : cls.shareOfEstimatedGrossPct;
              return (
                <div
                  key={cls.assetClass}
                  className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: getAssetClassColor(
                            cls.assetClass,
                            theme
                          ),
                        }}
                      />
                      <span className="truncate">{cls.label}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-400 tabular-nums dark:text-slate-500">
                      {formatPct(share, 0)}
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {maskBRL(estM, isPrivate)}
                    <span className="font-sans text-[10px] font-normal text-slate-400">
                      /mês
                    </span>
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    DY {formatPct(dy, 1)} · {cls.assetCount}{" "}
                    {cls.assetCount === 1 ? "ativo" : "ativos"}
                  </p>
                </div>
              );
            })}
          </section>

          {/* Expandable Asset Ranking */}
          <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-2 border-b border-slate-100 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Detalhamento por Ativo ({filteredAssets.length})
              </h2>

              <div className="flex items-center gap-2">
                <div className="relative flex-1 sm:w-44">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={assetQuery}
                    onChange={(e) => setAssetQuery(e.target.value)}
                    placeholder="Buscar ticker..."
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <select
                  aria-label="Ordenar ativos por"
                  value={assetSort}
                  onChange={(e) => setAssetSort(e.target.value as AssetSortKey)}
                  className="h-8 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-base sm:text-sm font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="EST_INCOME">Renda est.</option>
                  <option value="RECEIVED_12M">Recebido 12M</option>
                  <option value="DY">DY 12M</option>
                  <option value="YOC">Yield on Cost</option>
                </select>
              </div>
            </div>

            {filteredAssets.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Nenhum ativo encontrado para este filtro.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAssets.map((a) => {
                  const isExpanded = expandedAssetId === a.assetId;
                  const estAnnualA =
                    taxMode === "NET"
                      ? a.estimatedAnnualNetBRL
                      : a.estimatedAnnualGrossBRL;
                  const estMonthlyA =
                    taxMode === "NET"
                      ? a.estimatedMonthlyNetBRL
                      : a.estimatedMonthlyGrossBRL;
                  const rec12mA =
                    taxMode === "NET"
                      ? a.received12mNetBRL
                      : a.received12mGrossBRL;
                  const recAllA =
                    taxMode === "NET"
                      ? a.receivedAllTimeNetBRL
                      : a.receivedAllTimeGrossBRL;
                  const dyA =
                    taxMode === "NET" ? a.dy12mNetPct : a.dy12mGrossPct;
                  const yocA =
                    taxMode === "NET" ? a.yoc12mNetPct : a.yoc12mGrossPct;
                  const dpaA =
                    taxMode === "NET"
                      ? a.dpa12mNetNative
                      : a.dpa12mGrossNative;
                  const shareA =
                    taxMode === "NET"
                      ? a.shareOfEstimatedNetPct
                      : a.shareOfEstimatedGrossPct;

                  return (
                    <div key={a.assetId}>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedAssetId(isExpanded ? null : a.assetId)
                        }
                        className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: getAssetClassColor(
                                  a.assetClass,
                                  theme
                                ),
                              }}
                            />
                            <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                              {a.ticker}
                            </span>
                            {a.quantity <= 0 && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                Encerrado
                              </span>
                            )}
                            {shareA > 0 && (
                              <span className="font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                                {formatPct(shareA, 1)}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {ASSET_CLASS_LABELS[a.assetClass]} ·{" "}
                            {DIVIDEND_CADENCE_LABELS[a.cadence]}
                            {a.quantity > 0 && (
                              <span className="font-mono tabular-nums">
                                {" "}
                                · DY {formatPct(dyA, 1)} · YoC{" "}
                                {formatPct(yocA, 1)}
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <div className="text-right">
                            <p className="font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                              {a.quantity > 0
                                ? maskBRL(estMonthlyA, isPrivate)
                                : maskBRL(rec12mA, isPrivate)}
                              {a.quantity > 0 && (
                                <span className="font-sans text-[10px] font-normal text-slate-400">
                                  /mês
                                </span>
                              )}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                              {a.quantity > 0
                                ? `12M rec.: ${maskBRL(rec12mA, isPrivate)}`
                                : "Recebido 12M"}
                            </p>
                          </div>
                          <ChevronDown
                            className={cn(
                              "h-4 w-4 text-slate-400 transition-transform",
                              isExpanded && "rotate-180"
                            )}
                          />
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50/80 px-3.5 py-3 text-xs dark:border-slate-800/80 dark:bg-slate-800/35">
                          <div className="grid grid-cols-2 gap-2.5 font-mono tabular-nums sm:grid-cols-4">
                            <div>
                              <p className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                                Est. Anual (12M)
                              </p>
                              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                                {maskBRL(estAnnualA, isPrivate)}
                              </p>
                            </div>
                            <div>
                              <p className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                                DPA 12M / Cota
                              </p>
                              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                                {formatCurrency(dpaA, a.currency)}
                              </p>
                            </div>
                            <div>
                              <p className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                                Total Histórico
                              </p>
                              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                                {maskBRL(recAllA, isPrivate)}
                              </p>
                            </div>
                            <div>
                              <p className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                                Fonte / Qtd Atual
                              </p>
                              <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                                {a.primarySource ?? "—"} ·{" "}
                                {isPrivate
                                  ? "•••"
                                  : formatQty(a.quantity, a.assetClass)}
                              </p>
                            </div>
                          </div>

                          {a.recentEvents.length > 0 && (
                            <div className="mt-3 border-t border-slate-200/70 pt-2.5 dark:border-slate-700/60">
                              <p className="mb-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                Últimos proventos elegíveis
                              </p>
                              <div className="space-y-1">
                                {a.recentEvents.slice(0, 5).map((ev) => {
                                  const valBRL =
                                    taxMode === "NET" ? ev.netBRL : ev.grossBRL;
                                  const valNative =
                                    taxMode === "NET"
                                      ? ev.netNative
                                      : ev.grossNative;
                                  return (
                                    <div
                                      key={ev.id}
                                      className="flex items-center justify-between gap-2 text-[11px] tabular-nums"
                                    >
                                      <span className="flex min-w-0 items-center gap-1.5 text-slate-600 dark:text-slate-300">
                                        <span className="font-mono">
                                          {formatDateBR(ev.effectiveDate)}
                                        </span>
                                        <span className="rounded bg-slate-200/70 px-1 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                                          {
                                            DIVIDEND_EVENT_TYPE_LABELS[
                                              ev.eventType
                                            ]
                                          }
                                        </span>
                                        {ev.isFuture && (
                                          <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                            A receber
                                          </span>
                                        )}
                                        {ev.isEstimatedPaymentDate && (
                                          <span className="text-[10px] text-slate-400">
                                            (Data-Ex)
                                          </span>
                                        )}
                                      </span>
                                      <span className="shrink-0 font-mono font-semibold text-slate-900 dark:text-slate-100">
                                        {maskBRL(valBRL, isPrivate)}
                                        {ev.currency === "USD" && (
                                          <span className="ml-1 text-[10px] font-normal text-slate-400">
                                            (
                                            {maskCurrency(
                                              valNative,
                                              "USD",
                                              isPrivate
                                            )}
                                            )
                                          </span>
                                        )}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Coverage & Methodology Transparency Strip */}
          <div className="flex items-start gap-2 rounded-xl border border-slate-200/70 bg-slate-50/70 px-3.5 py-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <p>
              Cobertura: {data.coverage.syncedAssets}/
              {data.coverage.totalRvAssets} ativos de RV sincronizados (
              {data.coverage.b3Count} B3 · {data.coverage.yahooCount} Yahoo
              {data.coverage.fallbackBrCount > 0
                ? `, sendo ${data.coverage.fallbackBrCount} BR em fallback`
                : ""}
              ). No modo <strong>Líquido</strong>, aplica-se retenção estimada
              de 15% sobre JCP (B3) e 30% sobre dividendos nos EUA; histórico
              agrupado por data de pagamento (ou Data-Ex quando indisponível).
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
