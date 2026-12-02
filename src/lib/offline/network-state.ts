/**
 * Pure network quality classification, offline App Lock fail-closed helpers,
 * and backward-compatible offline preference storage readers.
 */

export type NetworkStatus = "online" | "slow" | "offline";

export const OFFLINE_PREWARM_STORAGE_KEY = "rupees-offline-prewarm-enabled";
export const SLOW_LATENCY_THRESHOLD_MS = 3000;
export const SLOW_RTT_THRESHOLD_MS = 1200;
export const SLOW_DOWNLINK_THRESHOLD_MBPS = 0.5;
export const FAST_RECOVERY_COUNT = 2;

export interface ConnectionHint {
  effectiveType?: string | null;
  rtt?: number | null;
  downlink?: number | null;
  saveData?: boolean | null;
}

export interface NetworkTelemetryState {
  navigatorOnline: boolean;
  probeReachable: boolean | null;
  connectionHint: ConnectionHint | null;
  recentSlow: boolean;
  consecutiveFastCount: number;
}

export function createInitialNetworkTelemetry(
  navigatorOnline = true,
  connectionHint: ConnectionHint | null = null
): NetworkTelemetryState {
  return {
    navigatorOnline,
    probeReachable: null,
    connectionHint,
    recentSlow: false,
    consecutiveFastCount: 0,
  };
}

/**
 * Returns true when the browser's Network Information API indicates a slow
 * or data-constrained connection. Gracefully returns false when unsupported (e.g. iOS Safari).
 */
export function isConnectionHintSlow(hint: ConnectionHint | null | undefined): boolean {
  if (!hint) return false;
  const eff = hint.effectiveType?.toLowerCase();
  if (eff === "slow-2g" || eff === "2g") {
    return true;
  }
  if (hint.saveData === true) {
    return true;
  }
  if (typeof hint.rtt === "number" && Number.isFinite(hint.rtt) && hint.rtt >= SLOW_RTT_THRESHOLD_MS) {
    return true;
  }
  if (
    typeof hint.downlink === "number" &&
    Number.isFinite(hint.downlink) &&
    hint.downlink > 0 &&
    hint.downlink <= SLOW_DOWNLINK_THRESHOLD_MBPS
  ) {
    return true;
  }
  return false;
}

/**
 * Derives the effective network status from browser online state, health probe
 * confirmations, Network Information API hints, and observed request latency.
 */
export function deriveNetworkStatus(state: NetworkTelemetryState): NetworkStatus {
  if (!state.navigatorOnline || state.probeReachable === false) {
    return "offline";
  }
  if (state.recentSlow || isConnectionHintSlow(state.connectionHint)) {
    return "slow";
  }
  return "online";
}

/**
 * Updates telemetry after an observed successful request duration.
 */
export function recordRequestSuccess(
  state: NetworkTelemetryState,
  durationMs: number
): NetworkTelemetryState {
  const isSlowRequest = durationMs >= SLOW_LATENCY_THRESHOLD_MS;
  if (isSlowRequest) {
    return {
      ...state,
      navigatorOnline: true,
      probeReachable: true,
      recentSlow: true,
      consecutiveFastCount: 0,
    };
  }

  const nextFastCount = state.consecutiveFastCount + 1;
  return {
    ...state,
    navigatorOnline: true,
    probeReachable: true,
    recentSlow: state.recentSlow && nextFastCount < FAST_RECOVERY_COUNT,
    consecutiveFastCount: nextFastCount,
  };
}

/**
 * Updates telemetry when a request times out or hits a transient network error.
 */
export function recordRequestFailure(
  state: NetworkTelemetryState,
  kind: "timeout" | "network"
): NetworkTelemetryState {
  if (kind === "timeout") {
    return {
      ...state,
      recentSlow: true,
      consecutiveFastCount: 0,
    };
  }
  return {
    ...state,
    recentSlow: true,
    consecutiveFastCount: 0,
  };
}

export interface OfflineLockCheckInput {
  appLockEnabled: boolean;
  appLockExpiresAtMs: number | null;
  isOffline: boolean;
  nowMs?: number;
}

export interface OfflineLockState {
  /** True when the UI must immediately hide financial data and show the fail-closed offline lock overlay. */
  isLockedOffline: boolean;
  /** Remaining milliseconds in the active unlock window, or null when App Lock is disabled or expired. */
  remainingMs: number | null;
}

/**
 * Fail-closed offline App Lock evaluator:
 * - When App Lock is disabled, never locks offline.
 * - When App Lock is enabled and offline:
 *   - If appLockExpiresAtMs is missing or <= nowMs, locks immediately (fail-closed).
 *   - Otherwise permits cached read/queue access until appLockExpiresAtMs expires.
 */
export function computeOfflineLockState(
  input: OfflineLockCheckInput
): OfflineLockState {
  const { appLockEnabled, appLockExpiresAtMs, isOffline, nowMs = Date.now() } = input;
  if (!appLockEnabled) {
    return { isLockedOffline: false, remainingMs: null };
  }

  if (
    typeof appLockExpiresAtMs !== "number" ||
    !Number.isFinite(appLockExpiresAtMs)
  ) {
    return { isLockedOffline: isOffline, remainingMs: 0 };
  }

  const remainingMs = Math.max(0, appLockExpiresAtMs - nowMs);
  return {
    isLockedOffline: isOffline && remainingMs <= 0,
    remainingMs,
  };
}

/**
 * Reads the backward-compatible user preference for automatic background pre-warming.
 * Defaults to true when unset, corrupted, or when storage is unavailable.
 */
export function readOfflinePrewarmEnabled(
  storage?: Pick<Storage, "getItem"> | null
): boolean {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
        ? (() => {
            try {
              return window.localStorage;
            } catch {
              return null;
            }
          })()
        : null;

  if (!target) return true;
  try {
    const raw = target.getItem(OFFLINE_PREWARM_STORAGE_KEY);
    if (raw === null) return true;
    if (raw === "false") return false;
    if (raw === "true") return true;
    return true;
  } catch {
    return true;
  }
}

export function writeOfflinePrewarmEnabled(
  enabled: boolean,
  storage?: Pick<Storage, "setItem"> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
        ? (() => {
            try {
              return window.localStorage;
            } catch {
              return null;
            }
          })()
        : null;

  if (!target) return;
  try {
    target.setItem(OFFLINE_PREWARM_STORAGE_KEY, String(Boolean(enabled)));
  } catch {
    // Ignore storage failures in private browsing or restricted contexts
  }
}

/**
 * Formats a cached ISO timestamp into a concise pt-BR relative or date/time label.
 */
export function formatCachedTimestampPtBR(
  iso: string | null | undefined,
  nowMs = Date.now()
): string | null {
  if (!iso) return null;
  const parsedMs = Date.parse(iso);
  if (!Number.isFinite(parsedMs)) return null;

  const diffSec = Math.max(0, Math.floor((nowMs - parsedMs) / 1000));
  if (diffSec < 60) return "agora há pouco";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `há ${diffHours}h`;

  const date = new Date(parsedMs);
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `em ${dd}/${mm} às ${hh}:${min}`;
}
