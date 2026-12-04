import { describe, expect, it } from "vitest";
import {
  getTodayLocalDateISO,
  resolvePropSyncedValue,
  type PropSyncOverride,
} from "./formatters";

describe("getTodayLocalDateISO", () => {
  it("formats standard local dates as YYYY-MM-DD with zero-padding", () => {
    expect(getTodayLocalDateISO(new Date(2026, 0, 5, 10, 15, 0))).toBe(
      "2026-01-05"
    );
    expect(getTodayLocalDateISO(new Date(2026, 11, 31, 14, 0, 0))).toBe(
      "2026-12-31"
    );
  });

  it("uses local calendar date rather than UTC date on late-evening timestamps (e.g. 23:30 BRT -> 02:30Z next day)", () => {
    // Simulate a late-evening BRT timestamp (2026-06-15 23:30:00-03:00 = 2026-06-16T02:30:00.000Z)
    // regardless of the host runner's OS timezone.
    const fakeLateEveningBrt = {
      getFullYear: () => 2026,
      getMonth: () => 5, // June (0-indexed)
      getDate: () => 15,
      toISOString: () => "2026-06-16T02:30:00.000Z",
    } as unknown as Date;

    expect(fakeLateEveningBrt.toISOString().slice(0, 10)).toBe("2026-06-16");
    expect(getTodayLocalDateISO(fakeLateEveningBrt)).toBe("2026-06-15");
  });

  it("handles real local Date instances at 23:59:59 without rolling over to the next day", () => {
    const localLateNight = new Date(2026, 5, 15, 23, 59, 59);
    expect(getTodayLocalDateISO(localLateNight)).toBe("2026-06-15");
  });
});

describe("resolvePropSyncedValue", () => {
  it("returns initialValue when override is null", () => {
    const initial = { total: 100 };
    expect(resolvePropSyncedValue(initial, null)).toBe(initial);
  });

  it("returns override value while initialValue reference matches base", () => {
    const initial = { total: 100 };
    const refreshed = { total: 150 };
    const override: PropSyncOverride<{ total: number }> = {
      base: initial,
      value: refreshed,
    };

    expect(resolvePropSyncedValue(initial, override)).toBe(refreshed);
  });

  it("drops stale override immediately when router.refresh() or Undo delivers a new initialValue reference", () => {
    const initialV1 = { total: 100 };
    const localEdit = { total: 150 };
    const serverAfterUndo = { total: 100 };

    const override: PropSyncOverride<{ total: number }> = {
      base: initialV1,
      value: localEdit,
    };

    expect(resolvePropSyncedValue(serverAfterUndo, override)).toBe(
      serverAfterUndo
    );
  });
});
