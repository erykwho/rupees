"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Layers, RotateCcw, Save, ShieldAlert, Target } from "lucide-react";
import {
  DEFAULT_REBALANCE_ABS_BAND_PP,
  DEFAULT_REBALANCE_REL_BAND_PCT,
  MAX_REBALANCE_ABS_BAND_PP,
  MAX_REBALANCE_REL_BAND_PCT,
  MIN_REBALANCE_ABS_BAND_PP,
  MIN_REBALANCE_REL_BAND_PCT,
  computeDerivedClassTargets,
  computeHierarchyForGoal,
  evaluateToleranceBand,
} from "@/lib/domain/calculations";
import {
  ASSET_CLASS_LABELS,
  INVESTMENT_CLASSES,
  VARIABLE_INCOME_CLASSES,
  type GoalInput,
  type PortfolioSummary,
  formatPct,
  getAssetClassColor,
} from "@/lib/domain/types";
import { SectorGoalsSection } from "@/components/sector-goals-section";
import { useTheme } from "@/components/theme-provider";
import { emitAuditHistoryChanged } from "@/lib/undo-history-bus";
import { cn } from "@/lib/utils";

interface GoalsEditorProps {
  initialGoal: GoalInput;
  summary: PortfolioSummary;
}

type HierarchyPairKey =
  | "fixedIncomePct"
  | "variableIncomePct"
  | "brazilPct"
  | "usaPct"
  | "brStocksPct"
  | "brFiisPct"
  | "usStocksPct"
  | "usReitsPct";

interface PairConfig {
  title: string;
  leftKey: HierarchyPairKey;
  rightKey: HierarchyPairKey;
  leftLabel: string;
  rightLabel: string;
  leftHierarchyKey: string;
  rightHierarchyKey: string;
}

const PAIRS: PairConfig[] = [
  {
    title: "Macro",
    leftKey: "fixedIncomePct",
    rightKey: "variableIncomePct",
    leftLabel: "Renda Fixa",
    rightLabel: "Renda Variável",
    leftHierarchyKey: "FIXED_INCOME",
    rightHierarchyKey: "VARIABLE_INCOME",
  },
  {
    title: "Geografia (RV)",
    leftKey: "brazilPct",
    rightKey: "usaPct",
    leftLabel: "Brasil",
    rightLabel: "EUA",
    leftHierarchyKey: "BRAZIL",
    rightHierarchyKey: "USA",
  },
  {
    title: "Brasil",
    leftKey: "brStocksPct",
    rightKey: "brFiisPct",
    leftLabel: "Ações",
    rightLabel: "FIIs",
    leftHierarchyKey: "BR_STOCK",
    rightHierarchyKey: "BR_FII",
  },
  {
    title: "EUA",
    leftKey: "usStocksPct",
    rightKey: "usReitsPct",
    leftLabel: "Stocks",
    rightLabel: "REITs",
    leftHierarchyKey: "US_STOCK",
    rightHierarchyKey: "US_REIT",
  },
];

