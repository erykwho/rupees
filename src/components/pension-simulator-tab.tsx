"use client";

import { useMemo, useState } from "react";
import { Coins, Percent, Sparkles, TrendingUp } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  PensionPlanTypeKey,
  PensionTaxRegimeKey,
} from "@/lib/domain/pension";
import {
  computePensionProjection,
  type PensionProjectionYearPoint,
} from "@/lib/domain/pension-projection";
import { formatPct } from "@/lib/domain/types";
import { CompactKpiStrip } from "@/components/compact-kpi-strip";
import { PrivacyMaskedField } from "@/components/privacy-masked-field";
import { useTheme } from "@/components/theme-provider";
import {
  ZoomableChartContainer,
  useChartZoom,
} from "@/components/zoomable-chart";
import { MASKED_COMPACT, maskBRL } from "@/lib/privacy";
import { getThemeDefinition } from "@/lib/themes";
import { cn } from "@/lib/utils";

const getSimRangeLabel = (pt: PensionProjectionYearPoint) =>
  String(pt.calendarYear);

interface PensionSimulatorTabProps {
  initialBalanceBRL: number;
  initialCostBasisBRL: number;
  defaultEmployeeMonthlyBRL: number;
  defaultEmployerMonthlyBRL: number;
  defaultIpcaPct: number;
  defaultPlanType: PensionPlanTypeKey;
  defaultTaxRegime: PensionTaxRegimeKey;
  isPrivate: boolean;
}

const HORIZON_PRESETS = [5, 10, 15, 20, 25, 30] as const;

