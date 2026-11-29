import { describe, expect, it } from "vitest";
import {
  assignSequentialSortOrder,
  reorderListById,
  resolvePartitionedReorderUpdates,
} from "./reorder";

describe("reorder domain helpers", () => {
  it("moves items up and down immutably and handles no-ops or unknown IDs", () => {
    const items = [
      { id: "a", name: "Aluguel", sortOrder: 0 },
      { id: "b", name: "Cartão", sortOrder: 1 },
      { id: "c", name: "DARF", sortOrder: 2 },
    ];

    const movedDown = reorderListById(items, "a", "c");
    expect(movedDown.map((i) => i.id)).toEqual(["b", "c", "a"]);
    // Original array remains untouched
    expect(items.map((i) => i.id)).toEqual(["a", "b", "c"]);

    const movedUp = reorderListById(items, "c", "a");
    expect(movedUp.map((i) => i.id)).toEqual(["c", "a", "b"]);

    expect(reorderListById(items, "b", "b")).toBe(items);
    expect(reorderListById(items, "missing", "a")).toBe(items);
    expect(reorderListById(items, "a", "missing")).toBe(items);

    const sequenced = assignSequentialSortOrder(movedDown, 10);
    expect(sequenced.map((i) => i.sortOrder)).toEqual([10, 11, 12]);
  });

  it("rejects duplicate IDs and IDs outside the target partition (IDOR/section guard)", () => {
    const targetExisting = [
      { id: "e1", sortOrder: 0 },
      { id: "e2", sortOrder: 1 },
    ];

    const dupResult = resolvePartitionedReorderUpdates({
      targetExisting,
      orderedIds: ["e1", "e1"],
    });
    expect(dupResult.ok).toBe(false);
    if (!dupResult.ok) {
      expect(dupResult.code).toBe("DUPLICATE_IDS");
    }

    const unknownResult = resolvePartitionedReorderUpdates({
      targetExisting,
      orderedIds: ["e1", "other-user-or-section-id"],
    });
    expect(unknownResult.ok).toBe(false);
    if (!unknownResult.ok) {
      expect(unknownResult.code).toBe("UNKNOWN_ID");
    }
  });

  it("computes minimal sequential sortOrder updates across sibling partitions", () => {
    const regular = [
      { id: "r1", sortOrder: 0 },
      { id: "r2", sortOrder: 1 },
      { id: "r3", sortOrder: 2 },
    ];
    const unexpected = [
      { id: "u1", sortOrder: 3 },
      { id: "u2", sortOrder: 4 },
    ];

    // Reorder regular expenses: swap r1 and r2; r3, u1, u2 stay untouched
    const resRegular = resolvePartitionedReorderUpdates({
      targetExisting: regular,
      orderedIds: ["r2", "r1", "r3"],
      afterTarget: unexpected,
    });
    expect(resRegular).toEqual({
      ok: true,
      orderedTargetIds: ["r2", "r1", "r3"],
      updates: [
        { id: "r2", sortOrder: 0 },
        { id: "r1", sortOrder: 1 },
      ],
    });

    // Reorder unexpected expenses: swap u2 before u1; regular stays 0..2
    const resUnexpected = resolvePartitionedReorderUpdates({
      beforeTarget: regular,
      targetExisting: unexpected,
      orderedIds: ["u2", "u1"],
    });
    expect(resUnexpected).toEqual({
      ok: true,
      orderedTargetIds: ["u2", "u1"],
      updates: [
        { id: "u2", sortOrder: 3 },
        { id: "u1", sortOrder: 4 },
      ],
    });
  });

  it("appends concurrently added items not included in orderedIds to preserve them", () => {
    const res = resolvePartitionedReorderUpdates({
      targetExisting: [
        { id: "g1", sortOrder: 0 },
        { id: "g2", sortOrder: 1 },
        { id: "g3-concurrent", sortOrder: 2 },
      ],
      orderedIds: ["g2", "g1"],
    });

    expect(res).toEqual({
      ok: true,
      orderedTargetIds: ["g2", "g1", "g3-concurrent"],
      updates: [
        { id: "g2", sortOrder: 0 },
        { id: "g1", sortOrder: 1 },
      ],
    });
  });
});
