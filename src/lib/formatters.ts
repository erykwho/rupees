/**
 * Shared client/server formatting, parsing, and date utilities.
 */

export {
  formatBRL,
  formatUSD,
  formatCurrency,
  formatPct,
  formatQty,
} from "@/lib/domain/types";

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

/**
 * Formats BRL values compactly for charts and tight KPI spaces
 * (e.g., `R$ 1,2M`, `R$ 45k`, `R$ 320`).
 */
export function formatCompactBRL(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    return `${sign}R$ ${(abs / 1_000_000).toFixed(1).replace(".", ",")}M`;
  }
  if (abs >= 1_000) {
    const k = abs / 1_000;
    const formatted =
      k >= 100 ? k.toFixed(0) : k.toFixed(1).replace(".", ",").replace(/,0$/, "");
    return `${sign}R$ ${formatted}k`;
  }
  return `${sign}R$ ${abs.toFixed(0)}`;
}

/**
 * Formats an ISO date string (`YYYY-MM-DD` or full ISO timestamp) as `DD/MM/YYYY`.
 */
export function formatDateBR(iso: string): string {
  const datePart = iso.slice(0, 10);
  const [y, m, d] = datePart.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

/**
 * Formats an ISO date string (`YYYY-MM-DD` or full ISO timestamp) as `DD/MM`.
 */
export function formatShortDateBR(iso: string): string {
  const datePart = iso.slice(0, 10);
  const [, m, d] = datePart.split("-");
  if (!m || !d) return iso;
  return `${d}/${m}`;
}

/**
 * Parses a localized decimal string supporting both Brazilian (`1.234,56`) and
 * US (`1,234.56` / `1234.56`) formats. Returns `NaN` for empty or invalid input.
 */
export function parseLocaleNumber(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, "").replace(/^R\$\s*/i, "");
  if (!cleaned) return Number.NaN;

  const hasComma = cleaned.includes(",");
  const hasDot = cleaned.includes(".");

  if (hasComma && hasDot) {
    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    if (lastComma > lastDot) {
      // pt-BR: 1.234,56
      return Number(cleaned.replace(/\./g, "").replace(",", "."));
    }
    // en-US: 1,234.56
    return Number(cleaned.replace(/,/g, ""));
  }

  if (hasComma) {
    return Number(cleaned.replace(",", "."));
  }

  return Number(cleaned);
}