function formatCompactBRL(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}R$ ${(abs / 1_000).toFixed(0)}k`;
  return `${sign}R$ ${abs.toFixed(0)}`;
}

function SimulatorTooltip({
  active,
  payload,
  isPrivate,
  valueBasis,
}: {
  active?: boolean;
  payload?: Array<{ payload: PensionProjectionYearPoint }>;
  isPrivate: boolean;
  valueBasis: "REAL" | "NOMINAL";
}) {
  if (!active || !payload?.length) return null;
  const pt = payload[0].payload;
  const gross =
    valueBasis === "REAL" ? pt.realGrossBalanceBRL : pt.nominalGrossBalanceBRL;
  const net =
    valueBasis === "REAL" ? pt.realNetBalanceBRL : pt.nominalNetBalanceBRL;
  const contributed =
    valueBasis === "REAL"
      ? pt.realEmployeeContributedBRL + pt.realEmployerContributedBRL
      : pt.nominalEmployeeContributedBRL + pt.nominalEmployerContributedBRL;

  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-xs shadow-lg backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <p className="font-bold text-slate-900 dark:text-slate-100">
        {pt.calendarYear} ({pt.label})
      </p>
      <div className="mt-1.5 space-y-1 font-mono text-[11px] tabular-nums">
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">
            Líquido est.:
          </span>
          <span className="font-bold text-pension-700 dark:text-pension-400">
            {maskBRL(net, isPrivate)}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Bruto:</span>
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            {maskBRL(gross, isPrivate)}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Aportado:</span>
          <span className="text-slate-600 dark:text-slate-300">
            {maskBRL(contributed, isPrivate)}
          </span>
        </div>
        <div className="flex justify-between gap-4 border-t border-slate-100 pt-1 dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">IR efetivo:</span>
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            {formatPct(pt.effectiveIrRatePct, 1)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function PensionSimulatorTab({
  initialBalanceBRL,
  initialCostBasisBRL,
  defaultEmployeeMonthlyBRL,
  defaultEmployerMonthlyBRL,
  defaultIpcaPct,
  defaultPlanType,
  defaultTaxRegime,
  isPrivate,
}: PensionSimulatorTabProps) {
  const { theme } = useTheme();
  const themeCfg = getThemeDefinition(theme);

  const [initialBalance, setInitialBalance] = useState(
    Math.round(initialBalanceBRL)
  );
  const [monthlyEmployee, setMonthlyEmployee] = useState(
    Math.round(defaultEmployeeMonthlyBRL)
  );
  const [monthlyEmployer, setMonthlyEmployer] = useState(
    Math.round(defaultEmployerMonthlyBRL)
  );
  const [annualReturnPct, setAnnualReturnPct] = useState(10.5);
  const [annualInflationPct, setAnnualInflationPct] = useState(
    Number(defaultIpcaPct.toFixed(1)) || 4.5
  );
  const [horizonYears, setHorizonYears] = useState(20);
  const [planType, setPlanType] = useState<PensionPlanTypeKey>(defaultPlanType);
  const [taxRegime, setTaxRegime] =
    useState<PensionTaxRegimeKey>(defaultTaxRegime);
  const [adjustForInflation, setAdjustForInflation] = useState(true);
  const [valueBasis, setValueBasis] = useState<"REAL" | "NOMINAL">("REAL");

  const result = useMemo(
    () =>
      computePensionProjection({
        initialBalanceBRL: initialBalance,
        initialCostBasisBRL:
          initialBalance === Math.round(initialBalanceBRL)
            ? initialCostBasisBRL
            : initialBalance,
        monthlyEmployeeContributionBRL: monthlyEmployee,
        monthlyEmployerContributionBRL: monthlyEmployer,
        annualReturnPct,
        annualInflationPct,
        horizonYears,
        planType,
        taxRegime,
        adjustContributionsForInflation: adjustForInflation,
      }),
    [
      initialBalance,
      initialBalanceBRL,
      initialCostBasisBRL,
      monthlyEmployee,
      monthlyEmployer,
      annualReturnPct,
      annualInflationPct,
      horizonYears,
      planType,
      taxRegime,
      adjustForInflation,
    ]
  );

  const { summary, points } = result;
  const simZoom = useChartZoom(points, {
    resetKey: `${horizonYears}-${valueBasis}`,
    getRangeLabel: getSimRangeLabel,
  });
  const totalRealComposition = Math.max(
    1,
    summary.totalEmployeeRealBRL +
      summary.totalEmployerRealBRL +
      Math.max(0, summary.totalInterestRealBRL)
  );
  const employeeSharePct =
    (summary.totalEmployeeRealBRL / totalRealComposition) * 100;
  const employerSharePct =
    (summary.totalEmployerRealBRL / totalRealComposition) * 100;
  const interestSharePct = Math.max(
    0,
    100 - employeeSharePct - employerSharePct
  );

  const pocketMultiple =
    summary.totalEmployeeRealBRL > 0
      ? summary.finalRealNetBRL / summary.totalEmployeeRealBRL
      : 0;

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <CompactKpiStrip
        columns={4}
        items={[
          {
            id: "final-net",
            label:
              valueBasis === "REAL"
                ? "Líquido Est. (hoje)"
                : "Líquido Est. (nominal)",
            value: maskBRL(
              valueBasis === "REAL"
                ? summary.finalRealNetBRL
                : summary.finalNominalNetBRL,
              isPrivate
            ),
            copyValue:
              valueBasis === "REAL"
                ? summary.finalRealNetBRL
                : summary.finalNominalNetBRL,
            icon: <Sparkles className="h-3.5 w-3.5 text-pension-600 dark:text-pension-400" />,
            subtext: `Bruto: ${maskBRL(
              valueBasis === "REAL"
                ? summary.finalRealGrossBRL
                : summary.finalNominalGrossBRL,
              isPrivate
            )}`,
            valueClassName: "text-emerald-700 dark:text-emerald-400",
            highlighted: true,
          },
          {
            id: "monthly-income",
            label: "Renda Mensal (4% a.a.)",
            value: maskBRL(
              valueBasis === "REAL"
                ? summary.estimatedMonthlyNetIncomeRealBRL
                : summary.estimatedMonthlyNetIncomeNominalBRL,
              isPrivate
            ),
            copyValue:
              valueBasis === "REAL"
                ? summary.estimatedMonthlyNetIncomeRealBRL
                : summary.estimatedMonthlyNetIncomeNominalBRL,
            icon: <Coins className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />,
            subtext:
              valueBasis === "REAL"
                ? "Poder de compra hoje"
                : "Em valores futuros",
          },
          {
            id: "effective-ir",
            label: "IR Efetivo no Resgate",
            value: formatPct(summary.finalEffectiveIrRatePct, 1),
            icon: <Percent className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />,
            subtext: `${planType} · ${taxRegime === "REGRESSIVE" ? "Regressivo" : "Progressivo"}`,
          },
          {
            id: "pocket-mult",
            label: "Retorno sobre seu bolso",
            value: `${pocketMultiple.toFixed(1)}x`,
            icon: <TrendingUp className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />,
            subtext: `Juro real ${formatPct(summary.realAnnualReturnPct, 1)} a.a.`,
          },
        ]}
      />

      {/* Parameters Card */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Parâmetros da Simulação
          </h2>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 text-[11px] font-semibold dark:border-slate-800 dark:bg-slate-950">
            {(
              [
                { value: "REAL", label: "Poder de compra (hoje)" },
                { value: "NOMINAL", label: "Nominal" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setValueBasis(opt.value)}
                className={cn(
                  "rounded-lg px-2.5 py-1 transition-colors",
                  valueBasis === opt.value
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-500 dark:text-slate-400"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Saldo inicial (R$)
            </label>
            <PrivacyMaskedField
              isPrivate={isPrivate}
              label="Saldo inicial (R$)"
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <input
                type="number"
                min={0}
                step={1000}
                value={initialBalance}
                onChange={(e) =>
                  setInitialBalance(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-base sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </PrivacyMaskedField>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Seu aporte / mês (R$)
            </label>
            <PrivacyMaskedField
              isPrivate={isPrivate}
              label="Seu aporte / mês (R$)"
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <input
                type="number"
                min={0}
                step={100}
                value={monthlyEmployee}
                onChange={(e) =>
                  setMonthlyEmployee(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-base sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </PrivacyMaskedField>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Match empresa / mês (R$)
            </label>
            <PrivacyMaskedField
              isPrivate={isPrivate}
              label="Match empresa / mês (R$)"
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <input
                type="number"
                min={0}
                step={100}
                value={monthlyEmployer}
                onChange={(e) =>
                  setMonthlyEmployer(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-base sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </PrivacyMaskedField>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Retorno anual (% a.a.)
            </label>
            <input
              type="number"
              step={0.5}
              min={0}
              max={30}
              value={annualReturnPct}
              onChange={(e) => setAnnualReturnPct(Number(e.target.value) || 0)}
              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-base sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Inflação IPCA (% a.a.)
            </label>
            <input
              type="number"
              step={0.1}
              min={0}
              max={20}
              value={annualInflationPct}
              onChange={(e) => setAnnualInflationPct(Number(e.target.value) || 0)}
              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-base sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Horizon + Tax selectors */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Horizonte:
            </span>
            {HORIZON_PRESETS.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setHorizonYears(yr)}
                className={cn(
                  "rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition-colors",
                  horizonYears === yr
                    ? "bg-brand-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                )}
              >
                {yr}a
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Modalidade"
              value={planType}
              onChange={(e) => setPlanType(e.target.value as PensionPlanTypeKey)}
              className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-base sm:text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="PGBL">PGBL</option>
              <option value="VGBL">VGBL</option>
            </select>

            <select
              aria-label="Regime tributário"
              value={taxRegime}
              onChange={(e) =>
                setTaxRegime(e.target.value as PensionTaxRegimeKey)
              }
              className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-base sm:text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="REGRESSIVE">Regressivo (35%→10%)</option>
              <option value="PROGRESSIVE">Progressivo (15% ref.)</option>
            </select>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={adjustForInflation}
                onChange={(e) => setAdjustForInflation(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-brand-600"
              />
              Corrigir aportes pelo IPCA
            </label>
          </div>
        </div>
      </div>

      {/* Projection Chart */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Curva de Acumulação ({horizonYears} anos)
          </h2>
          <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: themeCfg.chartPalette.pension }}
              />
              Líquido est.
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: themeCfg.chartPalette.positive }}
              />
              Bruto
            </span>
          </div>
        </div>

        <ZoomableChartContainer
          containerRef={simZoom.containerRef}
          isZoomed={simZoom.isZoomed}
          isInteracting={simZoom.isInteracting}
          rangeLabel={simZoom.rangeLabel}
          onResetZoom={simZoom.resetZoom}
          mobileReadout={
            points.length > 0 ? (
              <div className="mb-2 flex items-center justify-between rounded-xl border border-slate-200/70 bg-slate-50/70 px-3 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-800/40">
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                  {points[points.length - 1].calendarYear}
                </span>
                <span className="font-mono font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  Líq.{" "}
                  {maskBRL(
                    valueBasis === "REAL"
                      ? points[points.length - 1].realNetBalanceBRL
                      : points[points.length - 1].nominalNetBalanceBRL,
                    isPrivate
                  )}
                </span>
              </div>
            ) : null
          }
          className="h-64 w-full sm:h-72"
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={simZoom.visibleData}
              margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
            >
              <defs>
                <linearGradient id="penSimNetGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="5%"
                    stopColor={themeCfg.chartPalette.pension}
                    stopOpacity={0.28}
                  />
                  <stop
                    offset="95%"
                    stopColor={themeCfg.chartPalette.pension}
                    stopOpacity={0.02}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke={themeCfg.chartPalette.grid}
                vertical={false}
              />
              <XAxis
                dataKey="calendarYear"
                tick={{ fontSize: 11, fill: themeCfg.chartPalette.axisTick }}
                tickLine={false}
                axisLine={{ stroke: themeCfg.chartPalette.grid }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: themeCfg.chartPalette.axisTick }}
                tickLine={false}
                axisLine={false}
                width={66}
                tickFormatter={(val: number) =>
                  isPrivate ? MASKED_COMPACT : formatCompactBRL(val)
                }
              />
              <Tooltip
                content={
                  <SimulatorTooltip
                    isPrivate={isPrivate}
                    valueBasis={valueBasis}
                  />
                }
              />
              <Area
                type="monotone"
                dataKey={
                  valueBasis === "REAL"
                    ? "realGrossBalanceBRL"
                    : "nominalGrossBalanceBRL"
                }
                name="Patrimônio Bruto"
                stroke={themeCfg.chartPalette.positive}
                strokeWidth={1.6}
                strokeDasharray="4 4"
                fill="none"
                dot={false}
              />
              <Area
                type="monotone"
                dataKey={
                  valueBasis === "REAL"
                    ? "realNetBalanceBRL"
                    : "nominalNetBalanceBRL"
                }
                name="Patrimônio Líquido"
                stroke={themeCfg.chartPalette.pension}
                strokeWidth={2.4}
                fill="url(#penSimNetGrad)"
                dot={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </ZoomableChartContainer>

        {/* Composition Bar */}
        <div className="mt-4 border-t border-slate-100 pt-3.5 dark:border-slate-800">
          <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            Origem do Patrimônio Bruto (em valores de hoje)
          </p>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full bg-brand-600"
              style={{ width: `${employeeSharePct}%` }}
              title={`Seu bolso: ${formatPct(employeeSharePct, 1)}`}
            />
            <div
              className="h-full bg-emerald-500"
              style={{ width: `${employerSharePct}%` }}
              title={`Match empresa: ${formatPct(employerSharePct, 1)}`}
            />
            <div
              className="h-full bg-pension-500"
              style={{ width: `${interestSharePct}%` }}
              title={`Juros compostos: ${formatPct(interestSharePct, 1)}`}
            />
          </div>
          <div className="mt-2 grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-3">
            <div className="flex items-center justify-between gap-2 sm:justify-start">
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-xs bg-brand-600" />
                Seu bolso ({formatPct(employeeSharePct, 0)})
              </span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                {maskBRL(summary.totalEmployeeRealBRL, isPrivate)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 sm:justify-start">
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                Match empresa ({formatPct(employerSharePct, 0)})
              </span>
              <span className="font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                {maskBRL(summary.totalEmployerRealBRL, isPrivate)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 sm:justify-start">
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-xs bg-pension-500" />
                Juros compostos ({formatPct(interestSharePct, 0)})
              </span>
              <span className="font-mono font-semibold text-pension-700 tabular-nums dark:text-pension-400">
                {maskBRL(Math.max(0, summary.totalInterestRealBRL), isPrivate)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
