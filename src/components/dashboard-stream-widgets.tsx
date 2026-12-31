"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  LayoutGrid,
  Plus,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import type { DashboardWidgetConfig } from "@/lib/domain/dashboard-config";
import type { DividendHomeSummary } from "@/lib/domain/dividends";
import type { PendingLaunchesCounts } from "@/lib/domain/pending-launches";
import type { PensionHomeSummary } from "@/lib/domain/pension";
import type { SavingsHomeSummary } from "@/lib/savings-loader";
import {
  formatBRL,
  isVariableIncomeClass,
  type PortfolioSummary,
} from "@/lib/domain/types";
import type { MonthlyBudgetHomeSummary } from "@/lib/monthly-budget-loader";
import {
  MonthlyPendingWidget,
  MonthlySummaryWidget,
} from "@/components/dashboard-widgets/monthly-widgets";
import { PensionSummaryWidget } from "@/components/dashboard-widgets/pension-widget";
import {
  AllocationOverviewWidget,
  DividendsSummaryWidget,
  PortfolioSummaryWidget,
  RebalanceNextWidget,
} from "@/components/dashboard-widgets/portfolio-widgets";
import {
  SavingsGoalsWidget,
  SavingsSummaryWidget,
} from "@/components/dashboard-widgets/savings-widgets";
import { useNetworkStatus } from "@/components/network-status-provider";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import { resilientFetch } from "@/lib/offline/resilient-fetch";
import { cn } from "@/lib/utils";

export function DashboardHeaderClient({
  showQuickTransactionButton,
  hasLongTerm,
  hasDividends = false,
  hasPension = false,
  usdSlot,
}: {
  showQuickTransactionButton: boolean;
  hasLongTerm: boolean;
  hasDividends?: boolean;
  hasPension?: boolean;
  usdSlot?: React.ReactNode;
}) {
  const router = useRouter();
  const [isPending, startRefreshTransition] = useTransition();
  const { isOffline } = useNetworkStatus();
  const [fetching, setFetching] = useState(false);

  const refreshing = fetching || isPending;

  async function handleRefresh() {
    if (isOffline) return;
    setFetching(true);
    try {
      const jobs: Promise<unknown>[] = [];
      if (hasLongTerm) jobs.push(resilientFetch("/api/portfolio?refresh=1"));
      if (hasDividends) jobs.push(resilientFetch("/api/dividends?refresh=1"));
      if (hasPension) jobs.push(resilientFetch("/api/pension?refresh=1"));
      if (jobs.length > 0) {
        await Promise.allSettled(jobs);
      }
      startRefreshTransition(() => {
        router.refresh();
      });
    } catch {
      // Surface via global NetworkStatusBar
    } finally {
      setFetching(false);
    }
  }

  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0 sm:flex sm:items-baseline sm:gap-2.5">
        <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
          Visão Geral
        </h1>
        {usdSlot}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing || isOffline}
          title={
            isOffline
              ? "Atualização indisponível offline"
              : hasLongTerm
                ? "Atualizar cotações e dados"
                : "Atualizar dados"
          }
          aria-label={
            hasLongTerm ? "Atualizar cotações e dados" : "Atualizar dados"
          }
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
          />
        </button>

        <Link
          href="/configuracoes"
          title="Configurar Visão Geral"
          aria-label="Configurar Visão Geral"
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </Link>

        {showQuickTransactionButton && (
          <Link
            href="/lancamentos?novo=1"
            className="inline-flex h-9 items-center gap-1 rounded-xl bg-brand-600 px-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700 sm:px-3"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">Lançamento</span>
          </Link>
        )}
      </div>
    </div>
  );
}

