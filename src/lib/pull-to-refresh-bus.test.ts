import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PULL_REFRESH_SAFETY_TIMEOUT_MS,
  getPullToRefreshHandlerCount,
  registerPullToRefreshHandler,
  runPullToRefreshHandlers,
  withSafetyTimeout,
} from "@/lib/pull-to-refresh-bus";

describe("pull-to-refresh bus", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("registers and unregisters handlers", () => {
    const before = getPullToRefreshHandlerCount();
    const unsubscribe = registerPullToRefreshHandler(() => {});
    expect(getPullToRefreshHandlerCount()).toBe(before + 1);
    unsubscribe();
    expect(getPullToRefreshHandlerCount()).toBe(before);
  });

  it("runs all handlers in parallel and swallows individual failures", async () => {
    const ok = vi.fn(async () => {});
    const failing = vi.fn(async () => {
      throw new Error("boom");
    });
    const unsubA = registerPullToRefreshHandler(ok);
    const unsubB = registerPullToRefreshHandler(failing);
    await expect(runPullToRefreshHandlers()).resolves.toBeUndefined();
    expect(ok).toHaveBeenCalledTimes(1);
    expect(failing).toHaveBeenCalledTimes(1);
    unsubA();
    unsubB();
  });

  it("resolves 'done' when the promise settles (even on rejection)", async () => {
    await expect(withSafetyTimeout(Promise.resolve())).resolves.toBe("done");
    await expect(withSafetyTimeout(Promise.reject(new Error("x")))).resolves.toBe(
      "done"
    );
  });

  it("resolves 'timeout' after the 12s safety cap when the refresh never settles", async () => {
    vi.useFakeTimers();
    expect(PULL_REFRESH_SAFETY_TIMEOUT_MS).toBe(12_000);
    const result = withSafetyTimeout(new Promise(() => {}));
    vi.advanceTimersByTime(PULL_REFRESH_SAFETY_TIMEOUT_MS);
    await expect(result).resolves.toBe("timeout");
  });
});
