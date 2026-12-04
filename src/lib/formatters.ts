/**
 * Shared client/server formatting and date utilities.
 *
 * Wave 2 (PR 2.1) expands this module with shared compact BRL, date, and locale
 * decimal helpers.
 */

/**
 * Returns the local calendar date formatted as `YYYY-MM-DD`.
 *
 * Uses local calendar components (`getFullYear`, `getMonth`, `getDate`) instead
 * of `Date#toISOString().slice(0, 10)` so late-evening timestamps in negative
 * UTC offsets (e.g., 21:00–23:59 BRT / UTC-3) never roll over to tomorrow.
 */
export function getTodayLocalDateISO(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface PropSyncOverride<T> {
  base: T;
  value: T;
}

/**
 * React 19-safe prop synchronization helper (avoids synchronous `setState`
 * inside `useEffect`). Returns the local override only while the incoming
 * server prop reference (`initialValue`) matches the `base` it was derived
 * from; as soon as `router.refresh()` or Undo/Redo delivers a new prop
 * reference, the fresh server value takes over immediately.
 */
export function resolvePropSyncedValue<T>(
  initialValue: T,
  override: PropSyncOverride<T> | null
): T {
  return override && override.base === initialValue
    ? override.value
    : initialValue;
}
