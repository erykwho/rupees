import { requireUser } from "@/lib/auth";
import { loadCachedUserDividends } from "@/lib/dividends-loader";
import { DividendsView } from "@/components/dividends-view";

export const dynamic = "force-dynamic";

export default async function ProventosPage() {
  const user = await requireUser();
  const { data } = await loadCachedUserDividends(user.id);

  return <DividendsView initialData={data} />;
}
