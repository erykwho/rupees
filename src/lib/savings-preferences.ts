export const SAVINGS_SHOW_CLOSED_STORAGE_KEY = "rupees-savings-show-closed";

/**
 * Safely parses a stored value for the Caixinhas closed/archived visibility toggle.
 * Defaults to `false` (closed caixinhas and archived products completely hidden) when
 * missing, corrupted, or unrecognized.
 */
export function parseShowClosedSavings(raw: string | null | undefined): boolean {
  return raw === "true";
}

/**
 * Reads the persisted Caixinhas closed/archived visibility preference from localStorage.
 * Never throws during SSR or when storage is unavailable/corrupted.
 */
export function readShowClosedSavings(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return parseShowClosedSavings(
      window.localStorage.getItem(SAVINGS_SHOW_CLOSED_STORAGE_KEY)
    );
  } catch {
    return false;
  }
}

/**
 * Persists the Caixinhas closed/archived visibility preference to localStorage.
 * Silently ignores storage errors (e.g. private mode quota restrictions).
 */
export function writeShowClosedSavings(showClosed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      SAVINGS_SHOW_CLOSED_STORAGE_KEY,
      String(showClosed)
    );
  } catch {
    // Ignore storage failures so UI toggling still degrades cleanly
  }
}
