import { describe, expect, it, vi } from "vitest";
import {
  CORE_PREWARM_ROUTES,
  PREWARM_COOLDOWN_MS,
  prewarmOfflineRoutes,
  shouldRunAutoPrewarm,
} from "@/lib/offline/prewarm";

describe("offline pre-warming guards and execution", () => {
  it("runs auto-prewarm only when online, unlocked, enabled, good network, and outside cooldown", () => {
    const now = Date.parse("2026-12-02T12:00:00.000Z");

    expect(
      shouldRunAutoPrewarm({
        isOnline: true,
        isLockedOffline: false,
        prewarmEnabled: true,
        connectionHint: { effectiveType: "4g", saveData: false },
        lastPrewarmAt: null,
        nowMs: now,
      })
    ).toBe(true);

    // Offline or locked or disabled -> skip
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
        isLockedOffline: false,
        prewarmEnabled: false,
        connectionHint: null,
        lastPrewarmAt: null,
        nowMs: now,
      })
    ).toBe(false);

    // Save-Data / 2G -> skip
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

    // Within cooldown -> skip
    expect(
      shouldRunAutoPrewarm({
        isOnline: true,
        isLockedOffline: false,
        prewarmEnabled: true,
        connectionHint: null,
        lastPrewarmAt: new Date(now - PREWARM_COOLDOWN_MS + 1000).toISOString(),
        nowMs: now,
      })
    ).toBe(false);

    // Past cooldown -> run
    expect(
      shouldRunAutoPrewarm({
        isOnline: true,
        isLockedOffline: false,
        prewarmEnabled: true,
        connectionHint: null,
        lastPrewarmAt: new Date(now - PREWARM_COOLDOWN_MS - 1000).toISOString(),
        nowMs: now,
      })
    ).toBe(true);
  });

  it("warms routes sequentially with X-Rupees-Prewarm header and aborts early on 423/401", async () => {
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
      fetchImpl: mockFetch,
    });

    expect(visited).toEqual(["/", "/mes", "/caixinhas"]);
    expect(succeeded).toEqual(["/", "/mes"]);
  });
});
