export interface SortableRecord {
  id: string;
  sortOrder: number;
}

export interface ReorderUpdate {
  id: string;
  sortOrder: number;
}

export type PartitionedReorderResult =
  | {
      ok: true;
      orderedTargetIds: string[];
      updates: ReorderUpdate[];
    }
  | {
      ok: false;
      code: "DUPLICATE_IDS" | "UNKNOWN_ID";
      message: string;
    };

/**
 * Immutably moves the item matching `activeId` to the index of `overId`.
 * Returns the original array reference when the move is a no-op or an ID is missing.
 */
export function reorderListById<T extends { id: string }>(
  items: readonly T[],
  activeId: string,
  overId: string
): T[] {
  if (activeId === overId) {
    return items as T[];
  }

  const fromIndex = items.findIndex((item) => item.id === activeId);
  const toIndex = items.findIndex((item) => item.id === overId);
  if (fromIndex === -1 || toIndex === -1) {
    return items as T[];
  }

  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Returns shallow copies of items with sequential 0-based (or custom startIndex) sortOrder values.
 */
export function assignSequentialSortOrder<T extends { sortOrder: number }>(
  items: readonly T[],
  startIndex = 0
): T[] {
  return items.map((item, idx) => ({
    ...item,
    sortOrder: startIndex + idx,
  }));
}

/**
 * Validates a requested ID ordering against a scoped target partition and computes
 * the minimal set of sequential `sortOrder` updates across optional sibling partitions.
 *
 * - Rejects duplicate IDs (`DUPLICATE_IDS`) and IDs outside `targetExisting` (`UNKNOWN_ID`).
 * - Appends any concurrently added items in `targetExisting` that were omitted from `orderedIds`
 *   at the end of the target partition to avoid data loss across tabs.
 * - Produces contiguous `0..N-1` sort orders across `[beforeTarget, reorderedTarget, afterTarget]`
 *   so combined lists (e.g. MonthlyBudget expenses/allocations) never collide.
 */
export function resolvePartitionedReorderUpdates(params: {
  targetExisting: readonly SortableRecord[];
  orderedIds: readonly string[];
  beforeTarget?: readonly SortableRecord[];
  afterTarget?: readonly SortableRecord[];
}): PartitionedReorderResult {
  const { targetExisting, orderedIds, beforeTarget = [], afterTarget = [] } = params;

  const seen = new Set<string>();
  for (const id of orderedIds) {
    if (seen.has(id)) {
      return {
        ok: false,
        code: "DUPLICATE_IDS",
        message: "IDs duplicados não são permitidos.",
      };
    }
    seen.add(id);
  }

  const targetById = new Map(targetExisting.map((item) => [item.id, item]));
  const reorderedTarget: SortableRecord[] = [];

  for (const id of orderedIds) {
    const record = targetById.get(id);
    if (!record) {
      return {
        ok: false,
        code: "UNKNOWN_ID",
        message: "Um ou mais itens não foram encontrados nesta seção.",
      };
    }
    reorderedTarget.push(record);
  }

  // Preserve any concurrently created items not present in the client payload
  for (const item of targetExisting) {
    if (!seen.has(item.id)) {
      reorderedTarget.push(item);
    }
  }

  const combined = [...beforeTarget, ...reorderedTarget, ...afterTarget];
  const updates: ReorderUpdate[] = [];

  for (let idx = 0; idx < combined.length; idx++) {
    if (combined[idx].sortOrder !== idx) {
      updates.push({ id: combined[idx].id, sortOrder: idx });
    }
  }

  return {
    ok: true,
    orderedTargetIds: reorderedTarget.map((item) => item.id),
    updates,
  };
}
