import { describe, expect, it, vi } from "vitest";
import {
  UNDO_WATERMARK_FRESHNESS_MS,
  areUndoStacksEqual,
  emitAuditHistoryApplied,
  emitAuditHistoryChanged,
  parseSessionWatermark,
  resolveInitialSessionWatermark,
  shouldIgnoreUndoShortcut,
  subscribeAuditHistoryApplied,
  subscribeAuditHistoryChanged,
} from "./undo-history-bus";

describe("parseSessionWatermark", () => {
  it("parses a valid v1 watermark for the matching user", () => {
    const raw = JSON.stringify({
      version: 1,
      userKey: "user-1",
      id: "evt-42",
      createdAt: "2026-12-01T15:30:00.000Z",
    });

    expect(parseSessionWatermark(raw, "user-1")).toEqual({
      id: "evt-42",
      createdAt: "2026-12-01T15:30:00.000Z",
    });
  });

  it("rejects mismatched userKey, missing/corrupted JSON, and invalid dates safely", () => {
    const validForOther = JSON.stringify({
      version: 1,
      userKey: "user-2",
      id: "evt-1",
      createdAt: "2026-12-01T15:30:00.000Z",
    });

    expect(parseSessionWatermark(validForOther, "user-1")).toBeNull();
    expect(parseSessionWatermark(null, "user-1")).toBeNull();
    expect(parseSessionWatermark("{broken-json", "user-1")).toBeNull();
    expect(
      parseSessionWatermark(
        JSON.stringify({
          version: 1,
          userKey: "user-1",
          id: null,
          createdAt: "invalid-date",
        }),
        "user-1"
      )
    ).toBeNull();
  });
});

describe("resolveInitialSessionWatermark freshness guard", () => {
  const nowMs = Date.parse("2026-12-04T20:00:00.000Z");

  it("skips mount fetch on clean online tabs when serverNowIso is fresh (< 60s)", () => {
    const freshServerIso = new Date(nowMs - 2_000).toISOString();
    const result = resolveInitialSessionWatermark({
      storedWatermark: null,
      serverNowIso: freshServerIso,
      isOnline: true,
      nowMs,
    });

    expect(result).toEqual({
      watermark: { id: null, createdAt: freshServerIso },
      shouldSkipMountFetch: true,
      shouldPersist: true,
      needsReconnectRefresh: false,
    });
  });

  it("rejects stale serverNowIso (>= 60s, e.g. SW-cached HTML) and falls back to local clock", () => {
    const staleServerIso = new Date(
      nowMs - UNDO_WATERMARK_FRESHNESS_MS
    ).toISOString();
    const result = resolveInitialSessionWatermark({
      storedWatermark: null,
      serverNowIso: staleServerIso,
      isOnline: true,
      nowMs,
    });

    expect(result).toEqual({
      watermark: { id: null, createdAt: new Date(nowMs).toISOString() },
      shouldSkipMountFetch: false,
      shouldPersist: true,
      needsReconnectRefresh: false,
    });
  });

  it("falls back to local clock and defers refresh to reconnect when offline", () => {
    const freshServerIso = new Date(nowMs - 5_000).toISOString();
    const result = resolveInitialSessionWatermark({
      storedWatermark: null,
      serverNowIso: freshServerIso,
      isOnline: false,
      nowMs,
    });

    expect(result).toEqual({
      watermark: { id: null, createdAt: new Date(nowMs).toISOString() },
      shouldSkipMountFetch: true,
      shouldPersist: true,
      needsReconnectRefresh: true,
    });
  });

  it("preserves an existing sessionStorage watermark and hydrates when online", () => {
    const stored = { id: "evt-9", createdAt: "2026-12-04T18:00:00.000Z" };
    expect(
      resolveInitialSessionWatermark({
        storedWatermark: stored,
        serverNowIso: new Date(nowMs).toISOString(),
        isOnline: true,
        nowMs,
      })
    ).toEqual({
      watermark: stored,
      shouldSkipMountFetch: false,
      shouldPersist: false,
      needsReconnectRefresh: false,
    });

    expect(
      resolveInitialSessionWatermark({
        storedWatermark: stored,
        serverNowIso: new Date(nowMs).toISOString(),
        isOnline: false,
        nowMs,
      })
    ).toEqual({
      watermark: stored,
      shouldSkipMountFetch: true,
      shouldPersist: false,
      needsReconnectRefresh: true,
    });
  });
});

describe("areUndoStacksEqual", () => {
  it("detects identical vs changed stack IDs and revertibility flags", () => {
    expect(areUndoStacksEqual([], [])).toBe(true);
    expect(
      areUndoStacksEqual(
        [{ id: "a", canRevert: true }],
        [{ id: "a", canRevert: true }]
      )
    ).toBe(true);
    expect(
      areUndoStacksEqual(
        [{ id: "a", canRevert: true }],
        [{ id: "a", canRevert: false }]
      )
    ).toBe(false);
    expect(
      areUndoStacksEqual(
        [{ id: "a", canRevert: true }],
        [{ id: "b", canRevert: true }]
      )
    ).toBe(false);
    expect(areUndoStacksEqual([], [{ id: "a", canRevert: true }])).toBe(false);
  });
});

describe("shouldIgnoreUndoShortcut", () => {
  it("ignores shortcuts inside editable controls or when a modal is open", () => {
    expect(shouldIgnoreUndoShortcut({ tagName: "INPUT" } as unknown as EventTarget)).toBe(true);
    expect(shouldIgnoreUndoShortcut({ tagName: "TEXTAREA" } as unknown as EventTarget)).toBe(true);
    expect(shouldIgnoreUndoShortcut({ tagName: "SELECT" } as unknown as EventTarget)).toBe(true);
    expect(
      shouldIgnoreUndoShortcut({ isContentEditable: true } as unknown as EventTarget)
    ).toBe(true);
    expect(shouldIgnoreUndoShortcut(null, null, true)).toBe(true);
    expect(
      shouldIgnoreUndoShortcut({ tagName: "DIV" } as unknown as EventTarget, null, false)
    ).toBe(false);
  });
});

describe("audit history event bus", () => {
  it("notifies and unsubscribes changed and applied listeners cleanly", () => {
    const onChanged = vi.fn();
    const unsubChanged = subscribeAuditHistoryChanged(onChanged);
    emitAuditHistoryChanged();
    expect(onChanged).toHaveBeenCalledTimes(1);
    unsubChanged();
    emitAuditHistoryChanged();
    expect(onChanged).toHaveBeenCalledTimes(1);

    const onApplied = vi.fn();
    const unsubApplied = subscribeAuditHistoryApplied(onApplied);
    emitAuditHistoryApplied({
      direction: "undo",
      entityType: "TRANSACTION",
      revertEventId: "rev-1",
    });
    expect(onApplied).toHaveBeenCalledWith({
      direction: "undo",
      entityType: "TRANSACTION",
      revertEventId: "rev-1",
    });
    unsubApplied();
    emitAuditHistoryApplied({
      direction: "redo",
      entityType: "ASSET",
      revertEventId: "rev-2",
    });
    expect(onApplied).toHaveBeenCalledTimes(1);
  });
});
