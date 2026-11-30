import { describe, expect, it } from "vitest";
import {
  claimOneShotDeploySkewReload,
  isDeploySkewError,
} from "./error-recovery";

function createMemoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe("error-recovery", () => {
  it("detects post-deploy chunk and Server Action mismatch errors", () => {
    expect(isDeploySkewError({ name: "ChunkLoadError", message: "Loading chunk 123 failed" })).toBe(true);
    expect(isDeploySkewError({ message: "Failed to fetch dynamically imported module: /_next/static/chunks/foo.js" })).toBe(true);
    expect(isDeploySkewError({ message: "Importing a module script failed." })).toBe(true);
    expect(isDeploySkewError({ message: "Failed to find Server Action \"abc\"" })).toBe(true);
    expect(isDeploySkewError({ name: "TypeError", message: "Cannot read properties of undefined" })).toBe(false);
    expect(isDeploySkewError(null)).toBe(false);
  });

  it("allows only one automatic reload per route within the cooldown window", () => {
    const storage = createMemoryStorage();

    expect(
      claimOneShotDeploySkewReload({
        currentPath: "/aporte",
        nowMs: 1_000_000,
        storage,
      })
    ).toBe(true);

    // Same path within 60s must be suppressed to avoid reload loops
    expect(
      claimOneShotDeploySkewReload({
        currentPath: "/aporte",
        nowMs: 1_030_000,
        storage,
      })
    ).toBe(false);

    // Different path is allowed once
    expect(
      claimOneShotDeploySkewReload({
        currentPath: "/carteira",
        nowMs: 1_035_000,
        storage,
      })
    ).toBe(true);

    // Same path after 60s cooldown expires is allowed again
    expect(
      claimOneShotDeploySkewReload({
        currentPath: "/carteira",
        nowMs: 1_100_000,
        storage,
      })
    ).toBe(true);
  });

  it("fails safely without throwing when storage is missing, corrupted, or blocked", () => {
    const corrupted = createMemoryStorage();
    corrupted.setItem("rupees-chunk-reload", "{broken-json");
    expect(
      claimOneShotDeploySkewReload({
        currentPath: "/aporte",
        nowMs: 5_000,
        storage: corrupted,
      })
    ).toBe(true);

    const blocked: Pick<Storage, "getItem" | "setItem"> = {
      getItem() {
        throw new Error("SecurityError");
      },
      setItem() {
        throw new Error("QuotaExceededError");
      },
    };
    expect(
      claimOneShotDeploySkewReload({
        currentPath: "/aporte",
        nowMs: 5_000,
        storage: blocked,
      })
    ).toBe(false);

    expect(
      claimOneShotDeploySkewReload({
        currentPath: "/aporte",
        nowMs: 5_000,
        storage: null,
      })
    ).toBe(false);
  });
});
