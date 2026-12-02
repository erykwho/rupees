import { describe, expect, it, vi } from "vitest";
import {
  OfflineFetchError,
  isNetworkUnavailableError,
  resilientFetch,
  subscribeFetchTelemetry,
} from "@/lib/offline/resilient-fetch";

describe("resilientFetch weak-network and offline resilience", () => {
  it("retries idempotent GET requests on 503 and succeeds on subsequent attempt", async () => {
    let calls = 0;
    const mockFetch: typeof fetch = vi.fn(async () => {
      calls += 1;
      if (calls < 2) {
        return new Response(JSON.stringify({ error: "unavailable" }), {
          status: 503,
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const res = await resilientFetch("/api/portfolio", {
      fetchImpl: mockFetch,
      retries: 2,
      retryBaseDelayMs: 5,
    });

    expect(res.status).toBe(200);
    expect(calls).toBe(2);
  });

  it("never auto-retries POST mutations and forwards X-Idempotency-Key", async () => {
    let receivedHeader: string | null = null;
    const mockFetch: typeof fetch = vi.fn(async (_input, init) => {
      const headers = new Headers(init?.headers);
      receivedHeader = headers.get("x-idempotency-key");
      throw new TypeError("Failed to fetch");
    });

    await expect(
      resilientFetch("/api/transactions", {
        method: "POST",
        idempotencyKey: "idem_1234567890",
        fetchImpl: mockFetch,
        retryBaseDelayMs: 5,
      })
    ).rejects.toMatchObject({
      name: "OfflineFetchError",
      code: "NETWORK",
      isNetworkLike: true,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(receivedHeader).toBe("idem_1234567890");
  });

  it("aborts slow requests with TIMEOUT OfflineFetchError and emits telemetry", async () => {
    const events: string[] = [];
    const unsub = subscribeFetchTelemetry((e) => events.push(e.type));

    const mockFetch: typeof fetch = vi.fn(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        })
    );

    try {
      await expect(
        resilientFetch("/api/savings", {
          fetchImpl: mockFetch,
          timeoutMs: 20,
          retries: 0,
        })
      ).rejects.toSatisfy((err: unknown) => {
        return (
          err instanceof OfflineFetchError &&
          err.code === "TIMEOUT" &&
          isNetworkUnavailableError(err)
        );
      });
      expect(events).toContain("timeout");
    } finally {
      unsub();
    }
  });

  it("returns 423 APP_LOCKED immediately without retrying and emits app_locked telemetry", async () => {
    const events: string[] = [];
    const unsub = subscribeFetchTelemetry((e) => events.push(e.type));

    const mockFetch: typeof fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ code: "APP_LOCKED" }), { status: 423 })
    );

    try {
      const res = await resilientFetch("/api/portfolio", {
        fetchImpl: mockFetch,
        retries: 2,
      });
      expect(res.status).toBe(423);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(events).toContain("app_locked");
    } finally {
      unsub();
    }
  });
});
