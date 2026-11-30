import { requireUser } from "@/lib/auth";
import { loadCachedUserPension } from "@/lib/pension-loader";
import { PensionView } from "@/components/pension-view";

export const dynamic = "force-dynamic";

export default async function PrevidenciaPage() {
  const user = await requireUser();
  const loaded = await loadCachedUserPension(user.id);
  return <PensionView initialData={loaded.data} />;
}
