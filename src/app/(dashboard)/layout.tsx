import { redirect } from "next/navigation";
import { getUnlockCookieExpirationMs } from "@/lib/app-lock";
import { getAuthenticatedSessionAndUser, signOut } from "@/lib/auth";
import { loadCachedUserPendingLaunchesCounts } from "@/lib/pending-launches-loader";
import { AppShell } from "@/components/app-shell";
import { NetworkStatusProvider } from "@/components/network-status-provider";
import { UndoRedoProvider } from "@/components/undo-redo-provider";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const resolved = await getAuthenticatedSessionAndUser();
  if (!resolved?.session?.user?.email) {
    redirect("/login");
  }

  const { session, dbUser } = resolved;
  const appLockEnabled = Boolean(dbUser.appLockEnabled);
  let appLockExpiresAtMs: number | null = null;

  if (appLockEnabled) {
    appLockExpiresAtMs = await getUnlockCookieExpirationMs(dbUser.id);
    if (appLockExpiresAtMs === null) {
      redirect("/unlock");
    }
  }

  const pendingCounts = await loadCachedUserPendingLaunchesCounts(dbUser.id);

  async function handleSignOut() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <NetworkStatusProvider
      userId={dbUser.id}
      appLockEnabled={appLockEnabled}
      initialAppLockExpiresAtMs={appLockExpiresAtMs}
    >
      <UndoRedoProvider
        userKey={dbUser.id}
        serverNowIso={new Date().toISOString()}
      >
        <AppShell
          user={{
            name: session.user.name,
            email: session.user.email,
            image: session.user.image,
          }}
          appLockEnabled={appLockEnabled}
          pendingCount={pendingCounts.total}
          signOutAction={handleSignOut}
        >
          {children}
        </AppShell>
      </UndoRedoProvider>
    </NetworkStatusProvider>
  );
}
