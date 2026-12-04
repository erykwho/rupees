/**
 * Soft pull-to-refresh coordination.
 *
 * The global <PullToRefresh> gesture performs a soft `router.refresh()` (inside a
 * React transition) instead of a hard `window.location.reload()`, preserving
 * client state, scroll position, and the Service Worker session. Views that hold
 * client-only data (e.g., lazily fetched tabs) can register extra handlers that
 * run in parallel with the router refresh.
 */

export const PULL_REFRESH_SAFETY_TIMEOUT_MS = 12_000;

export type PullToRefreshHandler = () => Promise<void> | void;

const handlers = new Set<PullToRefreshHandler>();

/**
 * Registers a handler executed on every soft pull-to-refresh. Returns an
 * unsubscribe function suitable for `useEffect` cleanup.
 */
export function registerPullToRefreshHandler(
  handler: PullToRefreshHandler
): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}

export function getPullToRefreshHandlerCount(): number {
  return handlers.size;
}

/**
 * Runs every registered handler in parallel. Handler failures are swallowed so
 * a single broken view never blocks the gesture from completing.
 */
export async function runPullToRefreshHandlers(): Promise<void> {
  const snapshot = Array.from(handlers);
  await Promise.all(
    snapshot.map(async (handler) => {
      try {
        await handler();
      } catch {
        // Ignore individual handler failures
      }
    })
  );
}

/**
 * Resolves with `"done"` when the promise settles or `"timeout"` after `ms`,
 * guaranteeing the refreshing indicator never spins forever on weak networks.
 */
export function withSafetyTimeout(
  promise: Promise<unknown>,
  ms: number = PULL_REFRESH_SAFETY_TIMEOUT_MS
): Promise<"done" | "timeout"> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve("timeout");
    }, ms);
    promise.then(
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve("done");
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve("done");
      }
    );
  });
}
