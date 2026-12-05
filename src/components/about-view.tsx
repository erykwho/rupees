"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck2,
  ChevronDown,
  ChevronUp,
  Compass,
  EyeOff,
  History,
  Info,
  Layers,
  LayoutDashboard,
  PieChart,
  PiggyBank,
  Scale,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import {
  ABOUT_PILLARS,
  ABOUT_PILLAR_BRIDGES,
  LONG_TERM_FUNDAMENTALS,
  PILLAR_SEPARATION_SUMMARY,
  SAMPLE_GOAL,
  SAMPLE_SIMULATOR_PRESETS,
  SAMPLE_USD_BRL,
  SAMPLE_WORKED_EXAMPLE_AMOUNT_BRL,
  SAMPLE_WORKED_EXAMPLE_MAX_ASSETS,
  buildAboutRebalancingShowcase,
  computeSampleContributionPlan,
  getAboutResourcesCatalog,
  type AboutTabKey,
} from "@/lib/domain/about-content";
import type { DashboardPillarKey } from "@/lib/domain/dashboard-config";
import {
  ASSET_CLASS_LABELS,
  INVESTMENT_CLASSES,
  type InvestmentClassKey,
  type RebalanceStrategy,
  formatBRL,
  formatCurrency,
  formatPct,
  formatQty,
  formatUSD,
  getAssetClassColor,
} from "@/lib/domain/types";
import { PillarBadge } from "@/components/dashboard-widgets/widget-card";
import { RupeesLogo } from "@/components/rupees-logo";
import { useTheme } from "@/components/theme-provider";
import { cn } from "@/lib/utils";

