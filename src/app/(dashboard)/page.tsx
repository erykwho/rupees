import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { loadCachedUserDividendsHomeSummary } from "@/lib/dividends-loader";
import {
  getRequiredPillars,
  normalizeDashboardConfig,
  type DashboardWidgetConfig,
} from "@/lib/domain/dashboard-config";
import type { DividendHomeSummary } from "@/lib/domain/dividends";
import type { PensionHomeSummary } from "@/lib/domain/pension";
import type { PortfolioSummary } from "@/lib/domain/types";
import {
  loadCachedUserMonthlyBudgetHomeSummary,
  type MonthlyBudgetHomeSummary,
} from "@/lib/monthly-budget-loader";
import { loadCachedUserPensionHomeSummary } from "@/lib/pension-loader";
import { loadCachedUserPendingLaunchesCounts } from "@/lib/pending-launches-loader";
import type { PendingLaunchesCounts } from "@/lib/domain/pending-launches";
import { loadCachedUserPortfolio } from "@/lib/portfolio-loader";
import {
  loadCachedUserSavingsSummary,
  projectSavingsHomeSummary,
  type SavingsHomeSummary,
} from "@/lib/savings-loader";
import {
  DashboardEmptyState,
  DashboardHeaderClient,
  DashboardPendingLaunchesAlert,
  DashboardTickerAlert,
  DashboardUsdBadge,
  DashboardWidgetSkeleton,
  StreamedAllocationOverviewWidget,
  StreamedDividendsSummaryWidget,
  StreamedMonthlyPendingWidget,
  StreamedMonthlySummaryWidget,
  StreamedPensionSummaryWidget,
  StreamedPortfolioSummaryWidget,
  StreamedRebalanceNextWidget,
  StreamedSavingsGoalsWidget,
  StreamedSavingsSummaryWidget,
} from "@/components/dashboard-stream-widgets";

export const dynamic = "force-dynamic";

async function HeaderUsdSlot({
  portfolioPromise,
}: {
  portfolioPromise: Promise<{ summary: PortfolioSummary } | null>;
}) {
  const res = await portfolioPromise;
  if (!res?.summary) return null;
  return (
    <DashboardUsdBadge
      usdBrl={res.summary.usdBrl}
      usdBrlUpdatedAt={res.summary.usdBrlUpdatedAt}
    />
  );
}

async function TickerValidationAlertSlot({
  portfolioPromise,
}: {
  portfolioPromise: Promise<{ summary: PortfolioSummary } | null>;
}) {
  const res = await portfolioPromise;
  if (!res?.summary) return null;
  return <DashboardTickerAlert summary={res.summary} />;
}

async function PendingLaunchesAlertSlot({
  pendingPromise,
}: {
  pendingPromise: Promise<PendingLaunchesCounts>;
}) {
  const counts = await pendingPromise;
  if (counts.total <= 0) return null;
  return <DashboardPendingLaunchesAlert counts={counts} />;
}

