import { requireUser } from "@/lib/auth";
import { normalizeDashboardConfig } from "@/lib/domain/dashboard-config";
import { SettingsView } from "@/components/settings-view";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();
  const initialConfig = normalizeDashboardConfig(user.dashboardConfigJson);

  return (
    <SettingsView
      initialConfig={initialConfig}
      appLockEnabled={user.appLockEnabled}
    />
  );
}
