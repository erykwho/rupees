const CHUNK_RELOAD_STORAGE_KEY = "rupees-chunk-reload";
const CHUNK_RELOAD_COOLDOWN_MS = 60_000;

const DEPLOY_SKEW_PATTERNS = [
  /ChunkLoadError/i,
  /Loading chunk [\w-]+ failed/i,
  /Loading CSS chunk [\w-]+ failed/i,
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /Failed to find Server Action/i,
  /Unable to preload CSS/i,
];

/**
 * Returns true when an error matches a transient post-deploy chunk or Server Action
 * mismatch (common on long-lived mobile PWAs navigating right after a new deployment).
 */
export function isDeploySkewError(
  error: { name?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!error) return false;
  const combined = `${error.name ?? ""} ${error.message ?? ""}`.trim();
  if (!combined) return false;
  return DEPLOY_SKEW_PATTERNS.some((pattern) => pattern.test(combined));
}

interface StoredReloadAttempt {
  path: string;
  at: number;
}

/**
 * Checks whether we should automatically perform a one-shot hard reload for a
 * post-deploy chunk error on `currentPath`, and records the attempt in `sessionStorage`
 * so a persistent error can never cause a reload loop.
 */
export function claimOneShotDeploySkewReload(params: {
  currentPath: string;
  nowMs?: number;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
}): boolean {
  const { currentPath, nowMs = Date.now(), storage } = params;
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
        ? (() => {
            try {
              return window.sessionStorage;
            } catch {
              return null;
            }
          })()
        : null;

  if (!targetStorage) return false;

  try {
    const raw = targetStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredReloadAttempt>;
      if (
        parsed.path === currentPath &&
        typeof parsed.at === "number" &&
        Number.isFinite(parsed.at) &&
        nowMs - parsed.at < CHUNK_RELOAD_COOLDOWN_MS
      ) {
        return false;
      }
    }
  } catch {
    // Ignore corrupted storage entries and continue safely
  }

  try {
    const record: StoredReloadAttempt = { path: currentPath, at: nowMs };
    targetStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, JSON.stringify(record));
    return true;
  } catch {
    // If sessionStorage is blocked (e.g. private browsing), skip auto-reload to avoid loops
    return false;
  }
}
