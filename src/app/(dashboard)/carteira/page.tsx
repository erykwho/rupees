import { requireUser } from "@/lib/auth";
import { loadCachedUserAssetDividendMetrics } from "@/lib/dividends-loader";
import { loadCachedUserPortfolio } from "@/lib/portfolio-loader";
import { PortfolioManager } from "@/components/portfolio-manager";

export const dynamic = "force-dynamic";

export default async function CarteiraPage() {
  const user = await requireUser();
  const dividendMetricsPromise = loadCachedUserAssetDividendMetrics(user.id);
  const { summary } = await loadCachedUserPortfolio(user.id);

  return (
    <PortfolioManager
      initialSummary={summary}
      dividendMetricsPromise={dividendMetricsPromise}
    />
  );
}
