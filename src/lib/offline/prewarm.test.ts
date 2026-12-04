import { afterEach, describe, expect, it, vi } from "vitest";
import * as offlineDb from "@/lib/offline/db";
import {
  CORE_PREWARM_ROUTES,
  FULL_PREWARM_ROUTES,
  PREWARM_COOLDOWN_MS,
  computeRoutesToAutoPrewarm,
  maybeRunBackgroundPrewarm,
  prewarmOfflineRoutes,
  shouldRunAutoPrewarm,
} from "@/lib/offline/prewarm";

describe("offline two-tier pre-warming guards and execution", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("plans all 13 routes in Tier 1 -> Tier 2 order when outside cooldown or never prewarmed", () => {
    const now = Date.parse("2026-12-02T12:00:00.000Z");

    const routes = computeRoutesToAutoPrewarm({
      isOnline: true,
      isLockedOffline: false,
      prewarmEnabled: true,
      connectionHint: { effectiveType: "4g", saveData: false },
      lastPrewarmAt: null,
      cachedRoutes: [],
      nowMs: now,
    });

    expect(routes).toEqual([...FULL_PREWARM_ROUTES]);
    expect(routes.slice(0, CORE_PREWARM_ROUTES.length)).toEqual([
      ...CORE_PREWARM_ROUTES,
    ]);
    expect(routes).toContain("/eventos");
  });

  it("fills missing routes immediately even within cooldown (e.g. right after a deploy), and skips once all 13 are cached", () => {
    const now = Date.parse("2026-12-02T12:00:00.000Z");
    const recent = new Date(now - 60_000).toISOString();

    // Only "/" cached (e.g. right after initial open) -> fills remaining 12 routes
    const missing = computeRoutesToAutoPrewarm({
      isOnline: true,
      isLockedOffline: false,
      prewarmEnabled: true,
      connectionHint: { effectiveType: "4g" },
      lastPrewarmAt: recent,
      cachedRoutes: ["/"],
      nowMs: now,
    });
    expect(missing).toHaveLength(FULL_PREWARM_ROUTES.length - 1);
    expect(missing[0]).toBe("/mes");
    expect(missing).not.toContain("/");

    // All 13 routes cached and within cooldown -> skips completely
    expect(
      computeRoutesToAutoPrewarm({
        isOnline: true,
        isLockedOffline: false,
        prewarmEnabled: true,
        connectionHint: { effectiveType: "4g" },
        lastPrewarmAt: recent,
        cachedRoutes: [...FULL_PREWARM_ROUTES],
        nowMs: now,
      })
    ).toEqual([]);

    // Past cooldown -> refreshes all 13 routes
    expect(
      shouldRunAutoPrewarm({
        isOnline: true,
        isLockedOffline: false,
        prewarmEnabled: true,
        connectionHint: null,
        lastPrewarmAt: new Date(now - PREWARM_COOLDOWN_MS - 1000).toISOString(),
        cachedRoutes: [...FULL_PREWARM_ROUTES],
        nowMs: now,
      })
    ).toBe(true);
  });

  it("skips auto-prewarm when offline, locked, disabled, or on slow/saveData connections", () => {
    const now = Date.parse("2026-12-02T12:00:00.000Z");

    expect(
      shouldRunAutoPrewarm({
        isOnline: false,
        isLockedOffline: false,
        prewarmEnabled: true,
        connectionHint: null,
        lastPrewarmAt: null,
        nowMs: now,
      })
    ).toBe(false);

    expect(
      shouldRunAutoPrewarm({
        isOnline: true,
        isLockedOffline: true,
        prewarmEnabled: true,
        connectionHint: null,
        lastPrewarmAt: null,
        nowMs: now,
      })
    ).toBe(false);

    expect(
      shouldRunAutoPrewarm({
        isOnline: true,
        isLockedOffline: false,
        prewarmEnabled: false,
        connectionHint: null,
        lastPrewarmAt: null,
        nowMs: now,
      })
    ).toBe(false);

    expect(
      shouldRunAutoPrewarm({
        isOnline: true,
        isLockedOffline: false,
        prewarmEnabled: true,
        connectionHint: { effectiveType: "2g" },
        lastPrewarmAt: null,
        nowMs: now,
      })
    ).toBe(false);

    expect(
      shouldRunAutoPrewarm({
        isOnline: true,
        isLockedOffline: false,
        prewarmEnabled: true,
        connectionHint: { effectiveType: "4g", saveData: true },
        lastPrewarmAt: null,
        nowMs: now,
      })
    ).toBe(false);
  });

  it("warms routes with bounded concurrency and aborts early on 423/401", async () => {
    const visited: string[] = [];
    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const route = String(input);
      visited.push(route);
      if (route === "/caixinhas") {
        return new Response("", { status: 423 });
      }
      return new Response("<html></html>", { status: 200 });
    });

    const succeeded = await prewarmOfflineRoutes({
      routes: CORE_PREWARM_ROUTES,
      concurrency: 1,
      fetchImpl: mockFetch,
    });

    expect(visited).toEqual(["/", "/mes", "/caixinhas"]);
    expect(succeeded).toEqual(["/", "/mes"]);
  });

  it("supports concurrent batching (concurrency = 2) and completes all routes cleanly", async () => {
    const visited: string[] = [];
    const mockFetch: typeof fetch = vi.fn(async (input) => {
      visited.push(String(input));
      return new Response("<html></html>", { status: 200 });
    });

    const succeeded = await prewarmOfflineRoutes({
      routes: CORE_PREWARM_ROUTES,
      concurrency: 2,
      markComplete: false,
      fetchImpl: mockFetch,
    });

    expect(visited).toHaveLength(CORE_PREWARM_ROUTES.length);
    expect(new Set(succeeded)).toEqual(new Set(CORE_PREWARM_ROUTES));
  });

  it("merges liveCachedRoutes when skipRoutes skips '/' so all 13 routes are recorded, lastPrewarmAt is written, and the 30-min cooldown holds", async () => {
    let persistedMeta: offlineDb.OfflinePrewarmMeta = {
      lastPrewarmAt: null,
      cachedRoutes: [],
    };
    vi.spyOn(offlineDb, "readPrewarmMeta").mockImplementation(
      async () => persistedMeta
    );
    const writeSpy = vi
      .spyOn(offlineDb, "writePrewarmMeta")
      .mockImplementation(async (next) => {
        persistedMeta = next;
      });

    // Simulate Cache Storage initially containing only "/" (from the live initial navigation)
    const liveCacheUrls = new Set<string>(["https://rupees.test/"]);
    vi.stubGlobal("caches", {
      keys: async () => ["rupees-pages-user-1-v1"],
      open: async () => ({
        keys: async () =>
          Array.from(liveCacheUrls).map((href) => new Request(href)),
      }),
    });

    const tier2Routes = new Set<string>(
      FULL_PREWARM_ROUTES.slice(CORE_PREWARM_ROUTES.length)
    );
    let activeTier2InFlight = 0;
    let maxTier2InFlight = 0;
    const fetchedRoutes: string[] = [];

    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const route = String(input);
      fetchedRoutes.push(route);
      if (tier2Routes.has(route)) {
        activeTier2InFlight += 1;
        maxTier2InFlight = Math.max(maxTier2InFlight, activeTier2InFlight);
      }
      await new Promise((r) => setTimeout(r, 5));
      if (tier2Routes.has(route)) {
        activeTier2InFlight -= 1;
      }
      liveCacheUrls.add(`https://rupees.test${route}`);
      return new Response("<html></html>", { status: 200 });
    });

    const firstRun = await maybeRunBackgroundPrewarm({
      userId: "user-1",
      isOnline: true,
      isLockedOffline: false,
      connectionHint: { effectiveType: "4g", saveData: false },
      skipRoutes: ["/"],
      fetchImpl: mockFetch,
      tier2YieldMs: 0,
    });

    // "/" was skipped (12 fetched), Tier 2 ran sequentially (concurrency 1)
    expect(fetchedRoutes).not.toContain("/");
    expect(firstRun).toHaveLength(FULL_PREWARM_ROUTES.length - 1);
    expect(maxTier2InFlight).toBe(1);

    // Merged metadata contains ALL 13 routes and stamps lastPrewarmAt!
    expect(writeSpy).toHaveBeenCalledTimes(1);
    expect(persistedMeta.lastPrewarmAt).not.toBeNull();
    expect(new Set(persistedMeta.cachedRoutes)).toEqual(
      new Set(FULL_PREWARM_ROUTES)
    );

    // Second run within 30-min cooldown performs 0 fetches
    fetchedRoutes.length = 0;
    const secondRun = await maybeRunBackgroundPrewarm({
      userId: "user-1",
      isOnline: true,
      isLockedOffline: false,
      connectionHint: { effectiveType: "4g", saveData: false },
      skipRoutes: ["/"],
      fetchImpl: mockFetch,
      tier2YieldMs: 0,
    });
    expect(secondRun).toEqual([]);
    expect(fetchedRoutes).toEqual([]);

    // Missing-route backfill: remove "/eventos" from Cache Storage -> fills ONLY "/eventos" even within cooldown
    liveCacheUrls.delete("https://rupees.test/eventos");
    const backfillRun = await maybeRunBackgroundPrewarm({
      userId: "user-1",
      isOnline: true,
      isLockedOffline: false,
      connectionHint: { effectiveType: "4g", saveData: false },
      skipRoutes: ["/"],
      fetchImpl: mockFetch,
      tier2YieldMs: 0,
    });
    expect(backfillRun).toEqual(["/eventos"]);
    expect(fetchedRoutes).toEqual(["/eventos"]);
  });
});
