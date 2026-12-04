import { requireUser } from "@/lib/auth";
import { loadCachedUserDividendsHomeSummary } from "@/lib/dividends-loader";
import {
  getRequiredPillars,
  normalizeDashboardConfig,
} from "@/lib/domain/dashboard-config";
import { loadCachedUserMonthlyBudgetHomeSummary } from "@/lib/monthly-budget-loader";
import { loadCachedUserPensionHomeSummary } from "@/lib/pension-loader";
import { loadCachedUserPortfolio } from "@/lib/portfolio-loader";
import {
  loadCachedUserSavingsSummary,
  projectSavingsHomeSummary,
} from "@/lib/savings-loader";
import { DashboardView } from "@/components/dashboard-view";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireUser();
  const config = normalizeDashboardConfig(user.dashboardConfigJson);
  const required = getRequiredPillars(config);

  const [
    portfolioResult,
    savingsSummary,
    monthlySummary,
    dividendsSummary,
    pensionSummary,
  ] = await Promise.all([
    required.longTerm
      ? loadCachedUserPortfolio(user.id)
      : Promise.resolve(null),
    required.tomorrow
      ? loadCachedUserSavingsSummary(user.id).then(projectSavingsHomeSummary)
      : Promise.resolve(null),
    required.today
      ? loadCachedUserMonthlyBudgetHomeSummary(user.id)
      : Promise.resolve(null),
    required.dividends
      ? loadCachedUserDividendsHomeSummary(user.id)
      : Promise.resolve(null),
    required.pension
      ? loadCachedUserPensionHomeSummary(user.id)
      : Promise.resolve(null),
  ]);

  return (
    <DashboardView
      config={config}
      initialPortfolioSummary={portfolioResult?.summary ?? null}
      savingsSummary={savingsSummary}
      monthlySummary={monthlySummary}
      dividendsSummary={dividendsSummary}
      pensionSummary={pensionSummary}
    />
  );
}
