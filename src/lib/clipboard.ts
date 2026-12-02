import type { CurrencyCode } from "./domain/types";

export interface FormatCopyableNumberOptions {
  /** Number of decimal digits (defaults to 2). */
  decimals?: number;
  /** Decimal separator (defaults to "," for pt-BR numeric input compatibility). */
  decimalSeparator?: "," | ".";
}

/**
 * Formats a numeric value into a clean, symbol-free string without thousands
 * separators (e.g., "1234,56" or "-250,40") so it pastes cleanly into mobile
 * banking apps, calculators, and Rupees decimal inputs.
 */
export function formatCopyableNumber(
  value: number,
  options?: FormatCopyableNumberOptions
): string {
  const rawDecimals = options?.decimals ?? 2;
  const decimals = Math.min(8, Math.max(0, Math.trunc(rawDecimals)));
  const decimalSeparator = options?.decimalSeparator ?? ",";

  const safe = Number.isFinite(value) ? value : 0;
  const factor = 10 ** decimals;
  const absRounded =
    Math.round((Math.abs(safe) + Number.EPSILON) * factor) / factor;
  const signedRounded = safe < 0 && absRounded !== 0 ? -absRounded : absRounded;

  const fixed = signedRounded.toFixed(decimals);
  return decimalSeparator === "." ? fixed : fixed.replace(".", decimalSeparator);
}

/**
 * Formats a currency value for clipboard copying without symbols or thousands
 * separators ("1234,56" for BRL, "1234.56" for USD).
 */
export function formatCopyableCurrency(
  value: number,
  currency: CurrencyCode = "BRL"
): string {
  return formatCopyableNumber(value, {
    decimals: 2,
    decimalSeparator: currency === "USD" ? "." : ",",
  });
}

function copyWithExecCommandFallback(text: string): boolean {
  if (typeof document === "undefined" || !document.body) {
    return false;
  }

  const activeElement = document.activeElement as HTMLElement | null;
  const previouslyFocused =
    activeElement && typeof activeElement.focus === "function"
      ? activeElement
      : null;

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  // 16px prevents automatic viewport zoom on iOS Safari when focusing
  textarea.style.fontSize = "16px";

  document.body.appendChild(textarea);

  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
    try {
      previouslyFocused?.focus({ preventScroll: true });
    } catch {
      // Ignore focus restoration errors
    }
  }
}

/**
 * Writes text to the device clipboard using the modern Clipboard API first
 * (invoked synchronously inside the caller's user gesture for iOS Safari PWA
 * compatibility), falling back to a hidden textarea + execCommand("copy").
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator === "undefined" && typeof document === "undefined") {
    return false;
  }

  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand fallback
    }
  }

  return copyWithExecCommandFallback(text);
}

/**
 * Fires a subtle haptic tick on devices that support the Vibration API.
 */
export function triggerCopyHaptic(): void {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(10);
    } catch {
      // Ignore vibration failures in restricted contexts
    }
  }
}
