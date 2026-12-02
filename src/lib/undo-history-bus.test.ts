import { describe, expect, it, vi } from "vitest";
import {
  emitAuditHistoryApplied,
  emitAuditHistoryChanged,
  parseSessionWatermark,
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