async function StreamedWidget({
  widget,
  spanFull,
  portfolioPromise,
  savingsPromise,
  monthlyPromise,
  dividendsPromise,
  pensionPromise,
}: {
  widget: DashboardWidgetConfig;
  spanFull: boolean;
  portfolioPromise: Promise<{ summary: PortfolioSummary } | null>;
  savingsPromise: Promise<SavingsHomeSummary | null>;
  monthlyPromise: Promise<MonthlyBudgetHomeSummary | null>;
  dividendsPromise: Promise<DividendHomeSummary | null>;
  pensionPromise: Promise<PensionHomeSummary | null>;
}) {
  switch (widget.id) {
    case "monthly_summary": {
      const monthlySummary = await monthlyPromise;
      if (!monthlySummary) return null;
      return (
        <StreamedMonthlySummaryWidget
          monthlySummary={monthlySummary}
          options={widget.options}
          spanFull={spanFull}
        />
      );
    }
    case "monthly_pending": {
      const monthlySummary = await monthlyPromise;
      if (!monthlySummary) return null;
      return (
        <StreamedMonthlyPendingWidget
          monthlySummary={monthlySummary}
          options={widget.options}
          spanFull={spanFull}
        />
      );
    }
    case "savings_summary": {
      const savingsSummary = await savingsPromise;
      if (!savingsSummary) return null;
      return (
        <StreamedSavingsSummaryWidget
          savingsSummary={savingsSummary}
          options={widget.options}
          spanFull={spanFull}
        />
      );
    }
    case "savings_goals": {
      const savingsSummary = await savingsPromise;
      if (!savingsSummary) return null;
      return (
        <StreamedSavingsGoalsWidget
          savingsSummary={savingsSummary}
          options={widget.options}
          spanFull={spanFull}
        />
      );
    }
    case "portfolio_summary": {
      const portfolioResult = await portfolioPromise;
      if (!portfolioResult?.summary) return null;
      return (
        <StreamedPortfolioSummaryWidget
          summary={portfolioResult.summary}
          options={widget.options}
          spanFull={spanFull}
        />
      );
    }
    case "rebalance_next": {
      const portfolioResult = await portfolioPromise;
      if (!portfolioResult?.summary) return null;
      return (
        <StreamedRebalanceNextWidget
          summary={portfolioResult.summary}
          options={widget.options}
          spanFull={spanFull}
        />
      );
    }
    case "allocation_overview": {
      const portfolioResult = await portfolioPromise;
      if (!portfolioResult?.summary) return null;
      return (
        <StreamedAllocationOverviewWidget
          summary={portfolioResult.summary}
          options={widget.options}
          spanFull={spanFull}
        />
      );
    }
    case "dividends_summary": {
      const dividendsSummary = await dividendsPromise;
      if (!dividendsSummary) return null;
      return (
        <StreamedDividendsSummaryWidget
          summary={dividendsSummary}
          options={widget.options}
          spanFull={spanFull}
        />
      );
    }
    case "pension_summary": {
      const pensionSummary = await pensionPromise;
      if (!pensionSummary) return null;
      return (
        <StreamedPensionSummaryWidget
          summary={pensionSummary}
          options={widget.options}
          spanFull={spanFull}
        />
      );
    }
  }
}

export default async function DashboardPage() {
  const user = await requireUser();
  const config = normalizeDashboardConfig(user.dashboardConfigJson);
  const required = getRequiredPillars(config);
  const activeWidgets = config.widgets.filter((widget) => widget.enabled);

  const portfolioPromise = required.longTerm
    ? loadCachedUserPortfolio(user.id)
    : Promise.resolve(null);
  const savingsPromise = required.tomorrow
    ? loadCachedUserSavingsSummary(user.id).then(projectSavingsHomeSummary)
    : Promise.resolve(null);
  const monthlyPromise = required.today
    ? loadCachedUserMonthlyBudgetHomeSummary(user.id)
    : Promise.resolve(null);
  const dividendsPromise = required.dividends
    ? loadCachedUserDividendsHomeSummary(user.id)
    : Promise.resolve(null);
  const pensionPromise = required.pension
    ? loadCachedUserPensionHomeSummary(user.id)
    : Promise.resolve(null);
  const pendingPromise = loadCachedUserPendingLaunchesCounts(user.id);

  return (
    <div className="space-y-4 sm:space-y-5">
      <DashboardHeaderClient
        showQuickTransactionButton={config.showQuickTransactionButton}
        hasLongTerm={required.longTerm}
        hasDividends={required.dividends}
        hasPension={required.pension}
        usdSlot={
          required.longTerm ? (
            <Suspense fallback={null}>
              <HeaderUsdSlot portfolioPromise={portfolioPromise} />
            </Suspense>
          ) : null
        }
      />

      <Suspense fallback={null}>
        <PendingLaunchesAlertSlot pendingPromise={pendingPromise} />
      </Suspense>

      {required.longTerm && (
        <Suspense fallback={null}>
          <TickerValidationAlertSlot portfolioPromise={portfolioPromise} />
        </Suspense>
      )}

      {activeWidgets.length === 0 ? (
        <DashboardEmptyState />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 lg:gap-4">
          {activeWidgets.map((widget, index) => {
            const isLastOdd =
              activeWidgets.length % 2 === 1 &&
              index === activeWidgets.length - 1;
            return (
              <Suspense
                key={widget.id}
                fallback={<DashboardWidgetSkeleton spanFull={isLastOdd} />}
              >
                <StreamedWidget
                  widget={widget}
                  spanFull={isLastOdd}
                  portfolioPromise={portfolioPromise}
                  savingsPromise={savingsPromise}
                  monthlyPromise={monthlyPromise}
                  dividendsPromise={dividendsPromise}
                  pensionPromise={pensionPromise}
                />
              </Suspense>
            );
          })}
        </div>
      )}
    </div>
  );
}
