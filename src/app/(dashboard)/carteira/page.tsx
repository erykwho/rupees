import { requireUser } from "@/lib/auth";
import { loadCachedUserAssetDividendMetrics } from "@/lib/dividends-loader";
import { loadCachedUserPortfolio } from "@/lib/portfolio-loader";
import { PortfolioManager } from "@/components/portfolio-manager";

export const dynamic = "force-dynamic";

export default async function CarteiraPage() {
  const user = await requireUser();
  const [{ summary }, dividendMetrics] = await Promise.all([
    loadCachedUserPortfolio(user.id),
    loadCachedUserAssetDividendMetrics(user.id),
  ]);

  return (
    <PortfolioManager
      initialSummary={summary}
      dividendMetrics={dividendMetrics}
    />
  );
}
