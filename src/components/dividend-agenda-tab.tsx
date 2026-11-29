"use client";

import { useMemo, useState } from "react";
import { Calendar, CheckCircle2, Clock, Info } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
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
  formatBRL,
  formatCurrency,
  formatQty,
  getAssetClassColor,
} from "@/lib/domain/types";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import { MASKED_COMPACT, maskBRL, maskCurrency } from "@/lib/privacy";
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
            Principais:{" "}
            {pt.topContributors
              .slice(0, 3)
              .map((c) => c.ticker)
              .join(", ")}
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

  const seasonalityChartData = useMemo<SeasonalityChartRow[]>(() => {
    return data.seasonalityNext12Months.map((m) => {
      const byClass = taxMode === "NET" ? m.byClassNet : m.byClassGross;
      return {
        label: m.label,
        monthKey: m.monthKey,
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

  const matrixAssets = useMemo(() => {
    return data.assetSummaries
      .filter((a) => a.quantity > 0 && a.seasonalityMonths.length > 0)
      .filter(
        (a) =>
          matrixClassFilter === "ALL" || a.assetClass === matrixClassFilter
      );
  }, [data.assetSummaries, matrixClassFilter]);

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
                        {formatQty(ev.eligibleQty, ev.assetClass)} ×{" "}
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

      {/* Section 2: Next-12-Months Seasonality Forecast BarChart */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Previsão de Sazonalidade (Próximos 12M)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Estimativa mês a mês pelo histórico de pagamentos × posição atual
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
          <div className="mt-4 h-56 w-full sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={seasonalityChartData}
                margin={{ top: 6, right: 6, left: -12, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={chartPalette.grid}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: chartPalette.axisTick }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: chartPalette.axisTick }}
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
                {VARIABLE_INCOME_CLASSES.map((cls) => (
                  <Bar
                    key={cls}
                    dataKey={cls}
                    stackId="seasonality"
                    fill={getAssetClassColor(cls, theme)}
                    radius={[0, 0, 0, 0]}
                    maxBarSize={28}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
          {VARIABLE_INCOME_CLASSES.map((cls) => (
            <span key={cls} className="inline-flex items-center gap-1">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: getAssetClassColor(cls, theme) }}
              />
              {ASSET_CLASS_LABELS[cls]}
            </span>
          ))}
        </div>
      </section>

      {/* Section 3: Compact Jan-Dec Seasonality Matrix by Asset */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Mapa de Meses Pagadores
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Meses em que cada ativo em carteira pagou nos últimos 24 meses
            </p>
          </div>

          <select
            aria-label="Filtrar classe no mapa de sazonalidade"
            value={matrixClassFilter}
            onChange={(e) =>
              setMatrixClassFilter(
                e.target.value as VariableIncomeClassKey | "ALL"
              )
            }
            className="h-8 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="ALL">Todas</option>
            {VARIABLE_INCOME_CLASSES.map((cls) => (
              <option key={cls} value={cls}>
                {ASSET_CLASS_LABELS[cls]}
              </option>
            ))}
          </select>
        </div>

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
                      const estVal =
                        taxMode === "NET"
                          ? asset.seasonalityMonthlyNetBRL[mIdx]
                          : asset.seasonalityMonthlyGrossBRL[mIdx];
                      return (
                        <div
                          key={mIdx}
                          title={
                            pays
                              ? `${asset.ticker}: média est. ${
                                  isPrivate ? "•••" : formatBRL(estVal)
                                }`
                              : `${asset.ticker}: sem pagamento recorrente`
                          }
                          className="flex items-center justify-center"
                        >
                          <span
                            className={cn(
                              "h-3 w-3 rounded-sm transition-transform sm:h-3.5 sm:w-3.5",
                              pays
                                ? "opacity-90"
                                : "bg-slate-100 dark:bg-slate-800/80"
                            )}
                            style={pays ? { backgroundColor: color } : undefined}
                          />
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
