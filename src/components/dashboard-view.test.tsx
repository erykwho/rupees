import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultDashboardConfig } from "@/lib/domain/dashboard-config";

const { putSnapshotSpy, usePersistOfflineSnapshotSpy } = vi.hoisted(() => ({
  putSnapshotSpy: vi.fn().mockResolvedValue(undefined),
  usePersistOfflineSnapshotSpy: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock("@/components/theme-provider", () => ({
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}));

vi.mock("@/components/privacy-provider", () => ({
  usePrivacy: () => ({ isPrivate: false, togglePrivacy: vi.fn() }),
}));

vi.mock("@/components/network-status-provider", () => ({
  useNetworkStatus: () => ({
    userId: "user-1",
    isOffline: false,
    isSlowMode: false,
    isLockedOffline: false,
    outboxCount: 0,
    isSyncing: false,
    enqueueOfflineMutation: vi.fn(),
  }),
}));

vi.mock("@/lib/offline/db", () => ({
  putSnapshot: putSnapshotSpy,
  getSnapshot: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/offline/snapshot-hooks", () => ({
  usePersistOfflineSnapshot: usePersistOfflineSnapshotSpy,
}));

import { DashboardView } from "@/components/dashboard-view";

describe("DashboardView offline snapshot regression", () => {
  beforeEach(() => {
    putSnapshotSpy.mockClear();
    usePersistOfflineSnapshotSpy.mockClear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("makes 0 offline snapshot calls and stabilizes render count at 1", () => {
    let renderCount = 0;
    const config = createDefaultDashboardConfig();

    function TrackedDashboard() {
      renderCount += 1;
      return (
        <DashboardView
          config={config}
          initialPortfolioSummary={null}
          savingsSummary={null}
          monthlySummary={null}
          dividendsSummary={null}
          pensionSummary={null}
        />
      );
    }

    const html = renderToStaticMarkup(<TrackedDashboard />);

    expect(html).toContain("Visão Geral");
    expect(renderCount).toBe(1);
    expect(usePersistOfflineSnapshotSpy).not.toHaveBeenCalled();
    expect(putSnapshotSpy).not.toHaveBeenCalled();
  });
});
