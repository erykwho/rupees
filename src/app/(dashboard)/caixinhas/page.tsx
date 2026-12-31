import { requireUser } from "@/lib/auth";
import { loadCachedUserPendingLaunchesCounts } from "@/lib/pending-launches-loader";
import { loadCachedUserSavingsSummary } from "@/lib/savings-loader";
import { SavingsView } from "@/components/savings-view";

export const dynamic = "force-dynamic";

export default async function CaixinhasPage() {
  const user = await requireUser();
  const [summary, pendingCounts] = await Promise.all([
    loadCachedUserSavingsSummary(user.id),
    loadCachedUserPendingLaunchesCounts(user.id),
  ]);

  return (
    <SavingsView
      initialSummary={summary}
      pendingSavingsCount={pendingCounts.savings}
    />
  );
}
