/**
 * Resilient fetch wrapper for weak-network and offline resilience.
 * - Enforces request timeouts via AbortController.
 * - Automatically retries idempotent GET requests with exponential backoff + jitter
 *   on transient network/timeout/502/503/504 failures.
 * - Never retries non-GET requests automatically unless explicitly opted in.
 * - Classifies errors into structured codes with friendly pt-BR messages.
 * - Reports latency and failure telemetry to registered network observers.
 */

export type OfflineFetchErrorCode =
  | "OFFLINE"
  | "TIMEOUT"
  | "NETWORK"
  | "APP_LOCKED"
  | "UNAUTHORIZED"
  | "HTTP_ERROR";

export class OfflineFetchError extends Error {
  readonly code: OfflineFetchErrorCode;
  readonly status: number | null;
  readonly isNetworkLike: boolean;

  constructor(
    message: string,
    code: OfflineFetchErrorCode,
    status: number | null = null
  ) {
    super(message);
    this.name = "OfflineFetchError";
    this.code = code;
    this.status = status;
    this.isNetworkLike =
      code === "OFFLINE" || code === "TIMEOUT" || code === "NETWORK";
  }
}

export interface NetworkTelemetryEvent {
  type: "success" | "timeout" | "network" | "app_locked" | "unauthorized";
  durationMs?: number;
  url: string;
}

type TelemetryListener = (event: NetworkTelemetryEvent) => void;
const telemetryListeners = new Set<TelemetryListener>();

export function subscribeFetchTelemetry(
  listener: TelemetryListener
): () => void {
  telemetryListeners.add(listener);
  return () => {
    telemetryListeners.delete(listener);
  };
}

function emitTelemetry(event: NetworkTelemetryEvent): void {
  telemetryListeners.forEach((listener) => {
    try {
      listener(event);
    } catch {
      // Ignore observer errors
    }
  });
}

export interface ResilientFetchOptions extends RequestInit {
  /** Timeout per attempt in milliseconds (default: 12000 for GET, 15000 for writes). */
  timeoutMs?: number;
  /** Number of automatic retries for idempotent GET requests (default: 2 for GET, 0 for mutations). */
  retries?: number;
  /** Base backoff delay in ms (default: 600). */
  retryBaseDelayMs?: number;
  /** Optional idempotency key sent as X-Idempotency-Key. */
  idempotencyKey?: string;
  /** Custom fetch implementation (primarily for unit tests). */
  fetchImpl?: typeof fetch;
  /** Disable reporting telemetry (e.g. for health probes). */
  skipTelemetry?: boolean;
}

const RETRYABLE_HTTP_STATUSES = new Set([502, 503, 504]);

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === "AbortError" || err.name === "TimeoutError")
  );
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Returns true when an error indicates the device is offline or the request failed
 * due to a network/timeout interruption (eligible for offline fallback/queueing).
 */
export function isNetworkUnavailableError(err: unknown): boolean {
  if (err instanceof OfflineFetchError) {
    return err.isNetworkLike;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (err instanceof TypeError) {
    // Browsers throw TypeError ("Failed to fetch" / "Load failed" / "NetworkError") on offline/network drop
    return true;
  }
  return isAbortError(err);
}

export function getFriendlyNetworkErrorMessage(err: unknown): string {
  if (err instanceof OfflineFetchError) {
    return err.message;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "Você está sem internet. Verifique sua conexão e tente novamente.";
  }
  if (isAbortError(err)) {
    return "A conexão demorou muito para responder. Tente novamente em instantes.";
  }
  return "Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.";
}

export async function resilientFetch(
  input: string | URL,
  options: ResilientFetchOptions = {}
): Promise<Response> {
  const {
    timeoutMs,
    retries,
    retryBaseDelayMs = 600,
    idempotencyKey,
    fetchImpl = fetch,
    skipTelemetry = false,
    signal: externalSignal,
    headers: rawHeaders,
    ...restInit
  } = options;

  const url = typeof input === "string" ? input : input.toString();
  const method = (restInit.method ?? "GET").toUpperCase();
  const isGet = method === "GET" || method === "HEAD";
  const effectiveTimeoutMs = timeoutMs ?? (isGet ? 12_000 : 15_000);
  const maxRetries = retries ?? (isGet ? 2 : 0);

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    if (!skipTelemetry) {
      emitTelemetry({ type: "network", url });
    }
    throw new OfflineFetchError(
      "Você está sem internet. Verifique sua conexão e tente novamente.",
      "OFFLINE",
      null
    );
  }

  const headers = new Headers(rawHeaders);
  if (idempotencyKey) {
    headers.set("X-Idempotency-Key", idempotencyKey);
  }

  let attempt = 0;

  while (true) {
    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener("abort", onExternalAbort, {
          once: true,
        });
      }
    }

    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeoutMs);

    const startedAt = Date.now();
    try {
      const response = await fetchImpl(input, {
        ...restInit,
        headers,
        signal: controller.signal,
      });
      const durationMs = Date.now() - startedAt;

      if (response.status === 423) {
        if (!skipTelemetry) {
          emitTelemetry({ type: "app_locked", url, durationMs });
        }
        return response;
      }

      if (response.status === 401) {
        if (!skipTelemetry) {
          emitTelemetry({ type: "unauthorized", url, durationMs });
        }
        return response;
      }

      if (
        isGet &&
        RETRYABLE_HTTP_STATUSES.has(response.status) &&
        attempt < maxRetries
      ) {
        attempt += 1;
        const backoff =
          retryBaseDelayMs * Math.pow(2, attempt - 1) +
          Math.floor(Math.random() * 200);
        await sleep(backoff, externalSignal);
        continue;
      }

      if (!skipTelemetry) {
        emitTelemetry({ type: "success", url, durationMs });
      }
      return response;
    } catch (err) {
      if (externalSignal?.aborted && !timedOut) {
        throw err;
      }

      const isTimeout = timedOut || isAbortError(err);
      const isOfflineNow =
        typeof navigator !== "undefined" && navigator.onLine === false;

      if (!isOfflineNow && isGet && attempt < maxRetries) {
        attempt += 1;
        const backoff =
          retryBaseDelayMs * Math.pow(2, attempt - 1) +
          Math.floor(Math.random() * 200);
        await sleep(backoff, externalSignal);
        continue;
      }

      if (!skipTelemetry) {
        emitTelemetry({
          type: isTimeout ? "timeout" : "network",
          url,
        });
      }

      if (isOfflineNow) {
        throw new OfflineFetchError(
          "Você está sem internet. Verifique sua conexão e tente novamente.",
          "OFFLINE",
          null
        );
      }

      if (isTimeout) {
        throw new OfflineFetchError(
          "A conexão demorou muito para responder. Tente novamente em instantes.",
          "TIMEOUT",
          null
        );
      }

      throw new OfflineFetchError(
        "Falha de conexão com o servidor. Verifique sua internet e tente novamente.",
        "NETWORK",
        null
      );
    } finally {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    }
  }
}