export function GoalsEditor({ initialGoal, summary }: GoalsEditorProps) {
  const router = useRouter();
  const { theme } = useTheme();
  const [activeTab, setActiveTab] = useState<"CLASSES" | "SETORES">("CLASSES");
  const normalizedInitialGoal = useMemo<GoalInput>(
    () => ({
      ...initialGoal,
      rebalanceAbsBandPp:
        initialGoal.rebalanceAbsBandPp ?? DEFAULT_REBALANCE_ABS_BAND_PP,
      rebalanceRelBandPct:
        initialGoal.rebalanceRelBandPct ?? DEFAULT_REBALANCE_REL_BAND_PCT,
    }),
    [initialGoal]
  );
  const [overrideGoal, setOverrideGoal] = useState<{
    base: GoalInput;
    value: GoalInput;
  } | null>(null);
  const goal =
    overrideGoal && overrideGoal.base === initialGoal
      ? overrideGoal.value
      : normalizedInitialGoal;

  function setGoal(updater: (prev: GoalInput) => GoalInput) {
    setOverrideGoal((curr) => {
      const baseVal =
        curr && curr.base === initialGoal ? curr.value : normalizedInitialGoal;
      return { base: initialGoal, value: updater(baseVal) };
    });
  }
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const absBandPp = goal.rebalanceAbsBandPp ?? DEFAULT_REBALANCE_ABS_BAND_PP;
  const relBandPct = goal.rebalanceRelBandPct ?? DEFAULT_REBALANCE_REL_BAND_PCT;
  const isCustomBand =
    Math.abs(absBandPp - DEFAULT_REBALANCE_ABS_BAND_PP) > 0.01 ||
    Math.abs(relBandPct - DEFAULT_REBALANCE_REL_BAND_PCT) > 0.01;

  const derived = useMemo(() => computeDerivedClassTargets(goal), [goal]);
  const classSummaryByKey = useMemo(
    () => new Map(summary.classes.map((c) => [c.assetClass, c])),
    [summary.classes]
  );

  const hierarchyActualMap = useMemo(() => {
    const rows = computeHierarchyForGoal(goal, summary.classes);
    return new Map(rows.map((r) => [r.key, r.actualPct]));
  }, [goal, summary.classes]);

  const hasSectorIssues = useMemo(() => {
    return VARIABLE_INCOME_CLASSES.some((cls) => {
      const sectorsInCls = summary.sectors.filter(
        (s) => s.assetClass === cls && s.id !== null
      );
      const sum = sectorsInCls.reduce(
        (acc, s) => acc + (s.goalTargetPct ?? 0),
        0
      );
      const hasCoverageIssue = sectorsInCls.some(
        (s) =>
          s.status === "UNCOVERED" || s.status === "UNDER" || s.status === "OVER"
      );
      const hasSumIssue = sectorsInCls.length > 0 && Math.abs(sum - 100) > 0.05;
      return hasCoverageIssue || hasSumIssue;
    });
  }, [summary.sectors]);

  function updatePair(
    leftKey: HierarchyPairKey,
    rightKey: HierarchyPairKey,
    nextLeftValue: number
  ) {
    const clamped = Math.max(
      0,
      Math.min(100, Math.round(nextLeftValue * 100) / 100)
    );
    const rightVal = Math.round((100 - clamped) * 100) / 100;
    setSaved(false);
    setGoal((prev) => ({
      ...prev,
      [leftKey]: clamped,
      [rightKey]: rightVal,
    }));
  }

  function updateBandValue(
    key: "rebalanceAbsBandPp" | "rebalanceRelBandPct",
    raw: number
  ) {
    if (!Number.isFinite(raw)) return;
    const min =
      key === "rebalanceAbsBandPp"
        ? MIN_REBALANCE_ABS_BAND_PP
        : MIN_REBALANCE_REL_BAND_PCT;
    const max =
      key === "rebalanceAbsBandPp"
        ? MAX_REBALANCE_ABS_BAND_PP
        : MAX_REBALANCE_REL_BAND_PCT;
    const clamped = Math.max(min, Math.min(max, Math.round(raw * 10) / 10));
    setSaved(false);
    setGoal((prev) => ({ ...prev, [key]: clamped }));
  }

  const isDirty = useMemo(() => {
    const base = normalizedInitialGoal;
    return (
      Math.abs(goal.fixedIncomePct - base.fixedIncomePct) > 0.01 ||
      Math.abs(goal.variableIncomePct - base.variableIncomePct) > 0.01 ||
      Math.abs(goal.brazilPct - base.brazilPct) > 0.01 ||
      Math.abs(goal.usaPct - base.usaPct) > 0.01 ||
      Math.abs(goal.brStocksPct - base.brStocksPct) > 0.01 ||
      Math.abs(goal.brFiisPct - base.brFiisPct) > 0.01 ||
      Math.abs(goal.usStocksPct - base.usStocksPct) > 0.01 ||
      Math.abs(goal.usReitsPct - base.usReitsPct) > 0.01 ||
      Math.abs(
        (goal.rebalanceAbsBandPp ?? 5) - (base.rebalanceAbsBandPp ?? 5)
      ) > 0.01 ||
      Math.abs(
        (goal.rebalanceRelBandPct ?? 25) - (base.rebalanceRelBandPct ?? 25)
      ) > 0.01
    );
  }, [goal, normalizedInitialGoal]);

  useEffect(() => {
    if (!isDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSaved(false);

    try {
      const res = await fetch("/api/goals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(goal),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Erro ao salvar objetivos.");
        return;
      }

      setSaved(true);
      emitAuditHistoryChanged();
      router.refresh();
    } catch {
      setError("Erro de conexão ao salvar objetivos.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
            Alocação
          </h1>
          {activeTab === "CLASSES" && isDirty && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              Não salvo
            </span>
          )}
        </div>

        {activeTab === "CLASSES" && (
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !isDirty}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Salvando..." : "Salvar"}
          </button>
        )}
      </div>

      {/* Main Tabs: Classes | Setores */}
      <div
        role="tablist"
        aria-label="Seções de Alocação"
        className="grid w-full grid-cols-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:inline-flex sm:w-auto dark:border-slate-800 dark:bg-slate-900"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "CLASSES"}
          onClick={() => setActiveTab("CLASSES")}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:px-4",
            activeTab === "CLASSES"
              ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          )}
        >
          <Target className="h-3.5 w-3.5 shrink-0" />
          Classes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "SETORES"}
          onClick={() => setActiveTab("SETORES")}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:px-4",
            activeTab === "SETORES"
              ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
          )}
        >
          <Layers className="h-3.5 w-3.5 shrink-0" />
          Setores
          {hasSectorIssues && (
            <span
              className="h-1.5 w-1.5 rounded-full bg-amber-500"
              title="Há pendências nos setores"
            />
          )}
        </button>
      </div>

      {activeTab === "SETORES" ? (
        <SectorGoalsSection initialSummary={summary} />
      ) : (
        <>
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          {saved && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Metas de alocação salvas.
            </div>
          )}

          {/* Compact Sliders Grid with Inline Actual % */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {PAIRS.map((pair) => {
              const leftVal = goal[pair.leftKey];
              const rightVal = goal[pair.rightKey];
              const leftActual =
                hierarchyActualMap.get(pair.leftHierarchyKey) ?? 0;
              const rightActual =
                hierarchyActualMap.get(pair.rightHierarchyKey) ?? 0;

              return (
                <section
                  key={pair.title}
                  className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {pair.title}
                  </h2>

                  <div className="mt-2.5 flex items-end justify-between gap-3">
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {pair.leftLabel}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                          atual {formatPct(leftActual, 0)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          aria-label={`Meta ${pair.leftLabel}`}
                          value={leftVal}
                          onChange={(e) =>
                            updatePair(
                              pair.leftKey,
                              pair.rightKey,
                              Number(e.target.value)
                            )
                          }
                          className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-base sm:text-sm font-bold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                        <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">
                          %
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="flex items-baseline justify-end gap-1.5">
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                          atual {formatPct(rightActual, 0)}
                        </span>
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {pair.rightLabel}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-end gap-1">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          aria-label={`Meta ${pair.rightLabel}`}
                          value={rightVal}
                          onChange={(e) =>
                            updatePair(
                              pair.leftKey,
                              pair.rightKey,
                              100 - Number(e.target.value)
                            )
                          }
                          className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right font-mono text-base sm:text-sm font-bold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                        <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">
                          %
                        </span>
                      </div>
                    </div>
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    aria-label={`Ajustar ${pair.title}`}
                    value={leftVal}
                    onChange={(e) =>
                      updatePair(
                        pair.leftKey,
                        pair.rightKey,
                        Number(e.target.value)
                      )
                    }
                    className="mt-3 h-2 w-full cursor-pointer accent-brand-600"
                  />
                </section>
              );
            })}
          </div>

          {/* Configurable Tolerance Bands (5/25 Rule) */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Bandas de Tolerância (Regra 5/25)
                </h2>
              </div>
              {isCustomBand && (
                <button
                  type="button"
                  onClick={() => {
                    setSaved(false);
                    setGoal((prev) => ({
                      ...prev,
                      rebalanceAbsBandPp: DEFAULT_REBALANCE_ABS_BAND_PP,
                      rebalanceRelBandPct: DEFAULT_REBALANCE_REL_BAND_PCT,
                    }));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  <RotateCcw className="h-3 w-3" />
                  Restaurar 5/25
                </button>
              )}
            </div>

            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Cada classe tolera o <strong>menor</strong> desvio entre a banda
              absoluta e a relativa da meta. Dentro da faixa, siga apenas com
              aportes; ao estourar, avalie o rebalanceamento Tax-Aware.
            </p>

            <div className="mt-3 grid grid-cols-2 gap-3 sm:max-w-md">
              <div>
                <label
                  htmlFor="band-abs-pp"
                  className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300"
                >
                  Banda absoluta (±pp)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="band-abs-pp"
                    type="number"
                    min={MIN_REBALANCE_ABS_BAND_PP}
                    max={MAX_REBALANCE_ABS_BAND_PP}
                    step={0.5}
                    value={absBandPp}
                    onChange={(e) =>
                      updateBandValue("rebalanceAbsBandPp", Number(e.target.value))
                    }
                    className="w-20 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-base sm:text-sm font-bold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">
                    pp
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="band-rel-pct"
                  className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300"
                >
                  Banda relativa (±% meta)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="band-rel-pct"
                    type="number"
                    min={MIN_REBALANCE_REL_BAND_PCT}
                    max={MAX_REBALANCE_REL_BAND_PCT}
                    step={5}
                    value={relBandPct}
                    onChange={(e) =>
                      updateBandValue(
                        "rebalanceRelBandPct",
                        Number(e.target.value)
                      )
                    }
                    className="w-20 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-base sm:text-sm font-bold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">
                    %
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Unified Final Class Allocation Summary (Target vs Actual + Tolerance Band) */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Alocação por Classe
              </h2>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Faixa sombreada = banda de tolerância
              </span>
            </div>

            <div className="space-y-3.5">
              {INVESTMENT_CLASSES.map((cls) => {
                const target = derived[cls];
                const clsSummary = classSummaryByKey.get(cls);
                const actual = clsSummary?.actualPct ?? 0;
                const diff = actual - target;
                const band = evaluateToleranceBand({
                  targetPct: target,
                  actualPct: actual,
                  currentValueBRL: clsSummary?.currentValueBRL ?? 0,
                  totalValueBRL: summary.totalInvestedValueBRL,
                  config: { absBandPp, relBandPct },
                });
                const bandLeft = Math.max(0, Math.min(100, band.lowerPct));
                const bandWidth = Math.max(
                  0,
                  Math.min(100, band.upperPct) - bandLeft
                );

                return (
                  <div key={cls}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <span className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: getAssetClassColor(cls, theme) }}
                        />
                        {ASSET_CLASS_LABELS[cls]}
                        {band.status === "OVER_BAND" && (
                          <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            Acima da banda
                          </span>
                        )}
                        {band.status === "UNDER_BAND" && (
                          <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                            Abaixo da banda
                          </span>
                        )}
                      </span>

                      <div className="flex items-center gap-2 font-mono tabular-nums">
                        <span>
                          <strong className="font-bold text-slate-900 dark:text-slate-100">
                            {formatPct(actual)}
                          </strong>{" "}
                          <span className="text-slate-400 dark:text-slate-500">
                            / {formatPct(target)}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "w-12 text-right text-[11px] font-semibold",
                            band.status === "OVER_BAND"
                              ? "text-rose-600 dark:text-rose-400"
                              : band.status === "UNDER_BAND"
                                ? "text-amber-600 dark:text-amber-400"
                                : diff < -0.5
                                  ? "text-amber-600/80 dark:text-amber-400/80"
                                  : diff > 0.5
                                    ? "text-sky-600 dark:text-sky-400"
                                    : "text-emerald-600 dark:text-emerald-400"
                          )}
                        >
                          {diff > 0 ? "+" : ""}
                          {formatPct(diff)}
                        </span>
                      </div>
                    </div>

                    <div className="relative mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      {bandWidth > 0 && (
                        <div
                          aria-hidden="true"
                          title={`Faixa saudável: ${formatPct(band.lowerPct, 1)} a ${formatPct(band.upperPct, 1)} (±${band.tolerancePp.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} pp)`}
                          className="absolute inset-y-0 bg-slate-300/60 dark:bg-slate-600/45"
                          style={{
                            left: `${bandLeft}%`,
                            width: `${bandWidth}%`,
                          }}
                        />
                      )}
                      <div
                        className="relative h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, Math.max(0, actual))}%`,
                          backgroundColor: getAssetClassColor(cls, theme),
                        }}
                      />
                      {target > 0 && target <= 100 && (
                        <span
                          title={`Meta: ${formatPct(target)} · Faixa: ${formatPct(band.lowerPct, 1)}–${formatPct(band.upperPct, 1)}`}
                          className="absolute inset-y-0 w-0.5 bg-slate-900/75 dark:bg-white/80"
                          style={{ left: `${Math.min(99.5, target)}%` }}
                        />
                      )}
                    </div>

                    {target > 0 && (
                      <p className="mt-1 font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                        Faixa: {formatPct(band.lowerPct, 1)} –{" "}
                        {formatPct(band.upperPct, 1)} (±
                        {band.tolerancePp.toLocaleString("pt-BR", {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}{" "}
                        pp)
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
