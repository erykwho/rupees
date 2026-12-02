"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  LayoutGrid,
  Plus,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import type {
  DashboardConfig,
  DashboardWidgetConfig,
} from "@/lib/domain/dashboard-config";
import type { DividendHomeSummary } from "@/lib/domain/dividends";
import type { PensionHomeSummary } from "@/lib/domain/pension";
import type { SavingsSummary } from "@/lib/domain/savings";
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
import { usePersistOfflineSnapshot } from "@/lib/offline/snapshot-hooks";
import { cn } from "@/lib/utils";

interface DashboardViewProps {
  config: DashboardConfig;
  initialPortfolioSummary: PortfolioSummary | null;
  savingsSummary: SavingsSummary | null;
  monthlySummary: MonthlyBudgetHomeSummary | null;
  dividendsSummary?: DividendHomeSummary | null;
  pensionSummary?: PensionHomeSummary | null;
}

export function DashboardView({
  config,
  initialPortfolioSummary,
  savingsSummary,
  monthlySummary,
  dividendsSummary = null,
  pensionSummary = null,
}: DashboardViewProps) {
  const router = useRouter();
  const { theme } = useTheme();
  const { isPrivate } = usePrivacy();
  const { userId, isOffline } = useNetworkStatus();

  const [overridePortfolio, setOverridePortfolio] = useState<{
    base: PortfolioSummary | null;
    value: PortfolioSummary;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const portfolioSummary =
    overridePortfolio && overridePortfolio.base === initialPortfolioSummary
      ? overridePortfolio.value
      : initialPortfolioSummary;

  usePersistOfflineSnapshot(userId, "home-summary", {
    portfolioSummary,
    savingsSummary,
    monthlySummary,
    dividendsSummary,
    pensionSummary,
  });

  const activeWidgets = useMemo(
    () => config.widgets.filter((widget) => widget.enabled),
    [config.widgets]
  );

  const tickerValidationIssues = useMemo(() => {
    if (!portfolioSummary) return [];
    return portfolioSummary.assets.filter(
      (a) =>
        isVariableIncomeClass(a.assetClass) &&
        a.tickerValidationStatus !== "VERIFIED"
    );
  }, [portfolioSummary]);

  async function handleRefresh() {
    if (isOffline) return;
    setRefreshing(true);
    try {
      if (portfolioSummary) {
        const res = await resilientFetch("/api/portfolio?refresh=1");
        if (res.ok) {
          const data = (await res.json()) as { summary?: PortfolioSummary };
          if (data.summary) {
            setOverridePortfolio({
              base: initialPortfolioSummary,
              value: data.summary,
            });
          }
        }
      }
      router.refresh();
    } catch {
      // Surface via global NetworkStatusBar
    } finally {
      setRefreshing(false);
    }
  }

  const usdTooltip = portfolioSummary?.usdBrlUpdatedAt
    ? `Dólar atualizado às ${new Date(
        portfolioSummary.usdBrlUpdatedAt
      ).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      })}`
    : "Cotação atual do dólar";

  function renderWidget(widget: DashboardWidgetConfig, spanFull: boolean) {
    switch (widget.id) {
      case "monthly_summary":
        if (!monthlySummary) return null;
        return (
          <MonthlySummaryWidget
            key={widget.id}
            monthlySummary={monthlySummary}
            options={widget.options}
            isPrivate={isPrivate}
            spanFull={spanFull}
          />
        );
      case "monthly_pending":
        if (!monthlySummary) return null;
        return (
          <MonthlyPendingWidget
            key={widget.id}
            monthlySummary={monthlySummary}
            options={widget.options}
            isPrivate={isPrivate}
            spanFull={spanFull}
          />
        );
      case "savings_summary":
        if (!savingsSummary) return null;
        return (
          <SavingsSummaryWidget
            key={widget.id}
            savingsSummary={savingsSummary}
            options={widget.options}
            isPrivate={isPrivate}
            spanFull={spanFull}
          />
        );
      case "savings_goals":
        if (!savingsSummary) return null;
        return (
          <SavingsGoalsWidget
            key={widget.id}
            savingsSummary={savingsSummary}
            options={widget.options}
            isPrivate={isPrivate}
            spanFull={spanFull}
          />
        );
      case "portfolio_summary":
        if (!portfolioSummary) return null;
        return (
          <PortfolioSummaryWidget
            key={widget.id}
            summary={portfolioSummary}
            options={widget.options}
            isPrivate={isPrivate}
            spanFull={spanFull}
          />
        );
      case "rebalance_next":
        if (!portfolioSummary) return null;
        return (
          <RebalanceNextWidget
            key={widget.id}
            summary={portfolioSummary}
            options={widget.options}
            isPrivate={isPrivate}
            theme={theme}
            spanFull={spanFull}
          />
        );
      case "allocation_overview":
        if (!portfolioSummary) return null;
        return (
          <AllocationOverviewWidget
            key={widget.id}
            summary={portfolioSummary}
            options={widget.options}
            theme={theme}
            spanFull={spanFull}
          />
        );
      case "dividends_summary":
        if (!dividendsSummary) return null;
        return (
          <DividendsSummaryWidget
            key={widget.id}
            summary={dividendsSummary}
            options={widget.options}
            isPrivate={isPrivate}
            theme={theme}
            spanFull={spanFull}
          />
        );
      case "pension_summary":
        if (!pensionSummary) return null;
        return (
          <PensionSummaryWidget
            key={widget.id}
            summary={pensionSummary}
            options={widget.options}
            isPrivate={isPrivate}
            spanFull={spanFull}
          />
        );
    }
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Adaptive Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 sm:flex sm:items-baseline sm:gap-2.5">
          <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
            Visão Geral
          </h1>
          {portfolioSummary && (
            <span
              title={usdTooltip}
              className="block font-mono text-[11px] text-slate-400 tabular-nums sm:inline sm:text-xs dark:text-slate-500"
            >
              USD {formatBRL(portfolioSummary.usdBrl)}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            title={
              portfolioSummary ? "Atualizar cotações e dados" : "Atualizar dados"
            }
            aria-label={
              portfolioSummary ? "Atualizar cotações e dados" : "Atualizar dados"
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
            />
          </button>

          <Link
            href="/configuracoes"
            title="Configurar Visão Geral"
            aria-label="Configurar Visão Geral"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </Link>

          {config.showQuickTransactionButton && (
            <Link
              href="/lancamentos?novo=1"
              className="inline-flex h-8 items-center gap-1 rounded-xl bg-brand-600 px-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700 sm:px-3"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Lançamento</span>
            </Link>
          )}
        </div>
      </div>

      {/* Compact Ticker Validation Alert (always visible when Long-Term is active and issues exist) */}
      {tickerValidationIssues.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/80 px-3.5 py-2.5 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span className="truncate">
              Ticker pendente/inválido:{" "}
              <strong className="font-mono">
                {tickerValidationIssues.map((a) => a.ticker).join(", ")}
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
      )}

      {/* Configurable Modular Feed — 1 col mobile, 2 cols desktop, last odd card spans full width */}
      {activeWidgets.length === 0 ? (
        <section className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center shadow-2xs dark:border-slate-700 dark:bg-slate-900">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
            <LayoutGrid className="h-5 w-5" />
          </span>
          <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
            Sua Visão Geral está vazia
          </h2>
          <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
            Escolha os blocos de Hoje, Amanhã e Longo Prazo que fazem sentido
            para o seu dia a dia.
          </p>
          <Link
            href="/configuracoes"
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Personalizar Visão Geral</span>
          </Link>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 lg:gap-4">
          {activeWidgets.map((widget, index) => {
            const isLastOdd =
              activeWidgets.length % 2 === 1 &&
              index === activeWidgets.length - 1;
            return renderWidget(widget, isLastOdd);
          })}
        </div>
      )}
    </div>
  );
}
