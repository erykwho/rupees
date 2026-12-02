import { describe, expect, it } from "vitest";
import {
  FAST_RECOVERY_COUNT,
  OFFLINE_PREWARM_STORAGE_KEY,
  SLOW_LATENCY_THRESHOLD_MS,
  computeOfflineLockState,
  createInitialNetworkTelemetry,
  deriveNetworkStatus,
  formatCachedTimestampPtBR,
  isConnectionHintSlow,
  readOfflinePrewarmEnabled,
  recordRequestFailure,
  recordRequestSuccess,
  writeOfflinePrewarmEnabled,
} from "@/lib/offline/network-state";

describe("offline network-state classification & fail-closed lock", () => {
  it("classifies connection hints accurately (2g, saveData, high RTT, low downlink)", () => {
    expect(isConnectionHintSlow(null)).toBe(false);
    expect(isConnectionHintSlow({ effectiveType: "4g", rtt: 120, downlink: 10 })).toBe(false);
    expect(isConnectionHintSlow({ effectiveType: "2g" })).toBe(true);
    expect(isConnectionHintSlow({ effectiveType: "slow-2g" })).toBe(true);
    expect(isConnectionHintSlow({ effectiveType: "4g", saveData: true })).toBe(true);
    expect(isConnectionHintSlow({ rtt: 1500 })).toBe(true);
    expect(isConnectionHintSlow({ downlink: 0.4 })).toBe(true);
  });

  it("transitions to slow on high latency and recovers after consecutive fast requests", () => {
    let state = createInitialNetworkTelemetry(true, { effectiveType: "4g" });
    expect(deriveNetworkStatus(state)).toBe("online");

    state = recordRequestSuccess(state, SLOW_LATENCY_THRESHOLD_MS + 250);
    expect(deriveNetworkStatus(state)).toBe("slow");

    // 1 fast response is not enough yet
    state = recordRequestSuccess(state, 180);
    expect(deriveNetworkStatus(state)).toBe("slow");

    // Reaching FAST_RECOVERY_COUNT recovers to online
    for (let i = 1; i < FAST_RECOVERY_COUNT; i += 1) {
      state = recordRequestSuccess(state, 150);
    }
    expect(deriveNetworkStatus(state)).toBe("online");

    // Timeout puts it back into slow
    state = recordRequestFailure(state, "timeout");
    expect(deriveNetworkStatus(state)).toBe("slow");
  });

  it("derives offline when navigator is offline or health probe fails", () => {
    const navOffline = createInitialNetworkTelemetry(false);
    expect(deriveNetworkStatus(navOffline)).toBe("offline");

    const probeFailed = {
      ...createInitialNetworkTelemetry(true),
      probeReachable: false,
    };
    expect(deriveNetworkStatus(probeFailed)).toBe("offline");
  });

  it("enforces fail-closed App Lock offline once unlock window expires", () => {
    const now = 1_700_000_000_000;

    // App Lock disabled -> never locked offline
    expect(
      computeOfflineLockState({
        appLockEnabled: false,
        appLockExpiresAtMs: null,
        isOffline: true,
        nowMs: now,
      })
    ).toEqual({ isLockedOffline: false, remainingMs: null });

    // App Lock enabled + active window -> accessible offline while remainingMs > 0
    expect(
      computeOfflineLockState({
        appLockEnabled: true,
        appLockExpiresAtMs: now + 60_000,
        isOffline: true,
        nowMs: now,
      })
    ).toEqual({ isLockedOffline: false, remainingMs: 60_000 });

    // App Lock enabled + expired offline -> fail-closed locked
    expect(
      computeOfflineLockState({
        appLockEnabled: true,
        appLockExpiresAtMs: now - 1,
        isOffline: true,
        nowMs: now,
      })
    ).toEqual({ isLockedOffline: true, remainingMs: 0 });

    // App Lock enabled + missing expiration timestamp offline -> fail-closed locked
    expect(
      computeOfflineLockState({
        appLockEnabled: true,
        appLockExpiresAtMs: null,
        isOffline: true,
        nowMs: now,
      })
    ).toEqual({ isLockedOffline: true, remainingMs: 0 });
  });

  it("reads/writes prewarm preference safely with backward-compatible defaults", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };

    expect(readOfflinePrewarmEnabled(storage)).toBe(true);
    writeOfflinePrewarmEnabled(false, storage);
    expect(map.get(OFFLINE_PREWARM_STORAGE_KEY)).toBe("false");
    expect(readOfflinePrewarmEnabled(storage)).toBe(false);

    // Corrupted value falls back to true safely
    map.set(OFFLINE_PREWARM_STORAGE_KEY, "invalid-json");
    expect(readOfflinePrewarmEnabled(storage)).toBe(true);

    // Null/blocked storage never throws
    expect(readOfflinePrewarmEnabled(null)).toBe(true);
  });

  it("formats cached timestamps in concise pt-BR", () => {
    const now = Date.parse("2026-12-02T15:00:00.000Z");
    expect(formatCachedTimestampPtBR("2026-12-02T14:59:30.000Z", now)).toBe(
      "agora há pouco"
    );
    expect(formatCachedTimestampPtBR("2026-12-02T14:48:00.000Z", now)).toBe(
      "há 12 min"
    );
    expect(formatCachedTimestampPtBR("2026-12-02T12:00:00.000Z", now)).toBe(
      "há 3h"
    );
    expect(formatCachedTimestampPtBR(null, now)).toBeNull();
  });
});
