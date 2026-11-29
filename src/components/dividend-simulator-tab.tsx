"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Coins,
  Flag,
  Loader2,
  RotateCcw,
  Sparkles,
  Target,
  Trash2,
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
import {
  type DividendProjectionPoint,
  computeDividendProjection,
} from "@/lib/domain/dividend-projection";
import type { DividendDashboardData, DividendTaxMode } from "@/lib/domain/dividends";
import { formatPct } from "@/lib/domain/types";
import { CompactKpiStrip } from "@/components/compact-kpi-strip";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import { MASKED_COMPACT, maskBRL } from "@/lib/privacy";
import { THEME_DEFINITIONS } from "@/lib/themes";
import { cn } from "@/lib/utils";

type DisplayBasis = "REAL" | "NOMINAL";

const HORIZON_PRESETS = [5, 10, 15, 20, 30];
const YIELD_PRESETS = [6, 8, 10];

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

function formatDecimalBR(value: number, decimals = 2): string {
  return value.toFixed(decimals).replace(".", ",");
}

function parseLocaleNumber(raw: string, fallback = 0): number {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return fallback;
  const normalized =
    cleaned.includes(",") && cleaned.includes(".")
      ? cleaned.replace(/\./g, "").replace(",", ".")
      : cleaned.replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function SimulatorTooltip({
  active,
  payload,
  displayBasis,
  isPrivate,
}: {
  active?: boolean;
  payload?: Array<{ payload?: DividendProjectionPoint }>;
  displayBasis: DisplayBasis;
  isPrivate: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const monthlyIncome =
    displayBasis === "REAL"
      ? pt.realMonthlyIncomeBRL
      : pt.nominalMonthlyIncomeBRL;
  const patrimony =
    displayBasis === "REAL" ? pt.realPatrimonyBRL : pt.nominalPatrimonyBRL;
  const reinvested =
    displayBasis === "REAL"
      ? pt.cumulativeReinvestedRealBRL
      : pt.cumulativeReinvestedNominalBRL;

  return (
    <div className="pointer-events-none hidden min-w-[190px] max-w-[240px] rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-2 text-[11px] shadow-md backdrop-blur-xs sm:block dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-1.5 border-b border-slate-100 pb-1 font-semibold text-slate-800 dark:border-slate-800 dark:text-slate-100">
        {pt.tooltipLabel}
      </div>
      <div className="space-y-1 tabular-nums">
        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-500 dark:text-slate-400">Renda/mês</span>
          <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
            {maskBRL(monthlyIncome, isPrivate)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-500 dark:text-slate-400">Patrimônio RV</span>
          <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
            {maskBRL(patrimony, isPrivate)}
          </span>
        </div>
        {reinvested > 0 && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-500 dark:text-slate-400">
              Proventos reinvest.
            </span>
            <span className="font-mono font-medium text-brand-600 dark:text-brand-400">
              {maskBRL(reinvested, isPrivate)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

interface DividendSimulatorTabProps {
  data: DividendDashboardData;
  taxMode: DividendTaxMode;
  savedGoalBRL: number | null;
  onGoalSaved: (nextGoalBRL: number | null) => void;
}

export function DividendSimulatorTab({
  data,
  taxMode,
  savedGoalBRL,
  onGoalSaved,
}: DividendSimulatorTabProps) {
  const router = useRouter();
  const { isPrivate } = usePrivacy();
  const { theme } = useTheme();
  const chartPalette = THEME_DEFINITIONS[theme].chartPalette;

  const defaultYield = useMemo(() => {
    const raw =
      taxMode === "NET" ? data.kpis.dy12mNetPct : data.kpis.dy12mGrossPct;
    return raw > 0.5 ? raw : 8;
  }, [data.kpis.dy12mGrossPct, data.kpis.dy12mNetPct, taxMode]);

  const defaultContribution = useMemo(() => {
    return (
      data.rvMonthlyContributionAverages[6] ||
      data.rvMonthlyContributionAverages[12] ||
      data.rvMonthlyContributionAverages[3] ||
      1000
    );
  }, [data.rvMonthlyContributionAverages]);

  const [goalInput, setGoalInput] = useState<string>(
    savedGoalBRL !== null ? formatDecimalBR(savedGoalBRL, 0) : "3000"
  );
  const [contributionInput, setContributionInput] = useState<string>(
    formatDecimalBR(defaultContribution, 0)
  );
  const [yieldInput, setYieldInput] = useState<string>(
    formatDecimalBR(defaultYield, 2)
  );
  const [priceGrowthInput, setPriceGrowthInput] = useState<string>("5,0");
  const [inflationInput, setInflationInput] = useState<string>(
    formatDecimalBR(data.ipcaAnnualPct, 2)
  );
  const [horizonYears, setHorizonYears] = useState<number>(15);
  const [reinvestDividends, setReinvestDividends] = useState<boolean>(true);
  const [adjustContributionForInflation, setAdjustContributionForInflation] =
    useState<boolean>(true);
  const [displayBasis, setDisplayBasis] = useState<DisplayBasis>("REAL");

  const [savingGoal, setSavingGoal] = useState(false);
  const [goalFeedback, setGoalFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const parsedGoal = useMemo(() => {
    const n = parseLocaleNumber(goalInput, 0);
    return n > 0 ? n : null;
  }, [goalInput]);

  const projection = useMemo(
    () =>
      computeDividendProjection({
        initialRvValueBRL: data.kpis.rvMarketValueBRL,
        monthlyContributionBRL: Math.max(
          0,
          parseLocaleNumber(contributionInput, 0)
        ),
        annualDividendYieldPct: Math.max(
          0,
          parseLocaleNumber(yieldInput, defaultYield)
        ),
        annualPriceGrowthPct: parseLocaleNumber(priceGrowthInput, 5),
        annualInflationPct: Math.max(
          0,
          parseLocaleNumber(inflationInput, data.ipcaAnnualPct)
        ),
        horizonYears,
        reinvestDividends,
        adjustContributionForInflation,
        monthlyGoalBRL: parsedGoal,
        startDateISO: data.asOfDate,
      }),
    [
      data.kpis.rvMarketValueBRL,
      data.ipcaAnnualPct,
      data.asOfDate,
      contributionInput,
      yieldInput,
      defaultYield,
      priceGrowthInput,
      inflationInput,
      horizonYears,
      reinvestDividends,
      adjustContributionForInflation,
      parsedGoal,
    ]
  );

  const milestones =
    displayBasis === "REAL"
      ? projection.milestonesReal
      : projection.milestonesNominal;
  const goal100 = milestones.find((m) => m.pctOfGoal === 100) ?? null;

  async function persistGoal(value: number | null) {
    setSavingGoal(true);
    setGoalFeedback(null);
    try {
      const res = await fetch("/api/preferences/dividend-goal", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dividendMonthlyGoalBRL: value }),
      });
      const json = (await res.json()) as {
        dividendMonthlyGoalBRL?: number | null;
        error?: string;
      };
      if (!res.ok) {
        setGoalFeedback({
          type: "error",
          text: json.error || "Não foi possível salvar a meta.",
        });
        return;
      }
      const next = json.dividendMonthlyGoalBRL ?? null;
      onGoalSaved(next);
      if (next === null) {
        setGoalInput("");
        setGoalFeedback({ type: "success", text: "Meta removida do perfil." });
      } else {
        setGoalInput(formatDecimalBR(next, 0));
        setGoalFeedback({
          type: "success",
          text: "Meta salva no seu perfil e sincronizada com a Home.",
        });
      }
      router.refresh();
    } catch {
      setGoalFeedback({
        type: "error",
        text: "Erro de conexão ao salvar meta.",
      });
    } finally {
      setSavingGoal(false);
    }
  }

  function handleReset() {
    setContributionInput(formatDecimalBR(defaultContribution, 0));
    setYieldInput(formatDecimalBR(defaultYield, 2));
    setPriceGrowthInput("5,0");
    setInflationInput(formatDecimalBR(data.ipcaAnnualPct, 2));
    setHorizonYears(15);
    setReinvestDividends(true);
    setAdjustContributionForInflation(true);
    setDisplayBasis("REAL");
  }

  const finalMonthly =
    displayBasis === "REAL"
      ? projection.finalMonthlyIncomeRealBRL
      : projection.finalMonthlyIncomeNominalBRL;
  const finalPatrimony =
    displayBasis === "REAL"
      ? projection.finalPatrimonyRealBRL
      : projection.finalPatrimonyNominalBRL;

  return (
    <div className="space-y-4">
      {/* Persisted Monthly Passive Income Goal Card */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Target className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />
              <span>Meta de Renda Passiva Mensal</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Salve sua meta para acompanhar o progresso no topo de Proventos e
              no widget da Home.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-40">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">
                R$
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label="Meta mensal de proventos em reais"
                value={goalInput}
                onChange={(e) => {
                  setGoalInput(e.target.value);
                  setGoalFeedback(null);
                }}
                placeholder="Ex.: 5000"
                className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <button
              type="button"
              disabled={savingGoal || parsedGoal === null}
              onClick={() => persistGoal(parsedGoal)}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700 disabled:opacity-50"
            >
              {savingGoal ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>Salvar meta</span>
            </button>

            {savedGoalBRL !== null && (
              <button
                type="button"
                disabled={savingGoal}
                onClick={() => persistGoal(null)}
                title="Remover meta salva"
                aria-label="Remover meta salva"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:border-rose-900/60 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {goalFeedback && (
          <p
            className={cn(
              "mt-2 text-xs font-medium",
              goalFeedback.type === "success"
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            )}
          >
            {goalFeedback.text}
          </p>
        )}
      </section>

      {/* KPI Summary Strip */}
      <CompactKpiStrip
        columns={4}
        items={[
          {
            id: "sim-final-income",
            label: `Renda/mês (${horizonYears}A)`,
            value: maskBRL(finalMonthly, isPrivate),
            icon: (
              <Coins className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            ),
            highlighted: true,
            valueClassName: "text-emerald-700 dark:text-emerald-400",
            subtext:
              displayBasis === "REAL" ? "Poder de compra hoje" : "Valor nominal",
          },
          {
            id: "sim-patrimony",
            label: `Patrimônio RV (${horizonYears}A)`,
            value: maskBRL(finalPatrimony, isPrivate),
            icon: (
              <Sparkles className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
            ),
            subtext: `Início: ${maskBRL(data.kpis.rvMarketValueBRL, isPrivate)}`,
          },
          {
            id: "sim-required",
            label: "Patrimônio p/ Meta",
            value:
              projection.requiredPatrimonyForGoalBRL !== null
                ? maskBRL(projection.requiredPatrimonyForGoalBRL, isPrivate)
                : "—",
            icon: <Target className="h-3.5 w-3.5 text-slate-400" />,
            subtext:
              parsedGoal !== null
                ? `Meta: ${maskBRL(parsedGoal, isPrivate)}/mês`
                : "Defina uma meta acima",
          },
          {
            id: "sim-time-to-goal",
            label: "Tempo até 100%",
            value: goal100
              ? goal100.reachedNow
                ? "Já atingida"
                : goal100.year !== null
                  ? `${goal100.year.toLocaleString("pt-BR", {
                      maximumFractionDigits: 1,
                    })} anos`
                  : `> ${horizonYears} anos`
              : "—",
            icon: <Flag className="h-3.5 w-3.5 text-amber-500" />,
            subtext: goal100?.dateLabel
              ? goal100.reachedNow
                ? "Meta alcançada hoje"
                : `Prev.: ${goal100.dateLabel}`
              : parsedGoal !== null
                ? "Aumente prazo ou aporte"
                : null,
          },
        ]}
      />

      {/* Parameters Panel */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Parâmetros da Simulação
          </h3>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <RotateCcw className="h-3 w-3" />
            Padrão da carteira
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {/* Monthly contribution */}
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Aporte mensal RV (R$)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={contributionInput}
              onChange={(e) => setContributionInput(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <div className="mt-1 flex gap-1">
              {([3, 6, 12] as const).map((w) => {
                const avg = data.rvMonthlyContributionAverages[w];
                if (avg <= 0) return null;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() =>
                      setContributionInput(formatDecimalBR(avg, 0))
                    }
                    className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    Méd {w}M
                  </button>
                );
              })}
            </div>
          </div>

          {/* Expected Annual DY */}
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              DY anual esperado (%)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={yieldInput}
              onChange={(e) => setYieldInput(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <div className="mt-1 flex gap-1">
              {YIELD_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setYieldInput(formatDecimalBR(p, 1))}
                  className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  {p}%
                </button>
              ))}
            </div>
          </div>

          {/* Annual Price Growth */}
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Valoriz. cotas (% a.a.)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={priceGrowthInput}
              onChange={(e) => setPriceGrowthInput(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {/* Inflation */}
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Inflação IPCA (% a.a.)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={inflationInput}
              onChange={(e) => setInflationInput(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Horizon & toggles */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex items-center gap-1">
            {HORIZON_PRESETS.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizonYears(h)}
                className={cn(
                  "rounded-lg px-2 py-1 text-xs font-semibold tabular-nums transition-colors",
                  horizonYears === h
                    ? "bg-brand-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                )}
              >
                {h}A
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={reinvestDividends}
                onChange={(e) => setReinvestDividends(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-brand-600"
              />
              <span>Reinvestir proventos</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={adjustContributionForInflation}
                onChange={(e) =>
                  setAdjustContributionForInflation(e.target.checked)
                }
                className="h-3.5 w-3.5 rounded accent-brand-600"
              />
              <span>Corrigir aporte pelo IPCA</span>
            </label>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setDisplayBasis("REAL")}
                className={cn(
                  "rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors",
                  displayBasis === "REAL"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                    : "text-slate-500 dark:text-slate-400"
                )}
              >
                Real
              </button>
              <button
                type="button"
                onClick={() => setDisplayBasis("NOMINAL")}
                className={cn(
                  "rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors",
                  displayBasis === "NOMINAL"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                    : "text-slate-500 dark:text-slate-400"
                )}
              >
                Nominal
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Passive Income Curve Chart */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Evolução da Renda Mensal Projetada
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {displayBasis === "REAL" ? "Valores de hoje" : "Valores nominais"}
          </span>
        </div>

        <div className="mt-3 h-60 w-full sm:h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={projection.yearlyPoints}
              margin={{ top: 10, right: 10, left: -8, bottom: 0 }}
            >
              <defs>
                <linearGradient id="divSimFill" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="5%"
                    stopColor={chartPalette.positive}
                    stopOpacity={0.32}
                  />
                  <stop
                    offset="95%"
                    stopColor={chartPalette.positive}
                    stopOpacity={0.02}
                  />
                </linearGradient>
              </defs>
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
                width={58}
                tickFormatter={(v: number) =>
                  isPrivate ? MASKED_COMPACT : formatCompactBRL(v)
                }
              />
              <Tooltip
                content={
                  <SimulatorTooltip
                    displayBasis={displayBasis}
                    isPrivate={isPrivate}
                  />
                }
              />
              {parsedGoal !== null && (
                <ReferenceLine
                  y={parsedGoal}
                  stroke={chartPalette.refLine}
                  strokeDasharray="5 4"
                  label={{
                    value: isPrivate
                      ? "Meta"
                      : `Meta ${formatCompactBRL(parsedGoal)}`,
                    position: "insideTopRight",
                    fill: chartPalette.axisTick,
                    fontSize: 10,
                  }}
                />
              )}
              <Area
                type="monotone"
                dataKey={
                  displayBasis === "REAL"
                    ? "realMonthlyIncomeBRL"
                    : "nominalMonthlyIncomeBRL"
                }
                stroke={chartPalette.positive}
                strokeWidth={2.2}
                fill="url(#divSimFill)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Milestones */}
        {milestones.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-4 dark:border-slate-800">
            {milestones.map((ms) => {
              const achieved = ms.month !== null;
              return (
                <div
                  key={ms.pctOfGoal}
                  className={cn(
                    "rounded-xl border px-3 py-2",
                    ms.reachedNow
                      ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/30"
                      : achieved
                        ? "border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40"
                        : "border-dashed border-slate-200 bg-transparent dark:border-slate-800"
                  )}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {ms.pctOfGoal}% da meta
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                      {maskBRL(ms.targetMonthlyBRL, isPrivate)}
                    </span>
                  </div>
                  <p
                    className={cn(
                      "mt-1 font-mono text-xs font-bold tabular-nums",
                      ms.reachedNow
                        ? "text-emerald-700 dark:text-emerald-400"
                        : achieved
                          ? "text-slate-900 dark:text-slate-100"
                          : "text-slate-400 dark:text-slate-500"
                    )}
                  >
                    {ms.reachedNow
                      ? "Atingido hoje"
                      : achieved && ms.dateLabel
                        ? `${ms.dateLabel} (${ms.year}A)`
                        : `> ${horizonYears} anos`}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        <p className="mt-3 text-[11px] text-slate-400 dark:text-slate-500">
          Simulação educacional considerando DY constante de{" "}
          {formatPct(parseLocaleNumber(yieldInput, defaultYield), 2)} a.a. sobre
          a parcela de Renda Variável.
        </p>
      </section>
    </div>
  );
}