function formatPpNumber(value: number): string {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

const PILLAR_ICONS: Record<DashboardPillarKey, typeof CalendarCheck2> = {
  TODAY: CalendarCheck2,
  TOMORROW: PiggyBank,
  LONG_TERM: PieChart,
};

const PILLAR_ICON_BOX: Record<DashboardPillarKey, string> = {
  TODAY:
    "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400",
  TOMORROW:
    "bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400",
  LONG_TERM:
    "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400",
};

const PILLAR_DOT: Record<DashboardPillarKey, string> = {
  TODAY: "bg-amber-500",
  TOMORROW: "bg-teal-500",
  LONG_TERM: "bg-emerald-500",
};

const RESOURCE_ICONS: Record<string, typeof LayoutDashboard> = {
  "overview-widgets": LayoutDashboard,
  "market-data-projections": TrendingUp,
  "audit-trail": History,
  "appearance-privacy": EyeOff,
  "security-lock": Shield,
};

const TAB_ITEMS: Array<{
  key: AboutTabKey;
  label: string;
  icon: typeof Layers;
}> = [
  { key: "PILARES", label: "3 Pilares", icon: Layers },
  { key: "BALANCEAMENTO", label: "Balanceamento", icon: Scale },
  { key: "RECURSOS", label: "Recursos", icon: Sparkles },
];

export function AboutView() {
  const { theme } = useTheme();
  const [activeTab, setActiveTab] = useState<AboutTabKey>("PILARES");

  // Interactive rebalancing mini-simulator state (illustrative portfolio only)
  const [simAmountInput, setSimAmountInput] = useState(
    String(SAMPLE_WORKED_EXAMPLE_AMOUNT_BRL)
  );
  const [simMaxAssets, setSimMaxAssets] = useState(
    SAMPLE_WORKED_EXAMPLE_MAX_ASSETS
  );
  const [simStrategy, setSimStrategy] = useState<RebalanceStrategy>("RELATIVE");
  const [simIgnoredClasses, setSimIgnoredClasses] = useState<
    InvestmentClassKey[]
  >([]);
  const [showSamplePortfolio, setShowSamplePortfolio] = useState(false);
  const [showIgnoreOptions, setShowIgnoreOptions] = useState(false);

  const showcase = useMemo(
    () =>
      activeTab === "BALANCEAMENTO" ? buildAboutRebalancingShowcase() : null,
    [activeTab]
  );
  const resources = useMemo(() => getAboutResourcesCatalog(), []);

  const simAmountBRL = useMemo(() => {
    const parsed = Number(simAmountInput.replace(",", "."));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }, [simAmountInput]);

  const simPlan = useMemo(
    () =>
      activeTab === "BALANCEAMENTO"
        ? computeSampleContributionPlan({
            amountBRL: simAmountBRL,
            maxAssets: simMaxAssets,
            ignoredClasses: simIgnoredClasses,
            strategy: simStrategy,
          })
        : null,
    [activeTab, simAmountBRL, simMaxAssets, simIgnoredClasses, simStrategy]
  );

  const activePreset = useMemo(
    () =>
      SAMPLE_SIMULATOR_PRESETS.find(
        (preset) =>
          preset.amountBRL === simAmountBRL &&
          preset.maxAssets === simMaxAssets &&
          simIgnoredClasses.length === 0 &&
          simStrategy === "RELATIVE"
      ) ?? null,
    [simAmountBRL, simMaxAssets, simIgnoredClasses, simStrategy]
  );

  function switchTab(next: AboutTabKey, scrollTop = false) {
    setActiveTab(next);
    if (scrollTop && typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function applyPreset(amountBRL: number, maxAssets: number) {
    setSimAmountInput(String(amountBRL));
    setSimMaxAssets(maxAssets);
    setSimIgnoredClasses([]);
    setSimStrategy("RELATIVE");
  }

  function toggleIgnoredClass(cls: InvestmentClassKey) {
    setSimIgnoredClasses((prev) =>
      prev.includes(cls) ? prev.filter((item) => item !== cls) : [...prev, cls]
    );
  }

  const workedItub = showcase?.workedPlan.suggestions.find(
    (s) => s.ticker === "ITUB4"
  );
  const workedAapl = showcase?.workedPlan.suggestions.find(
    (s) => s.ticker === "AAPL"
  );
  const workedO = showcase?.workedPlan.suggestions.find(
    (s) => s.ticker === "O"
  );

  const sampleInvestmentAssets = useMemo(
    () =>
      showcase
        ? showcase.summary.assets.filter(
            (a) => a.assetClass !== "EMERGENCY_RESERVE"
          )
        : [],
    [showcase]
  );

  const brMacroPct =
    Math.round((SAMPLE_GOAL.variableIncomePct * SAMPLE_GOAL.brazilPct) / 10) /
    10;
  const usMacroPct =
    Math.round((SAMPLE_GOAL.variableIncomePct * SAMPLE_GOAL.usaPct) / 10) / 10;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header */}
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <RupeesLogo className="h-6 w-6" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
            Sobre o Rupees
          </h1>
          <p className="truncate text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            Três visões financeiras, metodologia de longo prazo e recursos do app.
          </p>
        </div>
      </div>

      {/* Single-Row Mobile-First Segmented Tabs */}
      <div
        role="tablist"
        aria-label="Seções da página Sobre"
        className="grid w-full grid-cols-3 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:inline-flex sm:w-auto dark:border-slate-800 dark:bg-slate-900"
      >
        {TAB_ITEMS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => switchTab(tab.key)}
              className={cn(
                "inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[11px] font-semibold transition sm:gap-1.5 sm:px-4 sm:text-xs",
                isActive
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              <Icon className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: THREE PILLARS */}
      {activeTab === "PILARES" && (
        <div className="space-y-4 sm:space-y-5">
          {/* Core Principle Banner */}
          <section className="rounded-2xl border border-brand-200/80 bg-brand-50/50 p-4 shadow-2xs dark:border-brand-900/50 dark:bg-brand-950/25">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-brand-700 dark:bg-brand-900/60 dark:text-brand-300">
                <Info className="h-4 w-4" />
              </span>
              <div className="min-w-0 space-y-2">
                <h2 className="text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                  {PILLAR_SEPARATION_SUMMARY.title}
                </h2>
                <p className="text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                  {PILLAR_SEPARATION_SUMMARY.description}
                </p>
                <ul className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-3 sm:gap-2">
                  {PILLAR_SEPARATION_SUMMARY.points.map((point, idx) => {
                    const pillarKey: DashboardPillarKey =
                      idx === 0 ? "TODAY" : idx === 1 ? "TOMORROW" : "LONG_TERM";
                    return (
                      <li
                        key={pillarKey}
                        className="flex items-start gap-2 rounded-xl border border-slate-200/80 bg-white/90 px-3 py-2 text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-300"
                      >
                        <span
                          className={cn(
                            "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                            PILLAR_DOT[pillarKey]
                          )}
                        />
                        <span>{point}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </section>

          {/* Pillar Cards */}
          <div className="space-y-4">
            {ABOUT_PILLARS.map((item) => {
              const Icon = PILLAR_ICONS[item.pillar];
              return (
                <section
                  key={item.pillar}
                  className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-3">
                      <span
                        className={cn(
                          "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                          PILLAR_ICON_BOX[item.pillar]
                        )}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <PillarBadge pillar={item.pillar} />
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {item.horizon}
                          </span>
                        </div>
                        <h2 className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </h2>
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                    {item.description}
                  </p>

                  {/* Highlights */}
                  <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {item.highlights.map((hl) => (
                      <div
                        key={hl.title}
                        className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                      >
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          {hl.title}
                        </p>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                          {hl.detail}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Direct Screen Links */}
                  <div className="mt-3.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <p className="mb-2 text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                      Telas deste pilar
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {item.routes.map((route) => (
                        <Link
                          key={route.href}
                          href={route.href}
                          className="group flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 transition-colors hover:border-brand-300 hover:bg-brand-50/40 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-brand-700 dark:hover:bg-brand-950/30"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 group-hover:text-brand-700 dark:text-slate-100 dark:group-hover:text-brand-300">
                              {route.label}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {route.summary}
                            </p>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600 dark:group-hover:text-brand-400" />
                        </Link>
                      ))}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>

          {/* Pillar Bridges */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Como os pilares conversam (sem misturar saldos)
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Os totais permanecem isolados, mas o app oferece pontes assistidas para evitar retrabalho no dia a dia.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {ABOUT_PILLAR_BRIDGES.map((bridge) => (
                <div
                  key={bridge.title}
                  className="flex flex-col justify-between rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <PillarBadge pillar={bridge.from} />
                      <ArrowRight className="h-3 w-3 text-slate-400" />
                      <PillarBadge pillar={bridge.to} />
                    </div>
                    <p className="mt-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                      {bridge.title}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      {bridge.detail}
                    </p>
                  </div>
                  <div className="mt-2.5">
                    <Link
                      href={bridge.href}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800 dark:text-brand-400 dark:hover:text-brand-300"
                    >
                      <span>{bridge.linkLabel}</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* CTA to Rebalancing Tab */}
          <button
            type="button"
            onClick={() => switchTab("BALANCEAMENTO", true)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/60 px-4 py-3.5 text-left transition-colors hover:bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/25 dark:hover:bg-emerald-950/40"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                <Scale className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-100">
                  Entender os fundamentos e a matemática do Longo Prazo
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Veja o passo a passo do balanceamento e teste o mini-simulador interativo.
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
          </button>
        </div>
      )}

      {/* TAB 2: LONG-TERM FUNDAMENTALS & REBALANCING */}
      {activeTab === "BALANCEAMENTO" && showcase && simPlan && (
        <div className="space-y-4 sm:space-y-5">
          {/* 4 Philosophical Pillars */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <PillarBadge pillar="LONG_TERM" />
              <h2 className="text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                Fundamentos por trás do Longo Prazo
              </h2>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
              O módulo de Longo Prazo transforma sua estratégia de alocação em decisões objetivas de aporte — reduzindo decisões emocionais, giro desnecessário e custos tributários.
            </p>

            <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {LONG_TERM_FUNDAMENTALS.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-5 w-6 shrink-0 items-center justify-center rounded-md bg-brand-100 text-[10px] font-bold tabular-nums text-brand-700 dark:bg-brand-950/70 dark:text-brand-300">
                      {item.number}
                    </span>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </h3>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Step 1: Hierarchy -> Global Target % */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-2 sm:items-center">
              <span className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full bg-brand-50 px-2.5 text-[10px] font-bold tracking-wider text-brand-700 uppercase dark:bg-brand-950/60 dark:text-brand-300">
                Passo 1
              </span>
              <h2 className="min-w-0 text-sm leading-snug font-bold text-slate-900 sm:text-base dark:text-slate-100">
                Da hierarquia de metas ao % alvo de cada ativo
              </h2>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Em{" "}
              <Link
                href="/objetivos"
                className="font-semibold text-brand-700 underline-offset-2 hover:underline dark:text-brand-400"
              >
                Alocação
              </Link>
              , cada nível soma 100%. O app multiplica os percentuais em cascata para derivar o peso alvo final de cada uma das 5 classes de investimento. Veja um exemplo ilustrativo:
            </p>

            {/* Visual Cascade Tree */}
            <div className="mt-3.5 space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/35">
              {/* Macro */}
              <div>
                <p className="text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                  1 · Macro (100%)
                </p>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-700/80 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Renda Fixa
                      </span>
                      <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatPct(SAMPLE_GOAL.fixedIncomePct, 0)}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-700/80 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Renda Variável
                      </span>
                      <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatPct(SAMPLE_GOAL.variableIncomePct, 0)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Region within RV */}
              <div>
                <p className="text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                  2 · Geografia dentro de Renda Variável (100% dos{" "}
                  {formatPct(SAMPLE_GOAL.variableIncomePct, 0)})
                </p>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-700/80 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Brasil ({formatPct(SAMPLE_GOAL.brazilPct, 0)})
                      </span>
                      <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatPct(brMacroPct, 1)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                      Ações {formatPct(SAMPLE_GOAL.brStocksPct, 0)} · FIIs{" "}
                      {formatPct(SAMPLE_GOAL.brFiisPct, 0)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-700/80 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        EUA ({formatPct(SAMPLE_GOAL.usaPct, 0)})
                      </span>
                      <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatPct(usMacroPct, 1)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                      Stocks {formatPct(SAMPLE_GOAL.usStocksPct, 0)} · REITs{" "}
                      {formatPct(SAMPLE_GOAL.usReitsPct, 0)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Derived 5 Classes */}
              <div>
                <p className="text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                  3 · Alvos derivados das 5 classes (soma = 100%)
                </p>
                <div className="mt-1.5 space-y-1.5">
                  {INVESTMENT_CLASSES.map((cls) => {
                    const pct = showcase.derivedTargets[cls];
                    const formulaText =
                      cls === "FIXED_INCOME"
                        ? "40%"
                        : cls === "BR_STOCK"
                          ? "60% × 60% × 60%"
                          : cls === "BR_FII"
                            ? "60% × 60% × 40%"
                            : cls === "US_STOCK"
                              ? "60% × 40% × 70%"
                              : "60% × 40% × 30%";
                    const color = getAssetClassColor(cls, theme);
                    return (
                      <div
                        key={cls}
                        className="rounded-lg border border-slate-200/70 bg-white px-3 py-2 dark:border-slate-700/70 dark:bg-slate-900"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex min-w-0 items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                            <span className="truncate">
                              {ASSET_CLASS_LABELS[cls]}
                            </span>
                            <span className="hidden text-[11px] font-normal text-slate-400 sm:inline dark:text-slate-500">
                              ({formulaText})
                            </span>
                          </span>
                          <span className="shrink-0 font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatPct(pct, 1)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: color,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Asset Formula + Sector & Reserve Notes */}
            <div className="mt-3 space-y-2">
              <div className="rounded-xl border border-brand-200/70 bg-brand-50/40 p-3 dark:border-brand-900/50 dark:bg-brand-950/20">
                <p className="text-[11px] font-bold text-brand-800 dark:text-brand-300">
                  Fórmula do ativo individual
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                  % Alvo Global = % Alvo da Classe × % do Ativo na Classe
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  Exemplo: se <strong className="text-slate-800 dark:text-slate-200">ITUB4</strong> tem meta de{" "}
                  <strong className="tabular-nums text-slate-800 dark:text-slate-200">60%</strong> dentro de{" "}
                  <strong className="text-slate-800 dark:text-slate-200">Ações BR (21,6%)</strong>, seu peso alvo na carteira inteira é{" "}
                  <strong className="tabular-nums text-slate-800 dark:text-slate-200">
                    21,6% × 60% = 12,96%
                  </strong>
                  . Os ativos ativos de cada classe devem somar 100%.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <strong className="text-slate-800 dark:text-slate-200">
                    Metas setoriais (Renda Variável):
                  </strong>{" "}
                  você também pode definir percentuais por setor dentro de Ações, FIIs, Stocks e REITs para garantir diversificação e detectar setores descobertos.
                </div>
                <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <strong className="text-slate-800 dark:text-slate-200">
                    Reserva de Emergência fora da conta:
                  </strong>{" "}
                  no exemplo abaixo existe uma reserva legada de{" "}
                  <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    {formatBRL(showcase.summary.emergencyReserveBRL)}
                  </span>
                  , mas o capital base continua exatamente{" "}
                  <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    {formatBRL(showcase.summary.totalInvestedValueBRL)}
                  </span>
                  .
                </div>
              </div>
            </div>
          </section>

          {/* Step 2: Worked Rebalancing Walkthrough */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-2 sm:items-center">
              <div className="flex min-w-0 items-start gap-2 sm:items-center">
                <span className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full bg-emerald-50 px-2.5 text-[10px] font-bold tracking-wider text-emerald-700 uppercase dark:bg-emerald-950/60 dark:text-emerald-300">
                  Passo 2
                </span>
                <h2 className="min-w-0 text-sm leading-snug font-bold text-slate-900 sm:text-base dark:text-slate-100">
                  Como o Plano de Aporte calcula onde comprar
                </h2>
              </div>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                Desvio {formatPpNumber(showcase.workedPlan.totalDriftBeforePp)} →{" "}
                {formatPpNumber(showcase.workedPlan.totalDriftAfterPp)} pp
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              O motor usa{" "}
              <strong className="text-slate-900 dark:text-slate-100">
                Water-Filling Hierárquico em 2 estágios
              </strong>{" "}
              (primeiro nivela as{" "}
              <strong className="text-slate-900 dark:text-slate-100">classes</strong>, depois os{" "}
              <strong className="text-slate-900 dark:text-slate-100">ativos</strong> dentro de cada classe). Suponha uma carteira ilustrativa de{" "}
              <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                {formatBRL(showcase.summary.totalInvestedValueBRL)}
              </strong>{" "}
              (câmbio{" "}
              <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                {formatBRL(SAMPLE_USD_BRL)}/US$
              </strong>
              ) recebendo um novo aporte de{" "}
              <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatBRL(showcase.workedAmountBRL)}
              </strong>{" "}
              com limite de até 3 ativos:
            </p>

            <ol className="mt-3.5 space-y-3">
              {/* 2.1 Future Total */}
              <li className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  1. Projeta o patrimônio futuro e mede o preenchimento de cada classe
                </p>
                <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                  Patrimônio Futuro = {formatBRL(showcase.summary.totalInvestedValueBRL)} +{" "}
                  {formatBRL(showcase.workedAmountBRL)} ={" "}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {formatBRL(showcase.futureTotalBRL)}
                  </strong>
                </p>
                <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                  No critério padrão (<strong className="text-slate-800 dark:text-slate-200">Proporcional</strong>), o motor compara quanto cada classe já preencheu da própria meta — evitando viés de tamanho:
                </p>
                <div className="mt-2 space-y-1.5">
                  {showcase.classDeficitsAtWorkedAmount.map((row) => {
                    const isUnder = row.deficitBRL > 0;
                    return (
                      <div
                        key={row.assetClass}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/70 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-700/70 dark:bg-slate-900"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: getAssetClassColor(
                                row.assetClass,
                                theme
                              ),
                            }}
                          />
                          <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                            {row.label}
                          </span>
                          <span className="hidden text-[10px] tabular-nums text-slate-400 sm:inline dark:text-slate-500">
                            {formatPct(row.fillPct, 1)} da meta futura · Falta{" "}
                            {isUnder ? formatBRL(row.deficitBRL) : "R$ 0,00"}
                          </span>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 font-bold tabular-nums",
                            row.allocatedBRL > 0
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-slate-400 dark:text-slate-500"
                          )}
                        >
                          {row.allocatedBRL > 0
                            ? `Recebe ${formatBRL(row.allocatedBRL)}`
                            : `Acima (${formatPct(row.fillPct, 1)})`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </li>

              {/* 2.2 Stage 1 & 2 Water-Filling */}
              <li className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  2. Nivela classes e ativos sem deixar uma classe monopolizar o aporte
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  Pense na metáfora do <strong className="text-slate-800 dark:text-slate-200">nível da água</strong>: o Estágio 1 eleva juntas as classes mais atrasadas (<strong className="text-slate-800 dark:text-slate-200">Ações BR</strong>, <strong className="text-slate-800 dark:text-slate-200">Stocks</strong> e <strong className="text-slate-800 dark:text-slate-200">REITs</strong>) ao mesmo percentual da meta, e o Estágio 2 distribui o orçamento de cada classe nos ativos mais defasados (poupando ativos já acima da meta, como{" "}
                  <strong className="text-slate-800 dark:text-slate-200">WEGE3</strong> e{" "}
                  <strong className="text-slate-800 dark:text-slate-200">MSFT</strong>). Se preferir atacar primeiro os maiores déficits em reais, basta alternar para <strong className="text-slate-800 dark:text-slate-200">Déficit R$</strong>; e mesmo se você ignorar todas as classes atrasadas, o motor aloca proporcionalmente nas classes elegíveis menos sobrealocadas.
                </p>
              </li>

              {/* 2.3 Market execution rules & remainder sweep */}
              <li className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  3. Discretiza por mercado e reaproveita o troco (Remainder Sweep)
                </p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 dark:border-slate-700/80 dark:bg-slate-900">
                    <p className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                      B3 (Ações e FIIs)
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      Somente cotas inteiras, arredondando para cima apenas quando reduz o erro da carteira.{" "}
                      {workedItub && (
                        <>
                          Ex.: em ITUB4 ({formatBRL(workedItub.unitPriceBRL)}), compra{" "}
                          <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                            {workedItub.suggestedQty} ações ({formatBRL(workedItub.investBRL)})
                          </strong>{" "}
                          e repassa o troco ao rateio.
                        </>
                      )}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 dark:border-slate-700/80 dark:bg-slate-900">
                    <p className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                      EUA (Stocks e REITs)
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      Permite frações com mínimo de{" "}
                      <strong className="tabular-nums text-slate-800 dark:text-slate-200">
                        US$ {showcase.usMinInvestUSD} ({formatBRL(showcase.usMinInvestBRL)})
                      </strong>
                      , absorvendo o troco da B3 sem desperdício.{" "}
                      {workedAapl && workedO && (
                        <>
                          Ex.:{" "}
                          <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatBRL(workedAapl.investBRL)} em AAPL
                          </strong>{" "}
                          e{" "}
                          <strong className="tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatBRL(workedO.investBRL)} em O
                          </strong>
                          .
                        </>
                      )}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 dark:border-slate-700/80 dark:bg-slate-900">
                    <p className="text-[11px] font-bold text-slate-900 dark:text-slate-100">
                      Renda Fixa & Excedente
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      Renda Fixa aceita qualquer valor a partir de R$ 1. Quando o aporte supera os déficits selecionados, o excedente é sempre distribuído{" "}
                      <strong className="text-slate-800 dark:text-slate-200">
                        proporcionalmente às metas
                      </strong>
                      .
                    </p>
                  </div>
                </div>
              </li>
            </ol>
          </section>

          {/* Long-Term Safeguards: Tolerance Bands 5/25, Tax-Aware, Sectors & Thesis Lock */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
              Proteções de Longo Prazo: Bandas 5/25, Tax-Aware, Setores e Tese
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Conforme o patrimônio cresce, o Rupees combina três camadas de proteção configuráveis sobre o motor de aporte:
            </p>

            <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  1. Consciência setorial (3 estágios)
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  Quando uma classe de Renda Variável possui metas setoriais em{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    Alocação
                  </strong>
                  , o motor nivela{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    Classe → Setor → Ativo
                  </strong>{" "}
                  usando a exposição real do setor — evitando comprar mais em um setor já estourado.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  2. Trava de Tese e Revisão
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  Cada ativo pode ficar{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    Liberado
                  </strong>
                  , em{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    Quarentena
                  </strong>{" "}
                  (congela compras sem mascarar o peso real na classe/setor) ou em{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    Saída gradual
                  </strong>{" "}
                  (priorizado nas vendas isentas). Quedas fortes ou revisões vencidas geram alertas antes da compra.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  3. Bandas {showcase.defaultAbsBandPp}/{showcase.defaultRelBandPct} &amp; Tax-Aware
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  Dentro da banda, siga só aportando. Se uma classe estourar o teto, o modo opcional{" "}
                  <strong className="text-slate-800 dark:text-slate-200">
                    Aporte + Vendas (IR)
                  </strong>{" "}
                  prioriza vendas sem IR (Ações BR até{" "}
                  <strong className="tabular-nums text-slate-800 dark:text-slate-200">
                    {formatBRL(showcase.brStockExemptionBRL)}/mês
                  </strong>
                  , prejuízo compensável e RF isenta) ou menor carga efetiva antes de reinvestir.
                </p>
              </div>
            </div>

            {/* Live computed 5/25 band table on the illustrative portfolio */}
            <div className="mt-3.5 overflow-x-auto rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
              <p className="mb-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Exemplo da Regra {showcase.defaultAbsBandPp}/{showcase.defaultRelBandPct} na carteira fictícia (tolerância = mín(±{showcase.defaultAbsBandPp} pp, ±{showcase.defaultRelBandPct}% da meta)):
              </p>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {showcase.toleranceBandReport.classes.map((b) => (
                  <div
                    key={b.assetClass}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/70 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-700/70 dark:bg-slate-900"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: getAssetClassColor(
                            b.assetClass,
                            theme
                          ),
                        }}
                      />
                      <span className="truncate">{b.label}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-600 dark:text-slate-300">
                      {formatPct(b.lowerPct, 1)}–{formatPct(b.upperPct, 1)}{" "}
                      <span className="text-slate-400">
                        (±{formatPpNumber(b.tolerancePp)} pp)
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Interactive Real-Engine Mini-Simulator */}
          <section className="rounded-2xl border border-brand-200/80 bg-white p-4 shadow-2xs sm:p-5 dark:border-brand-900/50 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-brand-50 px-2.5 text-[10px] font-bold tracking-wider text-brand-700 uppercase dark:bg-brand-950/60 dark:text-brand-300">
                    <Compass className="h-3 w-3 shrink-0" />
                    Mini-simulador ao vivo
                  </span>
                  <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    Carteira fictícia · R$ 100.000 · US$ 1 = R$ 5,50
                  </span>
                </div>
                <h2 className="mt-1.5 text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                  Teste o motor real de rebalanceamento
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Usa exatamente a mesma função do Plano de Aporte em dados ilustrativos (nunca altera nem expõe sua carteira real).
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowSamplePortfolio((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <span>Carteira fictícia</span>
                {showSamplePortfolio ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            {/* Collapsible Sample Portfolio Breakdown */}
            {showSamplePortfolio && (
              <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <table className="w-full min-w-[420px] text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-200/80 text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:border-slate-700 dark:text-slate-500">
                      <th className="pb-1.5">Ativo</th>
                      <th className="pb-1.5">Classe</th>
                      <th className="pb-1.5 text-right">Preço</th>
                      <th className="pb-1.5 text-right">Atual</th>
                      <th className="pb-1.5 text-right">Alvo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 tabular-nums dark:divide-slate-700/60">
                    {sampleInvestmentAssets.map((asset) => (
                      <tr key={asset.id}>
                        <td className="py-1.5 font-bold text-slate-800 dark:text-slate-100">
                          {asset.ticker}
                        </td>
                        <td className="py-1.5 text-slate-600 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{
                                backgroundColor: getAssetClassColor(
                                  asset.assetClass,
                                  theme
                                ),
                              }}
                            />
                            {ASSET_CLASS_LABELS[asset.assetClass]}
                          </span>
                        </td>
                        <td className="py-1.5 text-right text-slate-600 dark:text-slate-300">
                          {formatCurrency(asset.currentPriceNative, asset.currency)}
                        </td>
                        <td className="py-1.5 text-right font-medium text-slate-800 dark:text-slate-200">
                          {formatBRL(asset.currentValueBRL)}{" "}
                          <span className="text-slate-400">
                            ({formatPct(asset.actualPct, 1)})
                          </span>
                        </td>
                        <td className="py-1.5 text-right font-semibold text-slate-700 dark:text-slate-200">
                          {formatPct(asset.globalTargetPct, 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-[10px] text-slate-500 dark:text-slate-400">
                  + RESERVA-CDB ({formatBRL(showcase.summary.emergencyReserveBRL)}) excluída automaticamente da base de {formatBRL(showcase.summary.totalInvestedValueBRL)}.
                </p>
              </div>
            )}

            {/* Quick Presets (Single Row on Mobile) */}
            <div className="mt-3.5">
              <p className="mb-1.5 text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                Cenários rápidos
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {SAMPLE_SIMULATOR_PRESETS.map((preset) => {
                  const isSelected = activePreset?.id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        applyPreset(preset.amountBRL, preset.maxAssets)
                      }
                      className={cn(
                        "whitespace-nowrap rounded-xl border px-1.5 py-1.5 text-[11px] font-semibold tabular-nums transition-colors sm:px-2 sm:text-xs",
                        isSelected
                          ? "border-brand-500 bg-brand-50 text-brand-800 dark:border-brand-400 dark:bg-brand-950/50 dark:text-brand-200"
                          : "border-slate-200 bg-slate-50/80 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:bg-slate-800"
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              {activePreset && (
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {activePreset.hint}
                </p>
              )}
            </div>

            {/* Strategy Toggle (Single Row on Mobile) */}
            <div className="mt-3">
              <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-800/60">
                <button
                  type="button"
                  onClick={() => setSimStrategy("RELATIVE")}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition sm:text-xs",
                    simStrategy === "RELATIVE"
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  Proporcional (padrão)
                </button>
                <button
                  type="button"
                  onClick={() => setSimStrategy("ABSOLUTE")}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition sm:text-xs",
                    simStrategy === "ABSOLUTE"
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  Déficit R$
                </button>
              </div>
            </div>

            {/* Simulator Inputs */}
            <div className="mt-2.5 grid grid-cols-3 items-end gap-2 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label
                  htmlFor="about-sim-amount"
                  className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                >
                  Aporte (R$)
                </label>
                <input
                  id="about-sim-amount"
                  type="number"
                  min={0}
                  step="100"
                  inputMode="decimal"
                  value={simAmountInput}
                  onChange={(e) => setSimAmountInput(e.target.value)}
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-base sm:text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 sm:px-3 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="about-sim-max"
                  className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                >
                  Máx. ativos
                </label>
                <select
                  id="about-sim-max"
                  value={simMaxAssets}
                  onChange={(e) => setSimMaxAssets(Number(e.target.value))}
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-2 text-base sm:text-sm font-semibold text-slate-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 sm:px-2.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? "ativo" : "ativos"}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-4">
                <button
                  type="button"
                  onClick={() => setShowIgnoreOptions((prev) => !prev)}
                  className={cn(
                    "inline-flex h-9 w-full items-center justify-center gap-1 rounded-xl border px-2 text-xs font-semibold transition-colors sm:gap-1.5 sm:px-2.5",
                    simIgnoredClasses.length > 0 || showIgnoreOptions
                      ? "border-brand-400 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-950/40 dark:text-brand-300"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  )}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    Ignorar
                    {simIgnoredClasses.length > 0
                      ? ` (${simIgnoredClasses.length})`
                      : ""}
                  </span>
                </button>
              </div>
            </div>

            {showIgnoreOptions && (
              <div className="mt-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
                  Clique em uma classe para ignorá-la temporariamente na simulação:
                </p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                  {INVESTMENT_CLASSES.map((cls) => {
                    const ignored = simIgnoredClasses.includes(cls);
                    return (
                      <button
                        key={cls}
                        type="button"
                        onClick={() => toggleIgnoredClass(cls)}
                        className={cn(
                          "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors",
                          ignored
                            ? "border-rose-300 bg-rose-50 text-rose-700 line-through dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        )}
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor: getAssetClassColor(cls, theme),
                          }}
                        />
                        <span className="truncate">{ASSET_CLASS_LABELS[cls]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Simulator Result Summary */}
            <div className="mt-3.5 grid grid-cols-3 gap-2">
              <div className="min-w-0 rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 sm:px-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="truncate text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Alocado
                </p>
                <p className="mt-0.5 truncate text-xs font-bold tabular-nums text-emerald-700 sm:text-sm dark:text-emerald-400">
                  {formatBRL(simPlan.totalAllocatedBRL)}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 sm:px-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="truncate text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Troco
                </p>
                <p className="mt-0.5 truncate text-xs font-bold tabular-nums text-slate-900 sm:text-sm dark:text-slate-100">
                  {formatBRL(simPlan.remainingBRL)}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 sm:px-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="truncate text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Desvio
                </p>
                <p
                  className={cn(
                    "mt-0.5 truncate text-xs font-bold tabular-nums sm:text-sm",
                    simPlan.totalDriftAfterPp < simPlan.totalDriftBeforePp - 0.05
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-slate-900 dark:text-slate-100"
                  )}
                >
                  {formatPpNumber(simPlan.totalDriftBeforePp)} →{" "}
                  {formatPpNumber(simPlan.totalDriftAfterPp)} pp
                </p>
              </div>
            </div>

            {/* Simulator Suggestions List */}
            <div className="mt-3 space-y-2">
              {simPlan.suggestions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 px-3.5 py-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  {simAmountBRL <= 0
                    ? "Informe um valor para simular o rebalanceamento."
                    : "Valor insuficiente para o lote mínimo dos ativos elegíveis."}
                </div>
              ) : (
                simPlan.suggestions.map((suggestion, index) => {
                  const color = getAssetClassColor(suggestion.assetClass, theme);
                  return (
                    <div
                      key={suggestion.assetId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900/80"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold tabular-nums text-slate-400">
                            #{index + 1}
                          </span>
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {suggestion.ticker}
                          </span>
                          <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {ASSET_CLASS_LABELS[suggestion.assetClass]}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          Meta: {Math.round(suggestion.currentFillPct)}% →{" "}
                          <strong className="text-slate-700 dark:text-slate-200">
                            {Math.round(suggestion.postFillPct)}%
                          </strong>
                          {" · "}
                          {suggestion.isFractional
                            ? suggestion.currency === "USD"
                              ? `mín. US$ ${showcase.usMinInvestUSD}`
                              : "valor livre"
                            : `cota ${formatBRL(suggestion.unitPriceBRL)}`}
                        </p>
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          {formatBRL(suggestion.investBRL)}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {suggestion.assetClass === "FIXED_INCOME"
                            ? "Aplicação direta"
                            : `${formatQty(
                                suggestion.suggestedQty,
                                suggestion.assetClass
                              )} ${
                                suggestion.isFractional ? "un." : "cotas"
                              }`}
                          {suggestion.currency === "USD"
                            ? ` · ${formatUSD(suggestion.investUSD)}`
                            : ""}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {simAmountBRL > 0 && simPlan.remainingBRL > 0 && (
              <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                <strong className="text-slate-700 dark:text-slate-300">
                  Por que sobrou {formatBRL(simPlan.remainingBRL)}?
                </strong>{" "}
                O saldo restante não atingiu o valor de 1 cota inteira na B3 ou o mínimo de US$ {showcase.usMinInvestUSD} ({formatBRL(showcase.usMinInvestBRL)}) para os ativos elegíveis.
              </p>
            )}

            {/* Real Action Shortcuts */}
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
              <Link
                href="/objetivos"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Target className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                <span>Ajustar minha Alocação</span>
              </Link>
              <Link
                href="/aporte"
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700"
              >
                <Compass className="h-3.5 w-3.5" />
                <span>Abrir meu Plano de Aporte</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: CROSS-CUTTING RESOURCES */}
      {activeTab === "RECURSOS" && (
        <div className="space-y-3.5 sm:space-y-4">
          {resources.map((resource) => {
            const Icon = RESOURCE_ICONS[resource.id] ?? Sparkles;
            return (
              <section
                key={resource.id}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                          {resource.title}
                        </h2>
                        <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {resource.badge}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {resource.description}
                      </p>
                    </div>
                  </div>
                </div>

                <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {resource.bullets.map((bullet) => (
                    <li
                      key={bullet}
                      className="flex items-start gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400"
                    >
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-3 flex flex-wrap gap-2">
                  {resource.routes.map((route) => (
                    <Link
                      key={route.href}
                      href={route.href}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-1.5 text-xs font-semibold text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-50/50 dark:border-slate-800 dark:bg-slate-800/50 dark:text-brand-300 dark:hover:border-brand-700"
                    >
                      <span>{route.label}</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
