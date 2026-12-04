import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { putSnapshotMock, useStateSpy, hookHarness } = vi.hoisted(() => {
  type CleanupFn = (() => void) | void;
  interface EffectSlot {
    deps?: readonly unknown[];
    cleanup?: CleanupFn;
    effect?: () => CleanupFn;
    pendingEffect?: () => CleanupFn;
  }

  let cursor = 0;
  let refs: Array<{ current: unknown }> = [];
  let effects: EffectSlot[] = [];
  let stateUpdateCount = 0;

  function depsChanged(
    prev: readonly unknown[] | undefined,
    next: readonly unknown[] | undefined
  ): boolean {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    for (let i = 0; i < prev.length; i++) {
      if (!Object.is(prev[i], next[i])) return true;
    }
    return false;
  }

  const harness = {
    reset() {
      this.unmount();
      cursor = 0;
      refs = [];
      effects = [];
      stateUpdateCount = 0;
    },
    getStateUpdateCount() {
      return stateUpdateCount;
    },
    useRef<T>(initialValue: T): { current: T } {
      const idx = cursor++;
      if (!refs[idx]) {
        refs[idx] = { current: initialValue };
      }
      return refs[idx] as { current: T };
    },
    useEffect(effect: () => CleanupFn, deps?: readonly unknown[]) {
      const idx = cursor++;
      const slot = effects[idx];
      if (!slot || depsChanged(slot.deps, deps)) {
        effects[idx] = {
          deps,
          cleanup: slot?.cleanup,
          effect,
          pendingEffect: effect,
        };
      }
    },
    render<T>(fn: () => T): T {
      cursor = 0;
      const result = fn();
      for (const slot of effects) {
        if (slot?.pendingEffect) {
          if (typeof slot.cleanup === "function") {
            slot.cleanup();
          }
          slot.cleanup = slot.pendingEffect();
          slot.pendingEffect = undefined;
        }
      }
      return result;
    },
    strictModeReinvokeEffects() {
      for (const slot of effects) {
        if (typeof slot?.cleanup === "function") {
          slot.cleanup();
          slot.cleanup = undefined;
        }
        if (slot?.effect) {
          slot.cleanup = slot.effect();
        }
      }
    },
    unmount() {
      for (const slot of effects) {
        if (typeof slot?.cleanup === "function") {
          slot.cleanup();
          slot.cleanup = undefined;
        }
      }
    },
  };

  const stateSpy = vi.fn((initial: unknown) => {
    const setter = vi.fn(() => {
      stateUpdateCount += 1;
    });
    return [initial, setter];
  });

  return {
    putSnapshotMock: vi.fn().mockResolvedValue(undefined),
    useStateSpy: stateSpy,
    hookHarness: harness,
  };
});

vi.mock("react", () => ({
  useEffect: hookHarness.useEffect,
  useRef: hookHarness.useRef,
  useState: useStateSpy,
}));

vi.mock("@/lib/offline/db", () => ({
  putSnapshot: putSnapshotMock,
}));

import { usePersistOfflineSnapshot } from "@/lib/offline/snapshot-hooks";

