import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SAVINGS_SHOW_CLOSED_STORAGE_KEY,
  parseShowClosedSavings,
  readShowClosedSavings,
  writeShowClosedSavings,
} from "./savings-preferences";

describe("savings closed/archived visibility preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses valid strings and falls back to false on missing or corrupted values", () => {
    expect(parseShowClosedSavings("true")).toBe(true);
    expect(parseShowClosedSavings("false")).toBe(false);
    expect(parseShowClosedSavings(null)).toBe(false);
    expect(parseShowClosedSavings(undefined)).toBe(false);
    expect(parseShowClosedSavings("")).toBe(false);
    expect(parseShowClosedSavings("{corrupted-json")).toBe(false);
  });

  it("returns false safely during SSR when window is undefined", () => {
    vi.stubGlobal("window", undefined);
    expect(readShowClosedSavings()).toBe(false);
    expect(() => writeShowClosedSavings(true)).not.toThrow();
  });

  it("reads and writes localStorage and tolerates storage errors without throwing", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
      },
    });

    expect(readShowClosedSavings()).toBe(false);
    writeShowClosedSavings(true);
    expect(store.get(SAVINGS_SHOW_CLOSED_STORAGE_KEY)).toBe("true");
    expect(readShowClosedSavings()).toBe(true);
    writeShowClosedSavings(false);
    expect(readShowClosedSavings()).toBe(false);

    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      },
    });
    expect(readShowClosedSavings()).toBe(false);
    expect(() => writeShowClosedSavings(true)).not.toThrow();
  });
});
