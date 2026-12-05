"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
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
  DIVIDEND_CADENCE_LABELS,
  DIVIDEND_EVENT_TYPE_LABELS,
  type DividendDashboardData,
  type DividendTaxMode,
} from "@/lib/domain/dividends";
import {
  ASSET_CLASS_LABELS,
  VARIABLE_INCOME_CLASSES,
  type VariableIncomeClassKey,
  formatCurrency,
  formatPct,
  getAssetClassColor,
} from "@/lib/domain/types";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import { resolveIndexFromChartEvent } from "@/components/zoomable-chart";
import { MASKED_COMPACT, maskBRL, maskCurrency, maskQty } from "@/lib/privacy";
import { THEME_DEFINITIONS } from "@/lib/themes";
import { cn } from "@/lib/utils";

const MONTH_LETTERS = [
  "J",
  "F",
  "M",
  "A",
  "M",
  "J",
  "J",
  "A",
  "S",
  "O",
  "N",
  "D",
];

const MONTH_NAMES_FULL = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

function formatDateBR(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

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

interface SeasonalityChartRow {
  label: string;
  monthKey: string;
  monthIndex: number;
  totalBRL: number;
  BR_STOCK: number;
  BR_FII: number;
  US_STOCK: number;
  US_REIT: number;
  topContributors: Array<{
    ticker: string;
    assetClass: VariableIncomeClassKey;
    valueBRL: number;
  }>;
}

function SeasonalityTooltip({
  active,
  payload,
  isPrivate,
  theme,
}: {
  active?: boolean;
  payload?: Array<{ payload?: SeasonalityChartRow }>;
  isPrivate: boolean;
  theme: keyof typeof THEME_DEFINITIONS;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="pointer-events-none hidden min-w-[190px] max-w-[250px] rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-2 text-[11px] shadow-md backdrop-blur-xs sm:block dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-1.5 flex items-baseline justify-between gap-3 border-b border-slate-100 pb-1 dark:border-slate-800">
        <span className="font-semibold text-slate-800 dark:text-slate-100">
          {pt.label}
        </span>
        <span className="font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
          {maskBRL(pt.totalBRL, isPrivate)}
        </span>
      </div>
      <div className="space-y-0.5 tabular-nums">
        {VARIABLE_INCOME_CLASSES.filter((cls) => pt[cls] > 0).map((cls) => (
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
        {pt.topContributors.length > 0 && (
          <div className="mt-1 border-t border-slate-100 pt-1 text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Clique para ver {pt.topContributors.length}{" "}
            {pt.topContributors.length === 1 ? "pagador" : "pagadores"}
          </div>
        )}
      </div>
    </div>
  );
}

interface DividendAgendaTabProps {
  data: DividendDashboardData;
  taxMode: DividendTaxMode;
}

export function DividendAgendaTab({ data, taxMode }: DividendAgendaTabProps) {
  const { isPrivate } = usePrivacy();
  const { theme } = useTheme();
  const chartPalette = THEME_DEFINITIONS[theme].chartPalette;
  const [matrixClassFilter, setMatrixClassFilter] = useState<
    VariableIncomeClassKey | "ALL"
  >("ALL");

  // Interactive month selection in the seasonality bar chart
  const [pinnedMonthKey, setPinnedMonthKey] = useState<string | null>(null);
  const seasonalityChartRef = useRef<HTMLDivElement | null>(null);
  const lastTouchScrubAtRef = useRef(0);

  // Interactive cell selection in the Jan-Dec payer matrix
  const [selectedMatrixCell, setSelectedMatrixCell] = useState<{
    assetId: string;
    monthIndex: number;
  } | null>(null);

  const seasonalityChartData = useMemo<SeasonalityChartRow[]>(() => {
    return data.seasonalityNext12Months.map((m) => {
      const byClass = taxMode === "NET" ? m.byClassNet : m.byClassGross;
      return {
        label: m.label,
        monthKey: m.monthKey,
        monthIndex: m.monthIndex,
        totalBRL: taxMode === "NET" ? m.estimatedNetBRL : m.estimatedGrossBRL,
        BR_STOCK: byClass.BR_STOCK,
        BR_FII: byClass.BR_FII,
        US_STOCK: byClass.US_STOCK,
        US_REIT: byClass.US_REIT,
        topContributors: m.topContributors.map((c) => ({
          ticker: c.ticker,
          assetClass: c.assetClass,
          valueBRL: taxMode === "NET" ? c.estimatedNetBRL : c.estimatedGrossBRL,
        })),
      };
    });
  }, [data.seasonalityNext12Months, taxMode]);

  const seasonalityAnnualTotal = useMemo(
    () => seasonalityChartData.reduce((sum, r) => sum + r.totalBRL, 0),
    [seasonalityChartData]
  );

  const selectedMonthIdx = useMemo(() => {
    if (!pinnedMonthKey) return -1;
    return seasonalityChartData.findIndex((r) => r.monthKey === pinnedMonthKey);
  }, [seasonalityChartData, pinnedMonthKey]);

  const selectedMonthRow =
    selectedMonthIdx >= 0 ? seasonalityChartData[selectedMonthIdx] : null;

  const handleBarChartClick = useCallback(
    (state: MouseHandlerDataParam, event: unknown) => {
      // Ignore synthetic click immediately after a touch-move scrub
      if (Date.now() - lastTouchScrubAtRef.current < 350) return;
      const idx = resolveIndexFromChartEvent(
        state,
        event,
        seasonalityChartData.length,
        "band",
        seasonalityChartRef.current
      );
      if (idx === null) return;
      const clickedKey = seasonalityChartData[idx].monthKey;
      setPinnedMonthKey((prev) => (prev === clickedKey ? null : clickedKey));
    },
    [seasonalityChartData]
  );

  const handleBarChartTouchMove = useCallback(
    (state: MouseHandlerDataParam, event: unknown) => {
      const idx = resolveIndexFromChartEvent(
        state,
        event,
        seasonalityChartData.length,
        "band",
        seasonalityChartRef.current
      );
      if (idx === null) return;
      lastTouchScrubAtRef.current = Date.now();
      setPinnedMonthKey(seasonalityChartData[idx].monthKey);
    },
    [seasonalityChartData]
  );

  const stepSelectedMonth = useCallback(
    (delta: -1 | 1) => {
      if (selectedMonthIdx < 0 || seasonalityChartData.length === 0) return;
      const nextIdx =
        (selectedMonthIdx + delta + seasonalityChartData.length) %
        seasonalityChartData.length;
      setPinnedMonthKey(seasonalityChartData[nextIdx].monthKey);
    },
    [selectedMonthIdx, seasonalityChartData]
  );

  const matrixAssets = useMemo(() => {
    return data.assetSummaries
      .filter((a) => a.quantity > 0 && a.seasonalityMonths.length > 0)
      .filter(
        (a) =>
          matrixClassFilter === "ALL" || a.assetClass === matrixClassFilter
      );
  }, [data.assetSummaries, matrixClassFilter]);

  const selectedMatrixInfo = useMemo(() => {
    if (!selectedMatrixCell) return null;
    const asset = matrixAssets.find(
      (a) => a.assetId === selectedMatrixCell.assetId
    );
    if (!asset) return null;
    const monthIndex = selectedMatrixCell.monthIndex;
    const estMonthBRL =
      taxMode === "NET"
        ? asset.seasonalityMonthlyNetBRL[monthIndex] ?? 0
        : asset.seasonalityMonthlyGrossBRL[monthIndex] ?? 0;
    const estAnnualBRL =
      taxMode === "NET"
        ? asset.estimatedAnnualNetBRL
        : asset.estimatedAnnualGrossBRL;
    return {
      asset,
      monthIndex,
      monthName: MONTH_NAMES_FULL[monthIndex] ?? "",
      estMonthBRL,
      estAnnualBRL,
    };
  }, [matrixAssets, selectedMatrixCell, taxMode]);

  const upcomingTotal =
    taxMode === "NET" ? data.kpis.upcomingNetBRL : data.kpis.upcomingGrossBRL;

  return (
    <div className="space-y-4">
      {/* Section 1: Provisioned / Announced Upcoming Payments */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Calendar className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>A Receber (Provisionados)</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Proventos já anunciados com pagamento futuro na B3
            </p>
          </div>
          {data.upcomingEvents.length > 0 && (
            <div className="shrink-0 text-right">
              <p className="font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                {maskBRL(upcomingTotal, isPrivate)}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                {data.upcomingEvents.length}{" "}
                {data.upcomingEvents.length === 1 ? "pagamento" : "pagamentos"}
              </p>
            </div>
          )}
        </div>

        {data.upcomingEvents.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-5 text-center dark:border-slate-800 dark:bg-slate-800/30">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Nenhum provento futuro provisionado encontrado agora.
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Assim que empresas ou FIIs anunciarem novas datas de pagamento na
              B3, elas aparecerão automaticamente aqui.
            </p>
          </div>
        ) : (
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {data.upcomingEvents.map((ev) => {
              const totalBRL = taxMode === "NET" ? ev.netBRL : ev.grossBRL;
              const totalNative =
                taxMode === "NET" ? ev.netNative : ev.grossNative;
              const isConfirmed = ev.status === "CONFIRMED";

              return (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: getAssetClassColor(
                            ev.assetClass,
                            theme
                          ),
                        }}
                      />
                      <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                        {ev.ticker}
                      </span>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {DIVIDEND_EVENT_TYPE_LABELS[ev.eventType]}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
                          isConfirmed
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                        )}
                      >
                        {isConfirmed ? (
                          <CheckCircle2 className="h-2.5 w-2.5" />
                        ) : (
                          <Clock className="h-2.5 w-2.5" />
                        )}
                        {isConfirmed ? "Confirmado" : "Data-Com aberta"}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      <span>
                        Pgto:{" "}
                        <strong className="font-medium text-slate-700 dark:text-slate-200">
                          {formatDateBR(ev.effectiveDate)}
                        </strong>
                      </span>
                      {ev.dataCom && (
                        <span>Data-Com: {formatDateBR(ev.dataCom)}</span>
                      )}
                      <span>
                        {maskQty(ev.eligibleQty, isPrivate, ev.assetClass)} ×{" "}
                        {formatCurrency(ev.amountPerShare, ev.currency)}
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                      {maskBRL(totalBRL, isPrivate)}
                    </p>
                    {ev.currency === "USD" && (
                      <p className="font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                        {maskCurrency(totalNative, "USD", isPrivate)}
                      </p>
                    )}
                    {ev.taxRate > 0 && taxMode === "NET" && (
                      <p className="text-[10px] text-slate-400 dark:text-slate-500">
                        -{Math.round(ev.taxRate * 100)}% IR
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Next-12-Months Seasonality Forecast BarChart (Interactive click/tap) */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Previsão de Sazonalidade (Próximos 12M)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Toque ou clique em um mês para ver o detalhe por classe e pagadores
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
              {maskBRL(seasonalityAnnualTotal, isPrivate)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              12M est.
            </p>
          </div>
        </div>

        {seasonalityAnnualTotal <= 0 ? (
          <p className="mt-4 text-center text-xs text-slate-500 dark:text-slate-400">
            Sem histórico suficiente para estimar sazonalidade mensal.
          </p>
        ) : (
          <>
            <div
              ref={seasonalityChartRef}
              style={{ touchAction: "pan-y" }}
              className="mt-3 h-56 w-full cursor-pointer select-none sm:h-64"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={seasonalityChartData}
                  margin={{ top: 6, right: 6, left: -12, bottom: 0 }}
                  onClick={handleBarChartClick}
                  onTouchMove={handleBarChartTouchMove}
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
                    content={
                      <SeasonalityTooltip isPrivate={isPrivate} theme={theme} />
                    }
                    cursor={{ fill: chartPalette.gridSoft, opacity: 0.45 }}
                  />
                  {VARIABLE_INCOME_CLASSES.map((cls) => {
                    const color = getAssetClassColor(cls, theme);
                    return (
                      <Bar
                        key={cls}
                        dataKey={cls}
                        stackId="seasonality"
                        fill={color}
                        radius={[0, 0, 0, 0]}
                        maxBarSize={28}
                      >
                        {seasonalityChartData.map((entry) => {
                          const isDimmed =
                            pinnedMonthKey !== null &&
                            entry.monthKey !== pinnedMonthKey;
                          return (
                            <Cell
                              key={entry.monthKey}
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
            </div>

            {/* Interactive Month Detail Panel (Mobile + Desktop) */}
            {selectedMonthRow ? (
              <div className="mt-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/25">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {MONTH_NAMES_FULL[selectedMonthRow.monthIndex]} (
                      {selectedMonthRow.label})
                    </span>
                    <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                      {maskBRL(selectedMonthRow.totalBRL, isPrivate)}
                    </span>
                    {seasonalityAnnualTotal > 0 && (
                      <span className="rounded-md bg-emerald-100/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 tabular-nums dark:bg-emerald-900/60 dark:text-emerald-200">
                        {formatPct(
                          (selectedMonthRow.totalBRL / seasonalityAnnualTotal) *
                            100,
                          1
                        )}{" "}
                        dos 12M
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => stepSelectedMonth(-1)}
                      aria-label="Mês anterior"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-slate-500 hover:bg-white/80 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stepSelectedMonth(1)}
                      aria-label="Próximo mês"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-slate-500 hover:bg-white/80 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPinnedMonthKey(null)}
                      aria-label="Limpar mês selecionado"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 hover:bg-white/80 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Per-class breakdown for selected month */}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {VARIABLE_INCOME_CLASSES.filter(
                    (cls) => selectedMonthRow[cls] > 0
                  ).map((cls) => (
                    <span
                      key={cls}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: getAssetClassColor(cls, theme),
                        }}
                      />
                      <span>{ASSET_CLASS_LABELS[cls]}:</span>
                      <strong className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {maskBRL(selectedMonthRow[cls], isPrivate)}
                      </strong>
                    </span>
                  ))}
                </div>

                {/* Expected paying assets for selected month */}
                {selectedMonthRow.topContributors.length > 0 && (
                  <div className="mt-2.5 border-t border-emerald-200/60 pt-2 dark:border-emerald-900/50">
                    <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Pagadores esperados neste mês (
                      {selectedMonthRow.topContributors.length})
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      {selectedMonthRow.topContributors.map((c) => (
                        <div
                          key={c.ticker}
                          className="flex items-center justify-between gap-1.5 rounded-lg bg-white/85 px-2 py-1 text-[11px] tabular-nums dark:bg-slate-900/80"
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: getAssetClassColor(
                                  c.assetClass,
                                  theme
                                ),
                              }}
                            />
                            <span className="truncate font-mono font-semibold text-slate-800 dark:text-slate-100">
                              {c.ticker}
                            </span>
                          </span>
                          <span className="shrink-0 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            {maskBRL(c.valueBRL, isPrivate)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {VARIABLE_INCOME_CLASSES.map((cls) => (
                    <span key={cls} className="inline-flex items-center gap-1">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: getAssetClassColor(cls, theme),
                        }}
                      />
                      {ASSET_CLASS_LABELS[cls]}
                    </span>
                  ))}
                </div>
                <span className="text-[10px] text-slate-400 dark:text-slate-500">
                  Toque ou clique em uma barra para detalhar
                </span>
              </div>
            )}
          </>
        )}
      </section>

      {/* Section 3: Interactive Jan-Dec Seasonality Matrix by Asset */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Mapa de Meses Pagadores
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Toque em qualquer quadrado para ver a média estimada daquele mês
            </p>
          </div>

          <select
            aria-label="Filtrar classe no mapa de sazonalidade"
            value={matrixClassFilter}
            onChange={(e) => {
              setMatrixClassFilter(
                e.target.value as VariableIncomeClassKey | "ALL"
              );
              setSelectedMatrixCell(null);
            }}
            className="h-8 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-base sm:text-sm font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="ALL">Todas</option>
            {VARIABLE_INCOME_CLASSES.map((cls) => (
              <option key={cls} value={cls}>
                {ASSET_CLASS_LABELS[cls]}
              </option>
            ))}
          </select>
        </div>

        {/* Selected Matrix Cell Detail Strip */}
        {selectedMatrixInfo && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-brand-200/80 bg-brand-50/40 px-3 py-2 text-xs tabular-nums dark:border-brand-800/60 dark:bg-brand-950/30">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: getAssetClassColor(
                      selectedMatrixInfo.asset.assetClass,
                      theme
                    ),
                  }}
                />
                <span className="font-mono">
                  {selectedMatrixInfo.asset.ticker}
                </span>
                <span className="text-slate-400">·</span>
                <span>{selectedMatrixInfo.monthName}</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                Média est. no mês:{" "}
                <strong className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  {maskBRL(selectedMatrixInfo.estMonthBRL, isPrivate)}
                </strong>{" "}
                · Anual est.:{" "}
                <strong className="font-mono">
                  {maskBRL(selectedMatrixInfo.estAnnualBRL, isPrivate)}
                </strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedMatrixCell(null)}
              aria-label="Fechar detalhe do mês"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/80 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {matrixAssets.length === 0 ? (
          <p className="mt-4 text-center text-xs text-slate-500 dark:text-slate-400">
            Nenhum ativo em carteira com histórico de pagamentos neste filtro.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {/* Month letters header */}
            <div className="grid grid-cols-[minmax(82px,1fr)_repeat(12,minmax(0,1fr))] items-center gap-1 border-b border-slate-100 pb-1.5 text-center text-[10px] font-semibold text-slate-400 dark:border-slate-800 dark:text-slate-500">
              <span className="text-left">Ativo</span>
              {MONTH_LETTERS.map((letter, idx) => (
                <span key={idx}>{letter}</span>
              ))}
            </div>

            <div className="divide-y divide-slate-100/80 dark:divide-slate-800/70">
              {matrixAssets.map((asset) => {
                const activeSet = new Set(asset.seasonalityMonths);
                const color = getAssetClassColor(asset.assetClass, theme);
                return (
                  <div
                    key={asset.assetId}
                    className="grid grid-cols-[minmax(82px,1fr)_repeat(12,minmax(0,1fr))] items-center gap-1 py-1.5"
                  >
                    <div className="min-w-0 pr-1">
                      <p className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {asset.ticker}
                      </p>
                      <p className="truncate text-[10px] text-slate-400 dark:text-slate-500">
                        {DIVIDEND_CADENCE_LABELS[asset.cadence]}
                      </p>
                    </div>
                    {MONTH_LETTERS.map((_, mIdx) => {
                      const pays = activeSet.has(mIdx);
                      const isSelected =
                        selectedMatrixCell?.assetId === asset.assetId &&
                        selectedMatrixCell?.monthIndex === mIdx;
                      return (
                        <div
                          key={mIdx}
                          className="flex items-center justify-center"
                        >
                          {pays ? (
                            <button
                              type="button"
                              aria-label={`${asset.ticker} em ${MONTH_NAMES_FULL[mIdx]}`}
                              onClick={() =>
                                setSelectedMatrixCell((prev) =>
                                  prev?.assetId === asset.assetId &&
                                  prev?.monthIndex === mIdx
                                    ? null
                                    : { assetId: asset.assetId, monthIndex: mIdx }
                                )
                              }
                              className={cn(
                                "flex h-5 w-5 items-center justify-center rounded-md transition-transform active:scale-95",
                                isSelected &&
                                  "ring-2 ring-brand-500 ring-offset-1 dark:ring-offset-slate-900"
                              )}
                            >
                              <span
                                className="h-3 w-3 rounded-sm sm:h-3.5 sm:w-3.5"
                                style={{ backgroundColor: color }}
                              />
                            </button>
                          ) : (
                            <span className="h-3 w-3 rounded-sm bg-slate-100 sm:h-3.5 sm:w-3.5 dark:bg-slate-800/80" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <p className="mt-3 flex items-start gap-1.5 text-[11px] text-slate-400 dark:text-slate-500">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Sazonalidade é uma referência histórica — empresas podem alterar
            datas e valores de distribuição a qualquer momento.
          </span>
        </p>
      </section>
    </div>
  );
}
