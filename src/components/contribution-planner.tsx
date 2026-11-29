"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  PlusCircle,
  RotateCcw,
  SlidersHorizontal,
  TrendingDown,
} from "lucide-react";
import { computeContributionPlan } from "@/lib/domain/calculations";
import {
  ASSET_CLASS_LABELS,
  INVESTMENT_CLASSES,
  type ContributionPlanResult,
  type ContributionSuggestion,
  type InvestmentClassKey,
  type PortfolioSummary,
  type RebalanceStrategy,
  formatBRL,
  getAssetClassColor,
} from "@/lib/domain/types";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import { maskBRL, maskQty, maskUSD } from "@/lib/privacy";
import { cn } from "@/lib/utils";

interface ContributionPlannerProps {
  initialSummary: PortfolioSummary;
  initialAmountBRL?: number;
}

function formatPpNumber(value: number): string {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function formatSignedPp(value: number): string {
  const sign = value > 0.05 ? "+" : "";
  return `${sign}${formatPpNumber(value)}`;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function ContributionPlanner({
  initialSummary,
  initialAmountBRL,
}: ContributionPlannerProps) {
  const router = useRouter();
  const { isPrivate } = usePrivacy();
  const { theme } = useTheme();
  const [summary, setSummary] = useState<PortfolioSummary>(initialSummary);
  const [amountInput, setAmountInput] = useState(
    initialAmountBRL && initialAmountBRL > 0 ? String(initialAmountBRL) : "1000"
  );
  const [maxAssets, setMaxAssets] = useState(3);
  const [strategy, setStrategy] = useState<RebalanceStrategy>("RELATIVE");
  const [ignoredClasses, setIgnoredClasses] = useState<InvestmentClassKey[]>(
    []
  );
  const [ignoredTickers, setIgnoredTickers] = useState<string[]>([]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [impactOpen, setImpactOpen] = useState(false);

  // Freeze plan snapshot once the user begins recording buys in a session
  // so remaining rows do not shift while tapping "Registrar" sequentially
  const [sessionPlan, setSessionPlan] = useState<ContributionPlanResult | null>(
    null
  );
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [recordedIds, setRecordedIds] = useState<string[]>([]);

  const amountBRL = Math.max(0, Number(amountInput.replace(",", ".")) || 0);

  const livePlan = useMemo(() => {
    return computeContributionPlan({
      summary,
      amountBRL,
      maxAssets,
      ignoredClasses,
      ignoredTickers,
      strategy,
    });
  }, [summary, amountBRL, maxAssets, ignoredClasses, ignoredTickers, strategy]);

  const plan = sessionPlan ?? livePlan;

  const eligibleFilterAssets = useMemo(() => {
    const ignoredClassSet = new Set<string>(ignoredClasses);
    return summary.assets
      .filter(
        (a) =>
          a.assetClass !== "EMERGENCY_RESERVE" &&
          a.isActive &&
          a.globalTargetPct > 0 &&
          !ignoredClassSet.has(a.assetClass)
      )
      .sort((a, b) => a.ticker.localeCompare(b.ticker));
  }, [summary.assets, ignoredClasses]);

  const hasCustomOptions =
    maxAssets !== 3 ||
    strategy !== "RELATIVE" ||
    ignoredClasses.length > 0 ||
    ignoredTickers.length > 0;

  const recordedTotalBRL = useMemo(() => {
    if (!sessionPlan || recordedIds.length === 0) return 0;
    return round2(
      sessionPlan.suggestions
        .filter((s) => recordedIds.includes(s.assetId))
        .reduce((sum, s) => sum + s.investBRL, 0)
    );
  }, [sessionPlan, recordedIds]);

  const remainingSessionBudgetBRL = useMemo(() => {
    if (!sessionPlan) return 0;
    return Math.max(0, round2(sessionPlan.amountBRL - recordedTotalBRL));
  }, [sessionPlan, recordedTotalBRL]);

  const fundedClassCount = useMemo(
    () => plan.classImpacts.filter((c) => c.allocatedBRL > 0).length,
    [plan.classImpacts]
  );

  const visibleClassImpacts = useMemo(
    () =>
      plan.classImpacts.filter(
        (c) => c.targetPct > 0 || c.actualPctBefore > 0 || c.allocatedBRL > 0
      ),
    [plan.classImpacts]
  );

  const driftImproved = plan.totalDriftAfterPp < plan.totalDriftBeforePp - 0.05;

  function resetSession() {
    setSessionPlan(null);
    setRecordedIds([]);
  }

  function toggleIgnoreClass(cls: InvestmentClassKey) {
    resetSession();
    setIgnoredClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  }

  function toggleIgnoreTicker(ticker: string) {
    resetSession();
    const upper = ticker.toUpperCase();
    setIgnoredTickers((prev) =>
      prev.includes(upper) ? prev.filter((t) => t !== upper) : [...prev, upper]
    );
  }

  function handleRecalculateRemaining() {
    setAmountInput(String(remainingSessionBudgetBRL));
    resetSession();
  }

  async function handleRecordContribution(s: ContributionSuggestion) {
    if (s.suggestedQty <= 0 || s.investBRL <= 0) return;
    setRecordingId(s.assetId);

    const snapshotPlan = sessionPlan ?? livePlan;

    try {
      const totalInCurrency =
        s.currency === "USD" ? s.investUSD : s.investBRL;
      const unitInCurrency = s.unitPriceNative;

      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assetId: s.assetId,
          date: new Date().toISOString().slice(0, 10),
          type: "BUY",
          quantity: s.suggestedQty,
          unitPrice: unitInCurrency,
          totalAmount: totalInCurrency,
          notes: "Aporte via Plano de Aporte",
        }),
      });

      if (res.ok) {
        setSessionPlan(snapshotPlan);
        setRecordedIds((prev) =>
          prev.includes(s.assetId) ? prev : [...prev, s.assetId]
        );
        const portRes = await fetch("/api/portfolio");
        if (portRes.ok) {
          const data = await portRes.json();
          setSummary(data.summary);
        }
        router.refresh();
      }
    } finally {
      setRecordingId(null);
    }
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
          Plano de Aporte
        </h1>
      </div>

      {/* Prominent Amount Input + Collapsible Options */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-end gap-2.5">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="contribution-amount"
              className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400"
            >
              Valor do aporte (R$)
            </label>
            <input
              id="contribution-amount"
              type="number"
              min="0"
              step="50"
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                resetSession();
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 font-mono text-lg font-bold text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900"
            />
          </div>

          <button
            type="button"
            onClick={() => setOptionsOpen((prev) => !prev)}
            aria-expanded={optionsOpen}
            className={cn(
              "inline-flex h-[46px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors",
              optionsOpen || hasCustomOptions
                ? "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-900/60 dark:bg-brand-950/60 dark:text-brand-300"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Opções</span>
            {hasCustomOptions && (
              <span className="h-1.5 w-1.5 rounded-full bg-brand-600 dark:bg-brand-400" />
            )}
          </button>
        </div>

        {/* Collapsible Options Panel */}
        {optionsOpen && (
          <div className="mt-4 space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            {/* Strategy Selector (Single-Row Segmented Control) */}
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                Critério de balanceamento
              </p>
              <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-800/60">
                <button
                  type="button"
                  onClick={() => {
                    setStrategy("RELATIVE");
                    resetSession();
                  }}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    strategy === "RELATIVE"
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  Proporcional
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStrategy("ABSOLUTE");
                    resetSession();
                  }}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    strategy === "ABSOLUTE"
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  Déficit R$
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                {strategy === "RELATIVE"
                  ? "Nivela classes e ativos pelo % de preenchimento da meta (evita viés de tamanho)."
                  : "Prioriza os maiores déficits absolutos em reais (R$) antes de ratear excedentes."}
              </p>
            </div>

            {/* Max Assets Slider */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  Máximo de ativos
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {maxAssets}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={maxAssets}
                onChange={(e) => {
                  setMaxAssets(Number(e.target.value));
                  resetSession();
                }}
                aria-label="Quantidade máxima de ativos"
                className="h-2 w-full cursor-pointer accent-brand-600"
              />
            </div>

            {/* Ignored Classes */}
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                Ignorar classes
              </p>
              <div className="flex flex-wrap gap-1.5">
                {INVESTMENT_CLASSES.map((cls) => {
                  const ignored = ignoredClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => toggleIgnoreClass(cls)}
                      className={cn(
                        "rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors",
                        ignored
                          ? "border-rose-200 bg-rose-50 text-rose-700 line-through dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      )}
                    >
                      {ASSET_CLASS_LABELS[cls]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Ignored Tickers */}
            {eligibleFilterAssets.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Ignorar ativos
                    {ignoredTickers.length > 0 && (
                      <span className="ml-1.5 font-mono text-[11px] text-rose-600 dark:text-rose-400">
                        ({ignoredTickers.length})
                      </span>
                    )}
                  </p>
                  {ignoredTickers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setIgnoredTickers([]);
                        resetSession();
                      }}
                      className="text-[11px] font-semibold text-brand-600 hover:underline dark:text-brand-400"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pr-0.5">
                  {eligibleFilterAssets.map((asset) => {
                    const upper = asset.ticker.toUpperCase();
                    const ignored = ignoredTickers.includes(upper);
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => toggleIgnoreTicker(upper)}
                        className={cn(
                          "rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold transition-colors",
                          ignored
                            ? "border-rose-200 bg-rose-50 text-rose-700 line-through dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        )}
                      >
                        {asset.ticker}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Compact 3-Column Summary Strip */}
      <div className="grid grid-cols-3 divide-x divide-slate-200/70 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        <div className="min-w-0 px-3 py-2.5 sm:px-4">
          <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Alocado
          </p>
          <p className="mt-0.5 truncate font-mono text-sm font-bold text-emerald-700 tabular-nums sm:text-base dark:text-emerald-400">
            {maskBRL(plan.totalAllocatedBRL, isPrivate)}
          </p>
        </div>
        <div className="min-w-0 px-3 py-2.5 sm:px-4">
          <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Sobra
          </p>
          <p className="mt-0.5 truncate font-mono text-sm font-bold text-slate-700 tabular-nums sm:text-base dark:text-slate-200">
            {maskBRL(plan.remainingBRL, isPrivate)}
          </p>
        </div>
        <div className="min-w-0 px-3 py-2.5 sm:px-4">
          <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Desvio
          </p>
          <p
            className={cn(
              "mt-0.5 truncate font-mono text-xs font-bold tabular-nums sm:text-sm",
              driftImproved
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-slate-700 dark:text-slate-200"
            )}
          >
            {summary.totalInvestedValueBRL > 0
              ? `${formatPpNumber(plan.totalDriftBeforePp)} → ${formatPpNumber(plan.totalDriftAfterPp)} pp`
              : `${formatPpNumber(plan.totalDriftAfterPp)} pp`}
          </p>
        </div>
      </div>

      {/* Collapsible Class Impact Preview (Before -> After) */}
      {plan.totalAllocatedBRL > 0 && visibleClassImpacts.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setImpactOpen((prev) => !prev)}
            aria-expanded={impactOpen}
            className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
          >
            <div className="flex min-w-0 items-center gap-2">
              <TrendingDown className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-100">
                Impacto por classe
              </span>
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {fundedClassCount}{" "}
                {fundedClassCount === 1 ? "classe" : "classes"}
              </span>
            </div>
            {impactOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            )}
          </button>

          {impactOpen && (
            <div className="space-y-2.5 border-t border-slate-100 px-4 py-3.5 dark:border-slate-800">
              {visibleClassImpacts.map((cls) => {
                const color = getAssetClassColor(cls.assetClass, theme);
                const beforeWidth = Math.min(
                  100,
                  Math.max(0, cls.actualPctBefore)
                );
                const afterWidth = Math.min(
                  100,
                  Math.max(0, cls.actualPctAfter)
                );
                const targetPos = Math.min(100, Math.max(0, cls.targetPct));
                const closerToTarget =
                  Math.abs(cls.diffAfterPp) < Math.abs(cls.diffBeforePp) - 0.05;

                return (
                  <div key={cls.assetClass} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {cls.label}
                        </span>
                        {cls.allocatedBRL > 0 && (
                          <span className="shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 tabular-nums dark:bg-emerald-950/60 dark:text-emerald-300">
                            +{maskBRL(cls.allocatedBRL, isPrivate)}
                          </span>
                        )}
                      </div>

                      <span
                        className={cn(
                          "shrink-0 font-mono text-[11px] font-semibold tabular-nums",
                          closerToTarget
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-slate-500 dark:text-slate-400"
                        )}
                      >
                        {formatSignedPp(cls.diffBeforePp)} →{" "}
                        {formatSignedPp(cls.diffAfterPp)} pp
                      </span>
                    </div>

                    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full opacity-35"
                        style={{
                          width: `${Math.max(beforeWidth, afterWidth)}%`,
                          backgroundColor: color,
                        }}
                      />
                      <div
                        className="absolute inset-y-0 left-0 rounded-full transition-[width]"
                        style={{
                          width: `${afterWidth}%`,
                          backgroundColor: color,
                        }}
                      />
                      {targetPos > 0 && targetPos < 100 && (
                        <span
                          aria-hidden="true"
                          title={`Meta: ${formatPpNumber(cls.targetPct)}%`}
                          className="absolute inset-y-0 w-0.5 bg-slate-900/75 dark:bg-slate-100/80"
                          style={{ left: `${targetPos}%` }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Suggestions */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-brand-600 dark:text-brand-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Sugestão de Compras
            </h2>
          </div>
          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
            {plan.strategy === "RELATIVE" ? "Proporcional" : "Déficit R$"} ·{" "}
            {maxAssets} {maxAssets === 1 ? "ativo" : "ativos"}
            {ignoredClasses.length > 0 && ` · -${ignoredClasses.length} cl.`}
            {ignoredTickers.length > 0 && ` · -${ignoredTickers.length} at.`}
          </span>
        </div>

        {/* Active Session Recording Banner */}
        {sessionPlan && recordedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-emerald-50/70 px-4 py-2.5 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/40">
            <span className="font-medium text-emerald-800 dark:text-emerald-200">
              {recordedIds.length} de {sessionPlan.suggestions.length}{" "}
              {recordedIds.length === 1 ? "registrado" : "registrados"} (
              <strong className="font-mono tabular-nums">
                {maskBRL(recordedTotalBRL, isPrivate)}
              </strong>
              )
            </span>
            {remainingSessionBudgetBRL > 0.01 ? (
              <button
                type="button"
                onClick={handleRecalculateRemaining}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 shadow-2xs ring-1 ring-emerald-200 transition-colors hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300 dark:ring-emerald-800 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3 w-3" />
                Recalcular ({maskBRL(remainingSessionBudgetBRL, isPrivate)})
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Aporte concluído
              </span>
            )}
          </div>
        )}

        {plan.suggestions.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-400 dark:text-slate-500">
            {amountBRL <= 0
              ? "Informe um valor para calcular as sugestões."
              : "Valor insuficiente para o lote mínimo dos ativos elegíveis (1 cota B3 ou US$ 5 nos EUA)."}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {plan.suggestions.map((s) => {
              const isRecorded = recordedIds.includes(s.assetId);
              const isRecording = recordingId === s.assetId;
              return (
                <div
                  key={s.assetId}
                  className="flex items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                        {s.ticker}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: getAssetClassColor(
                              s.assetClass,
                              theme
                            ),
                          }}
                        />
                        {ASSET_CLASS_LABELS[s.assetClass]}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {maskQty(s.suggestedQty, isPrivate, s.assetClass)}{" "}
                      {s.assetClass === "FIXED_INCOME" ? "reais" : "unid."}
                      {s.assetClass !== "FIXED_INCOME" &&
                        ` · ${formatBRL(s.unitPriceBRL)}`}
                      {s.currency === "USD" && (
                        <span className="ml-1 text-slate-400 dark:text-slate-500">
                          ({maskUSD(s.investUSD, isPrivate)})
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                      Meta: {Math.round(s.currentFillPct)}% →{" "}
                      <span className="font-semibold text-slate-600 dark:text-slate-300">
                        {Math.round(s.postFillPct)}%
                      </span>
                      {" · "}Classe {formatSignedPp(s.classDiffBeforePp)} →{" "}
                      {formatSignedPp(s.classDiffAfterPp)} pp
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                      {maskBRL(s.investBRL, isPrivate)}
                    </span>
                    <button
                      type="button"
                      disabled={isRecording || isRecorded}
                      onClick={() => handleRecordContribution(s)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors",
                        isRecorded
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          : "bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-60"
                      )}
                    >
                      {isRecorded ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          OK
                        </>
                      ) : isRecording ? (
                        "..."
                      ) : (
                        <>
                          <PlusCircle className="h-3.5 w-3.5" />
                          Registrar
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
