import { requireUser } from "@/lib/auth";
import { AboutView } from "@/components/about-view";

export const dynamic = "force-dynamic";

export default async function SobrePage() {
  await requireUser();

  return <AboutView />;
}