export function DashboardUsdBadge({
  usdBrl,
  usdBrlUpdatedAt,
}: {
  usdBrl: number;
  usdBrlUpdatedAt?: string | null;
}) {
  const usdTooltip = usdBrlUpdatedAt
    ? `Dólar atualizado às ${new Date(usdBrlUpdatedAt).toLocaleTimeString(
        "pt-BR",
        {
          hour: "2-digit",
          minute: "2-digit",
        }
      )}`
    : "Cotação atual do dólar";

  return (
    <span
      title={usdTooltip}
      className="block font-mono text-[11px] text-slate-400 tabular-nums sm:inline sm:text-xs dark:text-slate-500"
    >
      USD {formatBRL(usdBrl)}
    </span>
  );
}

export function DashboardTickerAlert({
  summary,
}: {
  summary: PortfolioSummary;
}) {
  const issues = summary.assets.filter(
    (a) =>
      isVariableIncomeClass(a.assetClass) &&
      a.tickerValidationStatus !== "VERIFIED"
  );
  if (issues.length === 0) return null;

  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/80 px-3.5 py-2.5 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
      <div className="flex min-w-0 items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
        <span className="truncate">
          Ticker pendente/inválido:{" "}
          <strong className="font-mono">
            {issues.map((a) => a.ticker).join(", ")}
          </strong>
        </span>
      </div>
      <Link
        href="/carteira"
        className="inline-flex shrink-0 items-center gap-1 font-semibold text-rose-700 hover:underline dark:text-rose-300"
      >
        Revisar
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

export function DashboardPendingLaunchesAlert({
  counts,
}: {
  counts: PendingLaunchesCounts;
}) {
  if (counts.total <= 0) return null;

  const breakdownParts: string[] = [];
  if (counts.longTerm > 0) {
    breakdownParts.push(`${counts.longTerm} Longo Prazo`);
  }
  if (counts.savings > 0) {
    breakdownParts.push(
      `${counts.savings} ${counts.savings === 1 ? "Caixinha" : "Caixinhas"}`
    );
  }

  return (
    <div className="flex items-center justify-between gap-2.5 rounded-xl border border-amber-200/90 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200">
      <div className="flex min-w-0 items-center gap-2">
        <CalendarClock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0 truncate">
          <span className="font-semibold">
            {counts.total}{" "}
            {counts.total === 1
              ? "lançamento pendente"
              : "lançamentos pendentes"}
          </span>
          {breakdownParts.length > 0 && (
            <span className="ml-1.5 text-amber-800/80 dark:text-amber-300/80">
              · {breakdownParts.join(" · ")}
            </span>
          )}
        </div>
      </div>
      <Link
        href="/pendentes"
        className="inline-flex shrink-0 items-center gap-1 font-semibold text-amber-800 hover:underline dark:text-amber-300"
      >
        Confirmar
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

export function DashboardEmptyState() {
  return (
    <section className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center shadow-2xs dark:border-slate-700 dark:bg-slate-900">
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
        <LayoutGrid className="h-5 w-5" />
      </span>
      <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
        Sua Visão Geral está vazia
      </h2>
      <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
        Escolha os blocos de Hoje, Amanhã e Longo Prazo que fazem sentido para o
        seu dia a dia.
      </p>
      <Link
        href="/configuracoes"
        className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        <span>Personalizar Visão Geral</span>
      </Link>
    </section>
  );
}

export function DashboardWidgetSkeleton({ spanFull }: { spanFull: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "h-52 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900",
        spanFull && "lg:col-span-2"
      )}
    >
      <div className="h-4 w-32 rounded-md bg-slate-200/80 dark:bg-slate-800" />
      <div className="mt-4 h-7 w-40 rounded-lg bg-slate-200/80 dark:bg-slate-800" />
      <div className="mt-6 grid grid-cols-2 gap-3">
        <div className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800/70" />
        <div className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800/70" />
      </div>
    </div>
  );
}

type WidgetOptionsFor<Id extends DashboardWidgetConfig["id"]> = Extract<
  DashboardWidgetConfig,
  { id: Id }
>["options"];

export function StreamedMonthlySummaryWidget({
  monthlySummary,
  options,
  spanFull,
}: {
  monthlySummary: MonthlyBudgetHomeSummary;
  options: WidgetOptionsFor<"monthly_summary">;
  spanFull: boolean;
}) {
  const { isPrivate } = usePrivacy();
  return (
    <MonthlySummaryWidget
      monthlySummary={monthlySummary}
      options={options}
      isPrivate={isPrivate}
      spanFull={spanFull}
    />
  );
}

export function StreamedMonthlyPendingWidget({
  monthlySummary,
  options,
  spanFull,
}: {
  monthlySummary: MonthlyBudgetHomeSummary;
  options: WidgetOptionsFor<"monthly_pending">;
  spanFull: boolean;
}) {
  const { isPrivate } = usePrivacy();
  return (
    <MonthlyPendingWidget
      monthlySummary={monthlySummary}
      options={options}
      isPrivate={isPrivate}
      spanFull={spanFull}
    />
  );
}

export function StreamedSavingsSummaryWidget({
  savingsSummary,
  options,
  spanFull,
}: {
  savingsSummary: SavingsHomeSummary;
  options: WidgetOptionsFor<"savings_summary">;
  spanFull: boolean;
}) {
  const { isPrivate } = usePrivacy();
  return (
    <SavingsSummaryWidget
      savingsSummary={savingsSummary}
      options={options}
      isPrivate={isPrivate}
      spanFull={spanFull}
    />
  );
}

export function StreamedSavingsGoalsWidget({
  savingsSummary,
  options,
  spanFull,
}: {
  savingsSummary: SavingsHomeSummary;
  options: WidgetOptionsFor<"savings_goals">;
  spanFull: boolean;
}) {
  const { isPrivate } = usePrivacy();
  return (
    <SavingsGoalsWidget
      savingsSummary={savingsSummary}
      options={options}
      isPrivate={isPrivate}
      spanFull={spanFull}
    />
  );
}

export function StreamedPortfolioSummaryWidget({
  summary,
  options,
  spanFull,
}: {
  summary: PortfolioSummary;
  options: WidgetOptionsFor<"portfolio_summary">;
  spanFull: boolean;
}) {
  const { isPrivate } = usePrivacy();
  return (
    <PortfolioSummaryWidget
      summary={summary}
      options={options}
      isPrivate={isPrivate}
      spanFull={spanFull}
    />
  );
}

export function StreamedRebalanceNextWidget({
  summary,
  options,
  spanFull,
}: {
  summary: PortfolioSummary;
  options: WidgetOptionsFor<"rebalance_next">;
  spanFull: boolean;
}) {
  const { isPrivate } = usePrivacy();
  const { theme } = useTheme();
  return (
    <RebalanceNextWidget
      summary={summary}
      options={options}
      isPrivate={isPrivate}
      theme={theme}
      spanFull={spanFull}
    />
  );
}

export function StreamedAllocationOverviewWidget({
  summary,
  options,
  spanFull,
}: {
  summary: PortfolioSummary;
  options: WidgetOptionsFor<"allocation_overview">;
  spanFull: boolean;
}) {
  const { theme } = useTheme();
  return (
    <AllocationOverviewWidget
      summary={summary}
      options={options}
      theme={theme}
      spanFull={spanFull}
    />
  );
}

export function StreamedDividendsSummaryWidget({
  summary,
  options,
  spanFull,
}: {
  summary: DividendHomeSummary;
  options: WidgetOptionsFor<"dividends_summary">;
  spanFull: boolean;
}) {
  const { isPrivate } = usePrivacy();
  const { theme } = useTheme();
  return (
    <DividendsSummaryWidget
      summary={summary}
      options={options}
      isPrivate={isPrivate}
      theme={theme}
      spanFull={spanFull}
    />
  );
}

export function StreamedPensionSummaryWidget({
  summary,
  options,
  spanFull,
}: {
  summary: PensionHomeSummary;
  options: WidgetOptionsFor<"pension_summary">;
  spanFull: boolean;
}) {
  const { isPrivate } = usePrivacy();
  return (
    <PensionSummaryWidget
      summary={summary}
      options={options}
      isPrivate={isPrivate}
      spanFull={spanFull}
    />
  );
}
