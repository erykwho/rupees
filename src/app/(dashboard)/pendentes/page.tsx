import { requireUser } from "@/lib/auth";
import { loadCachedUserPendingLaunchesPageData } from "@/lib/pending-launches-loader";
import { PendingLaunchesView } from "@/components/pending-launches-view";

export const dynamic = "force-dynamic";

export default async function PendentesPage() {
  const user = await requireUser();
  const data = await loadCachedUserPendingLaunchesPageData(user.id);

  return <PendingLaunchesView initialData={data} />;
}
