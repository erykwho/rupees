import { describe, expect, it, vi } from "vitest";
import {
  CORE_PREWARM_ROUTES,
  FULL_PREWARM_ROUTES,
  PREWARM_COOLDOWN_MS,
  computeRoutesToAutoPrewarm,
  prewarmOfflineRoutes,
  shouldRunAutoPrewarm,
} from "@/lib/offline/prewarm";

describe("offline two-tier pre-warming guards and execution", () => {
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
});