describe("usePersistOfflineSnapshot", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    putSnapshotMock.mockReset().mockResolvedValue(undefined);
    useStateSpy.mockClear();
    hookHarness.reset();
  });

  afterEach(() => {
    hookHarness.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("returns void without calling useState and defers writes via requestIdleCallback", () => {
    let scheduledCb: IdleRequestCallback | null = null;
    const requestIdleCallback = vi.fn((cb: IdleRequestCallback) => {
      scheduledCb = cb;
      return 42;
    });
    const cancelIdleCallback = vi.fn();

    vi.stubGlobal("window", { requestIdleCallback, cancelIdleCallback });
    vi.stubGlobal("navigator", { onLine: true });

    const payload = { month: "2026-12", balance: 1500 };
    const returnValue = hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", payload)
    );

    expect(returnValue).toBeUndefined();
    expect(useStateSpy).not.toHaveBeenCalled();
    expect(hookHarness.getStateUpdateCount()).toBe(0);
    expect(requestIdleCallback).toHaveBeenCalledTimes(1);
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 1500,
    });
    // Must not write synchronously before idle callback runs
    expect(putSnapshotMock).not.toHaveBeenCalled();

    scheduledCb!({
      didTimeout: false,
      timeRemaining: () => 50,
    });

    expect(putSnapshotMock).toHaveBeenCalledTimes(1);
    expect(putSnapshotMock).toHaveBeenCalledWith(
      "user-1",
      "monthly-budget:2026-12",
      payload,
      expect.any(String)
    );
    expect(hookHarness.getStateUpdateCount()).toBe(0);
  });

  it("cancels pending requestIdleCallback on unmount and skips persisting", () => {
    let scheduledCb: IdleRequestCallback | null = null;
    const requestIdleCallback = vi.fn((cb: IdleRequestCallback) => {
      scheduledCb = cb;
      return 99;
    });
    const cancelIdleCallback = vi.fn();

    vi.stubGlobal("window", { requestIdleCallback, cancelIdleCallback });
    vi.stubGlobal("navigator", { onLine: true });

    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", { v: 1 })
    );

    hookHarness.unmount();
    expect(cancelIdleCallback).toHaveBeenCalledWith(99);

    // Even if a buggy browser invokes the cancelled callback, cancelled guard blocks write
    scheduledCb!({
      didTimeout: true,
      timeRemaining: () => 0,
    });
    expect(putSnapshotMock).not.toHaveBeenCalled();
  });

  it("falls back to setTimeout(0) when requestIdleCallback is unavailable and cleans up on unmount", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { onLine: true });

    const payload = { month: "2026-11" };
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-11", payload)
    );

    expect(putSnapshotMock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(putSnapshotMock).toHaveBeenCalledTimes(1);
    expect(putSnapshotMock).toHaveBeenCalledWith(
      "user-1",
      "monthly-budget:2026-11",
      payload,
      expect.any(String)
    );

    // Unmounting before timeout fires cancels the scheduled write
    putSnapshotMock.mockClear();
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", { v: 2 })
    );
    hookHarness.unmount();
    vi.advanceTimersByTime(100);
    expect(putSnapshotMock).not.toHaveBeenCalled();
  });

  it("skips persisting when navigator.onLine is false at schedule or callback time", () => {
    let scheduledCb: IdleRequestCallback | null = null;
    const requestIdleCallback = vi.fn((cb: IdleRequestCallback) => {
      scheduledCb = cb;
      return 7;
    });
    vi.stubGlobal("window", {
      requestIdleCallback,
      cancelIdleCallback: vi.fn(),
    });

    // Offline during render/effect
    vi.stubGlobal("navigator", { onLine: false });
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", { v: 1 })
    );
    expect(requestIdleCallback).not.toHaveBeenCalled();
    expect(putSnapshotMock).not.toHaveBeenCalled();

    // Online during render/effect, then goes offline before idle callback runs
    const nav = { onLine: true };
    vi.stubGlobal("navigator", nav);
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", { v: 2 })
    );
    expect(requestIdleCallback).toHaveBeenCalledTimes(1);

    nav.onLine = false;
    scheduledCb!({
      didTimeout: false,
      timeRemaining: () => 10,
    });
    expect(putSnapshotMock).not.toHaveBeenCalled();
  });

  it("deduplicates identical (userId, key, data) triples via Object.is", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { onLine: true });

    const dataA = { balance: 100 };
    const dataB = { balance: 200 };

    // Initial write for dataA
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", dataA)
    );
    vi.advanceTimersByTime(0);
    expect(putSnapshotMock).toHaveBeenCalledTimes(1);

    // Switch to dataB while offline (does not overwrite lastPersistedRef), then back to dataA
    vi.stubGlobal("navigator", { onLine: false });
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", dataB)
    );
    vi.advanceTimersByTime(0);
    expect(putSnapshotMock).toHaveBeenCalledTimes(1);

    // Back online with exact same (userId, key, dataA) reference -> skipped by Object.is ref dedupe
    vi.stubGlobal("navigator", { onLine: true });
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", dataA)
    );
    vi.advanceTimersByTime(0);
    expect(putSnapshotMock).toHaveBeenCalledTimes(1);

    // New data reference persists
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", dataB)
    );
    vi.advanceTimersByTime(0);
    expect(putSnapshotMock).toHaveBeenCalledTimes(2);

    // New key persists even with same data reference
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2027-01", dataB)
    );
    vi.advanceTimersByTime(0);
    expect(putSnapshotMock).toHaveBeenCalledTimes(3);
  });

  it("persists once under StrictMode double-effect unmount/remount cycle", () => {
    const callbacks = new Map<number, IdleRequestCallback>();
    let nextId = 1;
    const requestIdleCallback = vi.fn((cb: IdleRequestCallback) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    });
    const cancelIdleCallback = vi.fn((id: number) => {
      callbacks.delete(id);
    });

    vi.stubGlobal("window", { requestIdleCallback, cancelIdleCallback });
    vi.stubGlobal("navigator", { onLine: true });

    const payload = { balance: 500 };

    // Mount 1 -> Cleanup 1 (before idle fires) -> Mount 2 (refs preserved!) -> idle fires
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", payload)
    );
    hookHarness.strictModeReinvokeEffects();
    expect(cancelIdleCallback).toHaveBeenCalledWith(1);

    const pendingCb = callbacks.get(2);
    expect(pendingCb).toBeDefined();
    pendingCb!({ didTimeout: false, timeRemaining: () => 50 });

    expect(putSnapshotMock).toHaveBeenCalledTimes(1);
    expect(putSnapshotMock).toHaveBeenCalledWith(
      "user-1",
      "monthly-budget:2026-12",
      payload,
      expect.any(String)
    );
  });

  it("guards missing window, navigator, cancelIdleCallback, null inputs, and storage errors safely", async () => {
    // Missing window & navigator (SSR / non-browser)
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("navigator", undefined);
    expect(() =>
      hookHarness.render(() =>
        usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", { v: 1 })
      )
    ).not.toThrow();
    expect(putSnapshotMock).not.toHaveBeenCalled();

    // Missing userId or data
    vi.stubGlobal("window", {});
    hookHarness.render(() =>
      usePersistOfflineSnapshot(null, "monthly-budget:2026-12", { v: 1 })
    );
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", null)
    );
    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", undefined)
    );
    vi.advanceTimersByTime(0);
    expect(putSnapshotMock).not.toHaveBeenCalled();

    // Missing navigator + missing cancelIdleCallback + rejected putSnapshot
    putSnapshotMock.mockRejectedValueOnce(new Error("IDB blocked"));
    let idleCb: IdleRequestCallback | null = null;
    vi.stubGlobal("window", {
      requestIdleCallback: vi.fn((cb: IdleRequestCallback) => {
        idleCb = cb;
        return 1;
      }),
    });
    vi.stubGlobal("navigator", undefined);

    hookHarness.render(() =>
      usePersistOfflineSnapshot("user-1", "monthly-budget:2026-12", { v: 2 })
    );
    expect(() => {
      idleCb!({ didTimeout: false, timeRemaining: () => 10 });
    }).not.toThrow();
    expect(putSnapshotMock).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(() => hookHarness.unmount()).not.toThrow();
  });
});
