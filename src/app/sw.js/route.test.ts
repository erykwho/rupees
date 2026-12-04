import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/sw.js/route";

interface MockIdbOptions {
  initialSession?: Record<string, unknown> | null;
  staleReadOverride?: () => Record<string, unknown> | null;
  timeline?: string[];
}

function createMockSwEnv(options: MockIdbOptions = {}) {
  const timeline = options.timeline ?? [];
  const cacheStore = new Map<string, Map<string, Response>>();
  const metaStore = new Map<string, { key: string; value: unknown }>();
  if (options.initialSession) {
    metaStore.set("session", { key: "session", value: options.initialSession });
  }

  let idbOpenCount = 0;

  const mockIndexedDb = {
    open() {
      idbOpenCount += 1;
      timeline.push("idb.open");
      const req: Record<string, unknown> = {
        result: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
      };
      const db = {
        objectStoreNames: {
          contains: (storeName: string) =>
            storeName === "meta" ||
            storeName === "snapshots" ||
            storeName === "outbox",
        },
        onclose: null as null | (() => void),
        onversionchange: null as null | (() => void),
        onerror: null as null | (() => void),
        close: () => {
          if (typeof db.onclose === "function") db.onclose();
        },
        transaction(storeName: string, mode: string) {
          const tx: Record<string, unknown> = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore(name: string) {
              if (name !== storeName) throw new Error("Unknown store");
              return {
                get(key: string) {
                  const getReq: Record<string, unknown> = {
                    result: undefined,
                    onsuccess: null,
                    onerror: null,
                  };
                  queueMicrotask(() => {
                    if (
                      mode === "readonly" &&
                      key === "session" &&
                      options.staleReadOverride
                    ) {
                      const overrideVal = options.staleReadOverride();
                      getReq.result = overrideVal
                        ? { key: "session", value: overrideVal }
                        : undefined;
                    } else {
                      getReq.result = metaStore.get(key);
                    }
                    if (typeof getReq.onsuccess === "function") {
                      (getReq.onsuccess as () => void)();
                    }
                    if (mode === "readonly" && typeof tx.oncomplete === "function") {
                      (tx.oncomplete as () => void)();
                    }
                  });
                  return getReq;
                },
                put(record: { key: string; value: unknown }) {
                  const putReq: Record<string, unknown> = {
                    result: record.key,
                    onsuccess: null,
                    onerror: null,
                  };
                  metaStore.set(record.key, record);
                  queueMicrotask(() => {
                    if (typeof putReq.onsuccess === "function") {
                      (putReq.onsuccess as () => void)();
                    }
                    if (typeof tx.oncomplete === "function") {
                      (tx.oncomplete as () => void)();
                    }
                  });
                  return putReq;
                },
              };
            },
          };
          return tx;
        },
      };
      req.result = db;
      queueMicrotask(() => {
        if (typeof req.onsuccess === "function") {
          (req.onsuccess as () => void)();
        }
      });
      return req;
    },
  };

  function getOrCreateCache(name: string) {
    let map = cacheStore.get(name);
    if (!map) {
      map = new Map<string, Response>();
      cacheStore.set(name, map);
    }
    return {
      async match(key: string | Request) {
        const url = typeof key === "string" ? key : key.url;
        const found = map!.get(url);
        return found ? found.clone() : undefined;
      },
      async put(key: string | Request, value: Response) {
        const url = typeof key === "string" ? key : key.url;
        map!.set(url, value.clone());
      },
      async keys() {
        return Array.from(map!.keys()).map((u) => new Request(u));
      },
    };
  }

  const mockCaches = {
    async open(name: string) {
      timeline.push(`caches.open:${name}`);
      return getOrCreateCache(name);
    },
    async keys() {
      return Array.from(cacheStore.keys());
    },
    async delete(name: string) {
      return cacheStore.delete(name);
    },
  };

  const listeners = new Map<string, Array<(event: unknown) => void>>();
  let fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> =
    async () => new Response("<html><body>ok</body></html>", { status: 200 });

  const selfObj: Record<string, unknown> = {
    location: new URL("https://rupees.test/"),
    addEventListener(type: string, fn: (event: unknown) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    skipWaiting: vi.fn(() => Promise.resolve()),
    clients: {
      claim: vi.fn(() => Promise.resolve()),
      matchAll: vi.fn(async () => []),
    },
  };

  const sandbox: Record<string, unknown> = {
    self: selfObj,
    indexedDB: mockIndexedDb,
    caches: mockCaches,
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      timeline.push("fetch");
      return fetchImpl(input, init);
    },
    URL,
    Request,
    Response,
    Headers,
    TextDecoder,
    Symbol,
    Promise,
    Set,
    Map,
    Array,
    Object,
    Date,
    Math,
    Error,
    JSON,
    Boolean,
    Number,
    String,
    setTimeout,
    clearTimeout,
  };

  return {
    sandbox,
    cacheStore,
    metaStore,
    timeline,
    getIdbOpenCount: () => idbOpenCount,
    setFetchImpl(
      fn: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
    ) {
      fetchImpl = fn;
    },
    async load() {
      const res = GET();
      const script = await res.text();
      const context = vm.createContext(sandbox);
      vm.runInContext(
        `${script}
self.__testHooks = {
  attachBackgroundTracker,
  resolveSessionContext,
  isLockedFailClosed,
  isErrorFallbackHtml,
  getSessionContext: () => ({ ...sessionContext }),
  getSwVersion: () => SW_VERSION,
};`,
        context
      );
      return selfObj.__testHooks as {
        attachBackgroundTracker: (event: {
          waitUntil: (p: Promise<unknown>) => void;
        }) => {
          track: (p: Promise<unknown>) => void;
          finish: () => Promise<void>;
        };
        resolveSessionContext: (opts?: { forceIdb?: boolean }) => Promise<{
          activeUserId: string | null;
          appLockEnabled: boolean;
          appLockExpiresAtMs: number | null;
          slowMode: boolean;
        }>;
        isLockedFailClosed: (ctx: unknown) => boolean;
        isErrorFallbackHtml: (html: string) => boolean;
        getSessionContext: () => {
          activeUserId: string | null;
          appLockEnabled: boolean;
          appLockExpiresAtMs: number | null;
          slowMode: boolean;
        };
        getSwVersion: () => string;
      };
    },
    dispatchMessage(data: Record<string, unknown>) {
      const waitPromises: Promise<unknown>[] = [];
      const event = {
        data,
        waitUntil: (p: Promise<unknown>) => waitPromises.push(p),
      };
      for (const fn of listeners.get("message") ?? []) {
        fn(event);
      }
      return Promise.allSettled(waitPromises);
    },
    dispatchFetch(request: Request) {
      let respondPromise: Promise<Response> | null = null;
      const waitPromises: Promise<unknown>[] = [];
      let waitUntilCalledSync = false;
      const event = {
        request,
        respondWith(p: Promise<Response> | Response) {
          respondPromise = Promise.resolve(p);
        },
        waitUntil(p: Promise<unknown>) {
          waitUntilCalledSync = true;
          waitPromises.push(p);
        },
      };
      for (const fn of listeners.get("fetch") ?? []) {
        fn(event);
      }
      return {
        intercepted: respondPromise !== null,
        waitUntilCalledSync,
        responsePromise: respondPromise as Promise<Response> | null,
        waitUntilAll: () => Promise.allSettled(waitPromises),
      };
    },
  };
}

