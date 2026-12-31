import { requireUser } from "@/lib/auth";
import { loadCachedUserPendingLaunchesCounts } from "@/lib/pending-launches-loader";
import { loadCachedUserPortfolio } from "@/lib/portfolio-loader";
import { ContributionPlanner } from "@/components/contribution-planner";

export const dynamic = "force-dynamic";

export default async function AportePage(props: {
  searchParams?: Promise<{ valor?: string; modo?: string }>;
}) {
  const user = await requireUser();
  const [{ summary, taxContext }, pendingCounts, resolvedParams] =
    await Promise.all([
      loadCachedUserPortfolio(user.id),
      loadCachedUserPendingLaunchesCounts(user.id),
      props.searchParams ??
        Promise.resolve<{ valor?: string; modo?: string }>({}),
    ]);

  const rawValor = resolvedParams?.valor?.replace(",", ".");
  const parsedValor = rawValor ? Number(rawValor) : NaN;
  const initialAmountBRL =
    Number.isFinite(parsedValor) && parsedValor >= 0 ? parsedValor : undefined;
  const initialMode =
    resolvedParams?.modo === "tax-aware" ? "TAX_AWARE" : "BUY_ONLY";

  return (
    <ContributionPlanner
      initialSummary={summary}
      initialTaxContext={taxContext}
      initialAmountBRL={initialAmountBRL}
      initialMode={initialMode}
      initialPendingLongTermCount={pendingCounts.longTerm}
    />
  );
}