function makeResponseWithUrl(
  body: string,
  init: ResponseInit,
  url: string,
  redirected = false
): Response {
  const res = new Response(body, init);
  Object.defineProperty(res, "url", { value: url });
  Object.defineProperty(res, "redirected", { value: redirected });
  return res;
}

describe("Service Worker (/sw.js) non-blocking & fail-closed guarantees", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("drains multi-wave dynamically enqueued tasks in attachBackgroundTracker.finish() even when a wave rejects", async () => {
    const env = createMockSwEnv();
    const hooks = await env.load();

    const completed: string[] = [];
    let waitedPromise: Promise<unknown> | null = null;
    const bg = hooks.attachBackgroundTracker({
      waitUntil(p) {
        waitedPromise = p;
      },
    });
    expect(waitedPromise).not.toBeNull();

    bg.track(Promise.reject(new Error("wave-1-failure")));
    bg.track(
      new Promise<void>((resolve) => {
        setTimeout(() => {
          completed.push("wave-1");
          bg.track(
            new Promise<void>((resolve2) => {
              setTimeout(() => {
                completed.push("wave-2");
                bg.track(
                  Promise.resolve().then(() => {
                    completed.push("wave-3");
                  })
                );
                resolve2();
              }, 10);
            })
          );
          resolve();
        }, 10);
      })
    );

    await bg.finish();
    await waitedPromise;

    expect(completed).toEqual(["wave-1", "wave-2", "wave-3"]);
  });

  it("starts fetch() synchronously on line 1 before any IDB or CacheStorage reads, and reuses persistent IDB via sessionHydrated", async () => {
    const timeline: string[] = [];
    const env = createMockSwEnv({
      timeline,
      initialSession: {
        activeUserId: "user-1",
        appLockEnabled: false,
        appLockExpiresAtMs: null,
      },
    });
    const hooks = await env.load();

    env.setFetchImpl(async () =>
      makeResponseWithUrl(
        "<!DOCTYPE html><html><body><h1>Carteira</h1></body></html>",
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
        "https://rupees.test/carteira"
      )
    );

    // Cold SW navigation: fetch() must happen BEFORE idb.open or caches.open
    const navReq = new Request("https://rupees.test/carteira");
    Object.defineProperty(navReq, "mode", { value: "navigate" });
    const nav = env.dispatchFetch(navReq);
    expect(nav.intercepted).toBe(true);
    expect(nav.waitUntilCalledSync).toBe(true);
    expect(timeline[0]).toBe("fetch");

    const navRes = await nav.responsePromise!;
    expect(navRes.status).toBe(200);
    await nav.waitUntilAll();

    // Cold SW woke up and resolved userId from IDB inside persistToCache -> page was cached!
    const pageCacheName = `rupees-pages-user-1-${hooks.getSwVersion()}`;
    expect(
      env.cacheStore.get(pageCacheName)?.has("https://rupees.test/carteira")
    ).toBe(true);
    expect(env.getIdbOpenCount()).toBe(1);

    // Second online request (API GET): sessionHydrated is now true -> 0 additional IDB opens!
    timeline.length = 0;
    env.setFetchImpl(async () =>
      makeResponseWithUrl(
        JSON.stringify({ ok: true }),
        { status: 200, headers: { "Content-Type": "application/json" } },
        "https://rupees.test/api/portfolio"
      )
    );
    const api = env.dispatchFetch(
      new Request("https://rupees.test/api/portfolio")
    );
    expect(timeline[0]).toBe("fetch");
    expect((await api.responsePromise!).status).toBe(200);
    await api.waitUntilAll();
    expect(env.getIdbOpenCount()).toBe(1);

    // RSC request: fetch() is line 1 and payload is NEVER cached
    timeline.length = 0;
    const rsc = env.dispatchFetch(
      new Request("https://rupees.test/carteira?_rsc=abc", {
        headers: { RSC: "1" },
      })
    );
    expect(timeline[0]).toBe("fetch");
    expect((await rsc.responsePromise!).status).toBe(200);
    await rsc.waitUntilAll();
    for (const map of env.cacheStore.values()) {
      expect(map.has("https://rupees.test/carteira?_rsc=abc")).toBe(false);
    }
  });

  it("enforces persisted monotonic App Lock revocation on 423 and /unlock until a fresh SET_SESSION_CONTEXT unlocks", async () => {
    const futureExpiry = Date.now() + 600_000;
    let returnStaleIdb = false;

    const env = createMockSwEnv({
      initialSession: {
        activeUserId: "user-lock",
        appLockEnabled: true,
        appLockExpiresAtMs: futureExpiry,
      },
      staleReadOverride: () =>
        returnStaleIdb
          ? {
              activeUserId: "user-lock",
              appLockEnabled: true,
              appLockExpiresAtMs: futureExpiry,
            }
          : null,
    });
    const hooks = await env.load();

    // Seed cached page + cached API
    const ver = hooks.getSwVersion();
    const pageCache = await (env.sandbox.caches as CacheStorage).open(
      `rupees-pages-user-lock-${ver}`
    );
    await pageCache.put(
      "https://rupees.test/carteira",
      new Response("<html><body>Sensitive Portfolio</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      })
    );
    const apiCache = await (env.sandbox.caches as CacheStorage).open(
      `rupees-api-user-lock-${ver}`
    );
    await apiCache.put(
      "https://rupees.test/api/portfolio",
      new Response(JSON.stringify({ total: 100000 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const beforeRevokeMs = Date.now() - 5_000;

    // Server returns 423 on API GET -> revokes in memory AND persists appLockExpiresAtMs: 0 in IDB
    env.setFetchImpl(async () =>
      makeResponseWithUrl(
        JSON.stringify({ code: "APP_LOCKED" }),
        { status: 423, headers: { "Content-Type": "application/json" } },
        "https://rupees.test/api/portfolio"
      )
    );
    const lockedApi = env.dispatchFetch(
      new Request("https://rupees.test/api/portfolio")
    );
    expect((await lockedApi.responsePromise!).status).toBe(423);
    await lockedApi.waitUntilAll();

    // Verify IDB persisted appLockExpiresAtMs: 0
    const persisted = env.metaStore.get("session")?.value as Record<
      string,
      unknown
    >;
    expect(persisted.appLockEnabled).toBe(true);
    expect(persisted.appLockExpiresAtMs).toBe(0);

    // Even if IDB returns a stale non-expired timestamp, monotonic revocation refuses to un-revoke!
    returnStaleIdb = true;
    const forcedCtx = await hooks.resolveSessionContext({ forceIdb: true });
    expect(forcedCtx.appLockEnabled).toBe(true);
    expect(forcedCtx.appLockExpiresAtMs).toBe(0);
    expect(hooks.isLockedFailClosed(forcedCtx)).toBe(true);

    // Stale SET_SESSION_CONTEXT from pre-lock tab (e.g. slowMode toggle) must NOT clear revocation
    await env.dispatchMessage({
      type: "SET_SESSION_CONTEXT",
      userId: "user-lock",
      appLockEnabled: true,
      appLockExpiresAtMs: futureExpiry,
      slowMode: true,
      sessionUpdatedAtMs: beforeRevokeMs,
    });
    expect(hooks.getSessionContext().appLockExpiresAtMs).toBe(0);

    // Going offline MUST block both cached navigation (/offline?locked=1) and cached API (423)
    env.setFetchImpl(async () => {
      throw new TypeError("Failed to fetch");
    });

    const offlineNavReq = new Request("https://rupees.test/carteira");
    Object.defineProperty(offlineNavReq, "mode", { value: "navigate" });
    const offlineNav = env.dispatchFetch(offlineNavReq);
    const offlineNavRes = await offlineNav.responsePromise!;
    expect(offlineNavRes.status).toBe(302);
    expect(offlineNavRes.headers.get("location")).toContain("/offline?locked=1");

    const offlineApi = env.dispatchFetch(
      new Request("https://rupees.test/api/portfolio")
    );
    const offlineApiRes = await offlineApi.responsePromise!;
    expect(offlineApiRes.status).toBe(423);
    expect(await offlineApiRes.json()).toMatchObject({ code: "APP_LOCKED" });

    // Fresh server unlock SET_SESSION_CONTEXT clears revocation -> offline cache works again
    returnStaleIdb = false;
    const freshUnlockExpiry = Date.now() + 900_000;
    env.metaStore.set("session", {
      key: "session",
      value: {
        activeUserId: "user-lock",
        appLockEnabled: true,
        appLockExpiresAtMs: freshUnlockExpiry,
      },
    });
    await env.dispatchMessage({
      type: "SET_SESSION_CONTEXT",
      userId: "user-lock",
      appLockEnabled: true,
      appLockExpiresAtMs: freshUnlockExpiry,
      slowMode: false,
      sessionUpdatedAtMs: Date.now() + 10,
    });

    const unlockedOfflineApi = env.dispatchFetch(
      new Request("https://rupees.test/api/portfolio")
    );
    const unlockedRes = await unlockedOfflineApi.responsePromise!;
    expect(unlockedRes.status).toBe(200);
    expect(unlockedRes.headers.get("X-Rupees-Cache-Fallback")).toBe("1");
  });

  it("never caches forbidden routes, 401/423 responses, or HTTP 200 streaming HTML containing NEXT_HTTP_ERROR_FALLBACK", async () => {
    const env = createMockSwEnv({
      initialSession: {
        activeUserId: "user-2",
        appLockEnabled: false,
        appLockExpiresAtMs: null,
      },
    });
    const hooks = await env.load();

    // 1) Forbidden paths are never intercepted
    for (const forbidden of [
      "/login",
      "/unlock",
      "/api/auth/session",
      "/api/security/status",
      "/api/health",
      "/sw.js",
    ]) {
      const req = new Request(`https://rupees.test${forbidden}`);
      const res = env.dispatchFetch(req);
      expect(res.intercepted, `${forbidden} should not be intercepted`).toBe(
        false
      );
    }

    // 2) Seed healthy cached HTML for /carteira
    const pageCacheName = `rupees-pages-user-2-${hooks.getSwVersion()}`;
    const healthyHtml = "<!DOCTYPE html><html><body><h1>Healthy</h1></body></html>";
    env.setFetchImpl(async () =>
      makeResponseWithUrl(
        healthyHtml,
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
        "https://rupees.test/carteira"
      )
    );
    const req1 = new Request("https://rupees.test/carteira");
    Object.defineProperty(req1, "mode", { value: "navigate" });
    const nav1 = env.dispatchFetch(req1);
    await nav1.responsePromise;
    await nav1.waitUntilAll();
    expect(
      await env.cacheStore
        .get(pageCacheName)
        ?.get("https://rupees.test/carteira")
        ?.clone()
        .text()
    ).toContain("Healthy");

    // 3) Streamed HTTP 200 containing NEXT_HTTP_ERROR_FALLBACK must NOT overwrite healthy cache
    env.setFetchImpl(async () =>
      makeResponseWithUrl(
        "<!DOCTYPE html><html><body><!-- NEXT_HTTP_ERROR_FALLBACK;500 --></body></html>",
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
        "https://rupees.test/carteira"
      )
    );
    const req2 = new Request("https://rupees.test/carteira");
    Object.defineProperty(req2, "mode", { value: "navigate" });
    const nav2 = env.dispatchFetch(req2);
    await nav2.responsePromise;
    await nav2.waitUntilAll();
    expect(
      await env.cacheStore
        .get(pageCacheName)
        ?.get("https://rupees.test/carteira")
        ?.clone()
        .text()
    ).toContain("Healthy");

    // 4) 401 response purges all user caches synchronously
    env.setFetchImpl(async () =>
      makeResponseWithUrl(
        JSON.stringify({ error: "unauthorized" }),
        { status: 401, headers: { "Content-Type": "application/json" } },
        "https://rupees.test/api/portfolio"
      )
    );
    const api401 = env.dispatchFetch(
      new Request("https://rupees.test/api/portfolio")
    );
    expect((await api401.responsePromise!).status).toBe(401);
    expect(env.cacheStore.has(pageCacheName)).toBe(false);
  });

  it("persists appLockExpiresAtMs: 0 to IDB when navigation or prewarm redirects to /unlock", async () => {
    const futureExpiry = Date.now() + 600_000;
    const env = createMockSwEnv({
      initialSession: {
        activeUserId: "user-unlock",
        appLockEnabled: true,
        appLockExpiresAtMs: futureExpiry,
      },
    });
    const hooks = await env.load();

    // Navigation redirected to /unlock
    env.setFetchImpl(async () =>
      makeResponseWithUrl(
        "<html><body>Unlock</body></html>",
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
        "https://rupees.test/unlock",
        true
      )
    );
    const navReq = new Request("https://rupees.test/carteira");
    Object.defineProperty(navReq, "mode", { value: "navigate" });
    const nav = env.dispatchFetch(navReq);
    await nav.responsePromise;
    await nav.waitUntilAll();

    expect(
      (env.metaStore.get("session")?.value as Record<string, unknown>)
        .appLockExpiresAtMs
    ).toBe(0);
    expect(hooks.isLockedFailClosed(hooks.getSessionContext())).toBe(true);

    // Unlock fresh, then test prewarm redirect to /unlock
    const nextExpiry = Date.now() + 900_000;
    env.metaStore.set("session", {
      key: "session",
      value: {
        activeUserId: "user-unlock",
        appLockEnabled: true,
        appLockExpiresAtMs: nextExpiry,
      },
    });
    await env.dispatchMessage({
      type: "SET_SESSION_CONTEXT",
      userId: "user-unlock",
      appLockEnabled: true,
      appLockExpiresAtMs: nextExpiry,
      slowMode: false,
      sessionUpdatedAtMs: Date.now() + 10,
    });
    expect(hooks.isLockedFailClosed(hooks.getSessionContext())).toBe(false);

    const prewarmReq = new Request("https://rupees.test/mes", {
      headers: { "X-Rupees-Prewarm": "1" },
    });
    const prewarm = env.dispatchFetch(prewarmReq);
    const prewarmRes = await prewarm.responsePromise!;
    expect(prewarmRes.status).toBe(423);
    expect(
      (env.metaStore.get("session")?.value as Record<string, unknown>)
        .appLockExpiresAtMs
    ).toBe(0);
    expect(hooks.isLockedFailClosed(hooks.getSessionContext())).toBe(true);
  });

  it("uses 2-stage timeout: serves cached fallback at softTimeoutMs when cached, otherwise waits up to 15000ms", async () => {
    vi.useFakeTimers();

    const env = createMockSwEnv({
      initialSession: {
        activeUserId: "user-slow",
        appLockEnabled: false,
        appLockExpiresAtMs: null,
      },
    });
    const hooks = await env.load();
    await env.dispatchMessage({
      type: "SET_SESSION_CONTEXT",
      userId: "user-slow",
      appLockEnabled: false,
      appLockExpiresAtMs: null,
      slowMode: true, // softTimeoutMs = 3500ms
    });

    const ver = hooks.getSwVersion();
    const apiCache = await (env.sandbox.caches as CacheStorage).open(
      `rupees-api-user-slow-${ver}`
    );
    await apiCache.put(
      "https://rupees.test/api/portfolio",
      new Response(JSON.stringify({ source: "cache" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    // Case A: cached URL -> resolves with cached fallback at 3500ms and updates cache when slow network resolves later
    let resolveSlowCached!: (res: Response) => void;
    env.setFetchImpl(
      () =>
        new Promise<Response>((resolve) => {
          resolveSlowCached = resolve;
        })
    );

    const cachedFetch = env.dispatchFetch(
      new Request("https://rupees.test/api/portfolio")
    );
    await vi.advanceTimersByTimeAsync(3500);
    const fallbackRes = await cachedFetch.responsePromise!;
    expect(fallbackRes.headers.get("X-Rupees-Cache-Fallback")).toBe("1");
    expect(await fallbackRes.json()).toEqual({ source: "cache" });

    // Network eventually finishes at 5000ms -> updates cache via background waitUntil
    resolveSlowCached(
      makeResponseWithUrl(
        JSON.stringify({ source: "fresh-after-timeout" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
        "https://rupees.test/api/portfolio"
      )
    );
    await cachedFetch.waitUntilAll();
    const updatedCached = await env.cacheStore
      .get(`rupees-api-user-slow-${ver}`)
      ?.get("https://rupees.test/api/portfolio")
      ?.json();
    expect(updatedCached).toEqual({ source: "fresh-after-timeout" });

    // Case B: uncached URL -> does NOT abort at 3500ms; returns live response arriving at 10000ms (< 15000ms)
    let resolveSlowUncached!: (res: Response) => void;
    env.setFetchImpl(
      () =>
        new Promise<Response>((resolve) => {
          resolveSlowUncached = resolve;
        })
    );
    const uncachedFetch = env.dispatchFetch(
      new Request("https://rupees.test/api/savings")
    );
    await vi.advanceTimersByTimeAsync(10_000);
    resolveSlowUncached(
      makeResponseWithUrl(
        JSON.stringify({ source: "live-at-10s" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
        "https://rupees.test/api/savings"
      )
    );
    const liveRes = await uncachedFetch.responsePromise!;
    expect(liveRes.status).toBe(200);
    expect(await liveRes.json()).toEqual({ source: "live-at-10s" });
    await uncachedFetch.waitUntilAll();
  });
});
