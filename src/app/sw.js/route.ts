export const dynamic = "force-static";

const SW_VERSION = (
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.VERCEL_DEPLOYMENT_ID ||
  "dev-v3"
)
  .replace(/[^a-zA-Z0-9_-]/g, "")
  .slice(0, 12);

const SW_SCRIPT = `/* Rupees PWA Service Worker (version: ${SW_VERSION}) */
const SW_VERSION = ${JSON.stringify(SW_VERSION)};
const STATIC_CACHE = "rupees-static-" + SW_VERSION;
const PAGE_CACHE_PREFIX = "rupees-pages-";
const API_CACHE_PREFIX = "rupees-api-";
const OFFLINE_DB_NAME = "rupees-offline-v1";
const OFFLINE_META_STORE = "meta";

const PRECACHE_URLS = [
  "/offline",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon.svg",
];

const CACHEABLE_API_PREFIXES = [
  "/api/portfolio",
  "/api/monthly-budget",
  "/api/savings",
  "/api/transactions",
  "/api/evolution",
  "/api/fixed-income",
  "/api/dividends",
  "/api/pension",
  "/api/goals",
  "/api/sector-goals",
  "/api/events",
  "/api/pending-launches",
];

const NEVER_CACHE_PATHS = [
  "/login",
  "/unlock",
  "/api/auth",
  "/api/security",
  "/api/health",
  "/sw.js",
];

const STRIP_CACHE_HEADERS = [
  "vary",
  "set-cookie",
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "cache-control",
  "pragma",
  "expires",
];

const TIMEOUT_SENTINEL = Symbol("SW_TIMEOUT");
const HARD_TIMEOUT_MS = 15000;

let sessionContext = {
  activeUserId: null,
  appLockEnabled: false,
  appLockExpiresAtMs: null,
  slowMode: false,
};
let sessionHydrated = false;
let lockRevokedAtMs = null;
let swDbPromise = null;

/**
 * Creates a Safari/WebKit-safe background task tracker by calling
 * event.waitUntil() synchronously during the fetch event dispatch.
 * Calling event.waitUntil() asynchronously inside .then() throws
 * InvalidStateError in iOS Safari/WebKit.
 *
 * finish() drains tasks in waves so promises enqueued mid-await
 * (e.g. after a soft-timeout fallback) are never dropped, and uses
 * Promise.allSettled so a rejection in one wave never aborts later waves.
 */
function attachBackgroundTracker(event) {
  const tasks = [];
  let resolveDone;
  let finishing = false;
  const donePromise = new Promise((resolve) => {
    resolveDone = resolve;
  });
  event.waitUntil(donePromise);
  return {
    track(promise) {
      tasks.push(Promise.resolve(promise).catch(() => {}));
    },
    finish() {
      if (finishing) return donePromise;
      finishing = true;
      (async () => {
        try {
          let idx = 0;
          while (idx < tasks.length) {
            const end = tasks.length;
            await Promise.allSettled(tasks.slice(idx, end));
            idx = end;
          }
        } finally {
          resolveDone();
        }
      })();
      return donePromise;
    },
  };
}

function openSwDb() {
  if (typeof indexedDB === "undefined" || !indexedDB) {
    return Promise.resolve(null);
  }
  if (swDbPromise) {
    return swDbPromise;
  }
  swDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(OFFLINE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(OFFLINE_META_STORE)) {
          db.createObjectStore(OFFLINE_META_STORE, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("snapshots")) {
          const s = db.createObjectStore("snapshots", { keyPath: "id" });
          s.createIndex("by_userId", "userId", { unique: false });
        }
        if (!db.objectStoreNames.contains("outbox")) {
          const o = db.createObjectStore("outbox", { keyPath: "id" });
          o.createIndex("by_userId", "userId", { unique: false });
          o.createIndex("by_createdAt", "createdAt", { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const resetHandle = () => {
          swDbPromise = null;
        };
        db.onclose = resetHandle;
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            // Ignore close error on versionchange
          }
          resetHandle();
        };
        db.onerror = resetHandle;
        resolve(db);
      };
      req.onerror = () => {
        swDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        swDbPromise = null;
        resolve(null);
      };
    } catch {
      swDbPromise = null;
      resolve(null);
    }
  });
  return swDbPromise;
}

async function readSessionMetaFromIdb() {
  const db = await openSwDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(OFFLINE_META_STORE)) {
        resolve(null);
        return;
      }
      const tx = db.transaction(OFFLINE_META_STORE, "readonly");
      const store = tx.objectStore(OFFLINE_META_STORE);
      const getReq = store.get("session");
      getReq.onsuccess = () => {
        const val =
          getReq.result && getReq.result.value ? getReq.result.value : null;
        resolve(val);
      };
      getReq.onerror = () => resolve(null);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      swDbPromise = null;
      resolve(null);
    }
  });
}

async function writeSessionLockRevokedToIdb(revokedAtMs) {
  const db = await openSwDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(OFFLINE_META_STORE)) {
        resolve();
        return;
      }
      const tx = db.transaction(OFFLINE_META_STORE, "readwrite");
      const store = tx.objectStore(OFFLINE_META_STORE);
      const getReq = store.get("session");
      getReq.onsuccess = () => {
        try {
          const existing =
            getReq.result &&
            getReq.result.value &&
            typeof getReq.result.value === "object"
              ? getReq.result.value
              : {};
          const nextValue = {
            ...existing,
            activeUserId:
              existing.activeUserId || sessionContext.activeUserId || null,
            appLockEnabled: true,
            appLockExpiresAtMs: 0,
            updatedAt: new Date(revokedAtMs).toISOString(),
          };
          store.put({ key: "session", value: nextValue });
        } catch {
          // Ignore IDB write error
        }
      };
      getReq.onerror = () => resolve();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      swDbPromise = null;
      resolve();
    }
  });
}

function revokeSessionAppLock() {
  const now = Date.now();
  lockRevokedAtMs =
    lockRevokedAtMs !== null ? Math.max(lockRevokedAtMs, now) : now;
  sessionContext = {
    ...sessionContext,
    appLockEnabled: true,
    appLockExpiresAtMs: 0,
  };
  return writeSessionLockRevokedToIdb(lockRevokedAtMs);
}

async function resolveSessionContext({ forceIdb = false } = {}) {
  if (!forceIdb && sessionHydrated && sessionContext.activeUserId) {
    return sessionContext;
  }

  const fromIdb = await readSessionMetaFromIdb();
  sessionHydrated = true;
  if (fromIdb && fromIdb.activeUserId) {
    // Monotonic revocation guard: an IDB read must NEVER overwrite an
    // in-memory revoked appLockExpiresAtMs === 0 with an older timestamp.
    const isRevokedInMemory =
      lockRevokedAtMs !== null && sessionContext.appLockExpiresAtMs === 0;
    const idbAppLockEnabled = Boolean(fromIdb.appLockEnabled);
    const idbAppLockExpiresAtMs =
      typeof fromIdb.appLockExpiresAtMs === "number"
        ? fromIdb.appLockExpiresAtMs
        : null;

    sessionContext = {
      ...sessionContext,
      activeUserId: fromIdb.activeUserId,
      appLockEnabled: isRevokedInMemory ? true : idbAppLockEnabled,
      appLockExpiresAtMs: isRevokedInMemory ? 0 : idbAppLockExpiresAtMs,
    };
  }
  return sessionContext;
}

function isLockedFailClosed(ctx) {
  if (!ctx || !ctx.appLockEnabled) return false;
  if (typeof ctx.appLockExpiresAtMs !== "number") return true;
  return Date.now() >= ctx.appLockExpiresAtMs;
}

function raceWithTimeout(promise, ms) {
  let timerId;
  const timeoutPromise = new Promise((resolve) => {
    timerId = setTimeout(() => resolve(TIMEOUT_SENTINEL), ms);
  });
  return Promise.race([
    promise.then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error, timedOut: false })
    ),
    timeoutPromise.then(() => ({ ok: false, timedOut: true })),
  ]).finally(() => {
    if (timerId !== undefined) clearTimeout(timerId);
  });
}

function getPageCacheName(userId) {
  return PAGE_CACHE_PREFIX + userId + "-" + SW_VERSION;
}

function getApiCacheName(userId) {
  return API_CACHE_PREFIX + userId + "-" + SW_VERSION;
}

async function purgeUserCaches(userId) {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => {
        if (!userId) {
          return (
            name.startsWith(PAGE_CACHE_PREFIX) ||
            name.startsWith(API_CACHE_PREFIX)
          );
        }
        return (
          name.startsWith(PAGE_CACHE_PREFIX + userId + "-") ||
          name.startsWith(API_CACHE_PREFIX + userId + "-")
        );
      })
      .map((name) => caches.delete(name))
  );
}

function isNeverCachePath(pathname) {
  return NEVER_CACHE_PATHS.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/")
  );
}

function isStaticAssetPath(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/favicon.ico" ||
    pathname === "/manifest.webmanifest"
  );
}

function isCacheableApiPath(pathname) {
  return CACHEABLE_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/")
  );
}

function buildCanonicalPageUrl(urlObj) {
  const clean = new URL(urlObj.href);
  clean.searchParams.delete("_rsc");
  clean.hash = "";
  return clean.href;
}

function buildPathnameOnlyUrl(urlObj) {
  return new URL(urlObj.pathname, self.location.origin).href;
}

function buildCleanHeaders(originalHeaders, extraHeaders) {
  const headers = new Headers(originalHeaders);
  STRIP_CACHE_HEADERS.forEach((h) => headers.delete(h));
  Object.entries(extraHeaders || {}).forEach(([k, v]) => headers.set(k, v));
  return headers;
}

function withCacheHeaders(response, extraHeaders) {
  const headers = new Headers(response.headers);
  Object.entries(extraHeaders).forEach(([k, v]) => headers.set(k, v));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function extractNextStaticUrls(text) {
  if (!text || typeof text !== "string") return [];
  const matches = text.match(/\\/_next\\/static\\/[^"'\\s<>\\\\)]+/g) || [];
  const unique = new Set();
  for (let i = 0; i < matches.length; i += 1) {
    const cleaned = matches[i].replace(/[;,]+$/, "");
    if (cleaned.length > 14 && cleaned.length < 300) {
      unique.add(cleaned);
    }
  }
  return Array.from(unique);
}

async function cacheStaticUrlList(urls) {
  if (!Array.isArray(urls) || urls.length === 0) return;
  const cache = await caches.open(STATIC_CACHE);
  const cssAssetsToScan = [];

  await Promise.all(
    urls.map(async (rawUrl) => {
      try {
        const resolved = new URL(rawUrl, self.location.origin);
        if (resolved.origin !== self.location.origin) return;
        if (!isStaticAssetPath(resolved.pathname)) return;

        const existing = await cache.match(resolved.href, { ignoreVary: true });
        if (existing) return;

        const res = await fetch(resolved.href, { credentials: "same-origin" });
        if (!res || !res.ok) return;

        const bodyBuf = await res.arrayBuffer();
        const headers = buildCleanHeaders(res.headers, {
          "Content-Type":
            res.headers.get("content-type") || "application/octet-stream",
        });
        await cache.put(
          resolved.href,
          new Response(bodyBuf, { status: 200, headers })
        );
        if (resolved.pathname.endsWith(".css")) {
          const cssText = new TextDecoder().decode(bodyBuf);
          if (cssText) cssAssetsToScan.push(cssText);
        }
      } catch {
        // Ignore individual static asset prefetch failures
      }
    })
  );

  if (cssAssetsToScan.length > 0) {
    const fontUrls = new Set();
    for (const cssText of cssAssetsToScan) {
      for (const u of extractNextStaticUrls(cssText)) {
        fontUrls.add(u);
      }
    }
    if (fontUrls.size > 0) {
      await Promise.all(
        Array.from(fontUrls).map(async (rawUrl) => {
          try {
            const resolved = new URL(rawUrl, self.location.origin);
            if (resolved.origin !== self.location.origin) return;
            const existing = await cache.match(resolved.href, { ignoreVary: true });
            if (existing) return;
            const res = await fetch(resolved.href, { credentials: "same-origin" });
            if (res && res.ok) {
              const bodyBuf = await res.arrayBuffer();
              const headers = buildCleanHeaders(res.headers, {
                "Content-Type":
                  res.headers.get("content-type") || "application/octet-stream",
              });
              await cache.put(
                resolved.href,
                new Response(bodyBuf, { status: 200, headers })
              );
            }
          } catch {
            // Ignore font prefetch failure
          }
        })
      );
    }
  }
}

function isErrorFallbackHtml(htmlText) {
  if (!htmlText || typeof htmlText !== "string") return true;
  return (
    htmlText.includes("NEXT_HTTP_ERROR_FALLBACK") ||
    htmlText.includes("__next_error__") ||
    htmlText.includes("data-rupees-error-fallback") ||
    htmlText.includes("Ocorreu um erro inesperado ao exibir esta tela")
  );
}

async function storeHtmlAndExtractStatic(pageCache, canonicalUrl, response) {
  const htmlText = await response.clone().text();
  if (isErrorFallbackHtml(htmlText)) {
    return null;
  }
  const headers = buildCleanHeaders(response.headers, {
    "Content-Type": "text/html; charset=utf-8",
    "X-Rupees-Cached-At": new Date().toISOString(),
  });
  await pageCache.put(
    canonicalUrl,
    new Response(htmlText, { status: 200, headers })
  );
  return extractNextStaticUrls(htmlText);
}

async function persistNavigationHtmlToCache(cacheClone, canonicalUrl) {
  try {
    const htmlText = await cacheClone.text();
    if (isErrorFallbackHtml(htmlText)) {
      return;
    }
    const ctx = await resolveSessionContext();
    const userId = ctx.activeUserId;
    if (!userId) return;

    const pageCache = await caches.open(getPageCacheName(userId));
    const headers = buildCleanHeaders(cacheClone.headers, {
      "Content-Type": "text/html; charset=utf-8",
      "X-Rupees-Cached-At": new Date().toISOString(),
    });
    await pageCache.put(
      canonicalUrl,
      new Response(htmlText, { status: 200, headers })
    );
    const subresources = extractNextStaticUrls(htmlText);
    if (subresources.length > 0) {
      await cacheStaticUrlList(subresources);
    }
  } catch {
    // Ignore background cache write errors
  }
}

async function persistApiResponseToCache(cacheClone, cacheKey) {
  try {
    const bodyText = await cacheClone.text();
    const ctx = await resolveSessionContext();
    const userId = ctx.activeUserId;
    if (!userId) return;

    const apiCache = await caches.open(getApiCacheName(userId));
    const headers = buildCleanHeaders(cacheClone.headers, {
      "Content-Type":
        cacheClone.headers.get("content-type") || "application/json",
      "X-Rupees-Cached-At": new Date().toISOString(),
    });
    await apiCache.put(
      cacheKey,
      new Response(bodyText, { status: cacheClone.status, headers })
    );
  } catch {
    // Ignore background cache write errors
  }
}

async function persistStaticToCache(cache, url, cacheClone) {
  try {
    const bodyBuf = await cacheClone.arrayBuffer();
    const headers = buildCleanHeaders(cacheClone.headers, {
      "Content-Type":
        cacheClone.headers.get("content-type") || "application/octet-stream",
    });
    await cache.put(url, new Response(bodyBuf, { status: 200, headers }));
  } catch {
    // Ignore background cache write errors
  }
}

async function matchCachedPage(pageCache, urlObj) {
  if (!pageCache) return null;
  const exactUrl = buildCanonicalPageUrl(urlObj);
  const exact = await pageCache.match(exactUrl, { ignoreVary: true });
  if (exact) return exact;

  // Fallback to pathname-only match when URL has query params (e.g. /aporte?valor=1000)
  if (urlObj.search) {
    const pathOnlyUrl = buildPathnameOnlyUrl(urlObj);
    const pathMatch = await pageCache.match(pathOnlyUrl, { ignoreVary: true });
    if (pathMatch) return pathMatch;
  }
  return null;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then(async (cache) => {
        await Promise.all(
          PRECACHE_URLS.map(async (url) => {
            try {
              const res = await fetch(new Request(url, { cache: "reload" }));
              if (!res || !res.ok) return;
              if (url === "/offline") {
                const htmlText = await res.text();
                const headers = buildCleanHeaders(res.headers, {
                  "Content-Type": "text/html; charset=utf-8",
                });
                await cache.put(
                  new URL("/offline", self.location.origin).href,
                  new Response(htmlText, { status: 200, headers })
                );
                await cacheStaticUrlList(extractNextStaticUrls(htmlText));
              } else {
                const bodyBuf = await res.arrayBuffer();
                const headers = buildCleanHeaders(res.headers, {
                  "Content-Type":
                    res.headers.get("content-type") ||
                    "application/octet-stream",
                });
                await cache.put(
                  new URL(url, self.location.origin).href,
                  new Response(bodyBuf, { status: 200, headers })
                );
              }
            } catch {
              // Ignore precache item failure
            }
          })
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => {
              if (name === STATIC_CACHE) return false;
              if (name.startsWith("rupees-static-")) return true;
              if (
                (name.startsWith(PAGE_CACHE_PREFIX) ||
                  name.startsWith(API_CACHE_PREFIX)) &&
                !name.endsWith("-" + SW_VERSION)
              ) {
                return true;
              }
              return false;
            })
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "SET_SESSION_CONTEXT") {
    const prevUserId = sessionContext.activeUserId;
    const nextUserId =
      typeof data.userId === "string"
        ? data.userId
        : sessionContext.activeUserId;
    const incomingLockEnabled = Boolean(data.appLockEnabled);
    const incomingExpires =
      typeof data.appLockExpiresAtMs === "number"
        ? data.appLockExpiresAtMs
        : null;
    const msgUpdatedAtMs =
      typeof data.sessionUpdatedAtMs === "number"
        ? data.sessionUpdatedAtMs
        : Date.now();

    const userSwitched = Boolean(
      prevUserId && nextUserId && prevUserId !== nextUserId
    );
    if (userSwitched) {
      lockRevokedAtMs = null;
    }

    let nextLockEnabled = incomingLockEnabled;
    let nextExpires = incomingExpires;

    if (incomingLockEnabled && incomingExpires === 0) {
      // Explicit revocation from client telemetry
      const now = Date.now();
      lockRevokedAtMs =
        lockRevokedAtMs !== null ? Math.max(lockRevokedAtMs, now) : now;
      nextLockEnabled = true;
      nextExpires = 0;
    } else if (lockRevokedAtMs !== null) {
      const isFreshUnlock =
        msgUpdatedAtMs >= lockRevokedAtMs &&
        (!incomingLockEnabled ||
          (typeof incomingExpires === "number" &&
            incomingExpires > lockRevokedAtMs &&
            incomingExpires > Date.now()));
      if (isFreshUnlock) {
        lockRevokedAtMs = null;
      } else {
        // Stale SET_SESSION_CONTEXT (e.g. slowMode toggle from a pre-lock tab) must not clear revocation
        nextLockEnabled = true;
        nextExpires = 0;
      }
    }

    sessionContext = {
      activeUserId: nextUserId,
      appLockEnabled: nextLockEnabled,
      appLockExpiresAtMs: nextExpires,
      slowMode: Boolean(data.slowMode),
    };
    sessionHydrated = true;

    if (userSwitched) {
      event.waitUntil(purgeUserCaches(prevUserId));
    }
  } else if (data.type === "CACHE_STATIC_URLS" && Array.isArray(data.urls)) {
    event.waitUntil(cacheStaticUrlList(data.urls));
  } else if (data.type === "PURGE_USER_CACHES") {
    sessionContext = {
      activeUserId: null,
      appLockEnabled: false,
      appLockExpiresAtMs: null,
      slowMode: false,
    };
    lockRevokedAtMs = null;
    sessionHydrated = true;
    event.waitUntil(purgeUserCaches(data.userId || null));
  } else if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("sync", (event) => {
  if (event.tag === "rupees-outbox-sync") {
    event.waitUntil(
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clients) => {
          clients.forEach((client) => {
            client.postMessage({ type: "TRIGGER_OUTBOX_SYNC" });
          });
        })
    );
  }
});

async function handleStaticRequest(request, bg) {
  try {
    const cache = await caches.open(STATIC_CACHE);
    const cached = await cache.match(request.url, { ignoreVary: true });
    if (cached) return cached;

    const response = await fetch(request);
    if (
      response &&
      response.ok &&
      !response.redirected &&
      (response.type === "basic" || response.type === "cors")
    ) {
      try {
        const cacheClone = response.clone();
        bg.track(persistStaticToCache(cache, request.url, cacheClone));
      } catch {
        // Ignore clone/cache errors
      }
    }
    return response;
  } finally {
    bg.finish();
  }
}

async function handleOfflineFallback(isLocked) {
  if (isLocked) {
    return Response.redirect(
      new URL("/offline?locked=1", self.location.origin).href,
      302
    );
  }
  const cache = await caches.open(STATIC_CACHE);
  const offlineUrl = new URL("/offline", self.location.origin).href;
  const cachedOffline = await cache.match(offlineUrl, { ignoreVary: true });
  if (cachedOffline) {
    return withCacheHeaders(cachedOffline, {
      "X-Rupees-Offline-Fallback": "1",
    });
  }
  return new Response(
    "<!DOCTYPE html><html lang='pt-BR'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Rupees — Sem internet</title></head><body style='font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;text-align:center'><div><h1>Sem conexão com a internet</h1><p>Reconecte-se para atualizar seus dados no Rupees.</p></div></body></html>",
    {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "X-Rupees-Offline-Fallback": "1",
      },
    }
  );
}

/**
 * Handles Next.js App Router RSC flight requests (RSC: 1 / ?_rsc=...).
 * Starts fetch(request) synchronously on line 1 without blocking on IDB/CacheStorage.
 * Never caches raw RSC payloads (to avoid Next-Router-State-Tree mismatches).
 * When offline or timed out, returns a non-RSC 503 HTML response so Next.js's
 * fetchServerResponse triggers clean MPA navigation into handleNavigationRequest.
 */
async function handleRscRequest(request, urlObj, bg) {
  const fetchPromise = fetch(request);
  try {
    const networkPromise = fetchPromise.then(async (response) => {
      const finalUrl = response.url ? new URL(response.url) : urlObj;
      if (response.status === 401 || finalUrl.pathname === "/login") {
        await purgeUserCaches(null);
        return response;
      }
      if (response.status === 423 || finalUrl.pathname === "/unlock") {
        await revokeSessionAppLock();
        return response;
      }
      return response;
    });

    const startedAt = Date.now();
    const softTimeoutMs = sessionContext.slowMode ? 3500 : 8000;
    const firstStage = await raceWithTimeout(networkPromise, softTimeoutMs);
    if (firstStage.ok) {
      return firstStage.value;
    }

    if (firstStage.timedOut) {
      const freshCtx = await resolveSessionContext({ forceIdb: true });
      let hasCachedPage = false;
      if (!isLockedFailClosed(freshCtx) && freshCtx.activeUserId) {
        const pageCache = await caches.open(
          getPageCacheName(freshCtx.activeUserId)
        );
        hasCachedPage = Boolean(await matchCachedPage(pageCache, urlObj));
      }

      if (!hasCachedPage) {
        const remainingMs = Math.max(
          0,
          HARD_TIMEOUT_MS - (Date.now() - startedAt)
        );
        const secondStage = await raceWithTimeout(networkPromise, remainingMs);
        if (secondStage.ok) {
          return secondStage.value;
        }
      }

      bg.track(networkPromise);
    }

    return new Response("", {
      status: 503,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "X-Rupees-Mpa-Fallback": "1",
      },
    });
  } finally {
    bg.finish();
  }
}

async function handlePrewarmRequest(request, urlObj) {
  const ctx = await resolveSessionContext();
  const userId = ctx.activeUserId;
  if (!userId) {
    return new Response("missing-session", {
      status: 503,
      headers: { "X-Rupees-Offline-Fallback": "1" },
    });
  }

  try {
    const response = await fetch(request);
    const finalUrl = response.url ? new URL(response.url) : urlObj;
    if (finalUrl.pathname === "/login" || response.status === 401) {
      await purgeUserCaches(null);
      return new Response("unauthorized", { status: 401 });
    }
    if (finalUrl.pathname === "/unlock" || response.status === 423) {
      await revokeSessionAppLock();
      return new Response("locked", { status: 423 });
    }
    if (
      !response.ok ||
      response.redirected ||
      isNeverCachePath(finalUrl.pathname) ||
      !(response.headers.get("content-type") || "").includes("text/html")
    ) {
      return new Response("skip", {
        status: response.status || 503,
        headers: { "X-Rupees-Offline-Fallback": "1" },
      });
    }

    const pageCache = await caches.open(getPageCacheName(userId));
    const canonicalUrl = buildCanonicalPageUrl(urlObj);
    const subresources = await storeHtmlAndExtractStatic(
      pageCache,
      canonicalUrl,
      response
    );
    if (subresources === null) {
      return new Response("skip-error-fallback", {
        status: 503,
        headers: { "X-Rupees-Offline-Fallback": "1" },
      });
    }
    if (subresources.length > 0) {
      await cacheStaticUrlList(subresources);
    }

    return new Response("prewarmed", {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Rupees-Prewarmed": "1",
      },
    });
  } catch {
    return new Response("offline", {
      status: 503,
      headers: { "X-Rupees-Offline-Fallback": "1" },
    });
  }
}

async function handleNavigationRequest(request, urlObj, bg) {
  const fetchPromise = fetch(request);
  try {
    const canonicalUrl = buildCanonicalPageUrl(urlObj);
    let responseHandledByFallback = false;

    const networkPromise = fetchPromise.then(async (response) => {
      const finalUrl = response.url ? new URL(response.url) : urlObj;
      if (finalUrl.pathname === "/login" || response.status === 401) {
        await purgeUserCaches(null);
        return response;
      }
      if (finalUrl.pathname === "/unlock" || response.status === 423) {
        await revokeSessionAppLock();
        return response;
      }
      if (
        response.ok &&
        !response.redirected &&
        !isNeverCachePath(finalUrl.pathname) &&
        (response.headers.get("content-type") || "").includes("text/html")
      ) {
        try {
          if (responseHandledByFallback) {
            await persistNavigationHtmlToCache(response, canonicalUrl);
          } else {
            const cacheClone = response.clone();
            bg.track(persistNavigationHtmlToCache(cacheClone, canonicalUrl));
          }
        } catch {
          // Never fail live navigation if cloning/caching hits a storage error
        }
      }
      return response;
    });

    const startedAt = Date.now();
    const softTimeoutMs = sessionContext.slowMode ? 3500 : 8000;
    const firstStage = await raceWithTimeout(networkPromise, softTimeoutMs);
    if (firstStage.ok) {
      return firstStage.value;
    }

    if (firstStage.timedOut) {
      const freshCtx = await resolveSessionContext({ forceIdb: true });
      if (!isLockedFailClosed(freshCtx) && freshCtx.activeUserId) {
        const pageCache = await caches.open(
          getPageCacheName(freshCtx.activeUserId)
        );
        const cachedResponse = await matchCachedPage(pageCache, urlObj);
        if (cachedResponse) {
          responseHandledByFallback = true;
          bg.track(networkPromise);
          return withCacheHeaders(cachedResponse, {
            "X-Rupees-Cache-Fallback": "1",
          });
        }
      }

      const remainingMs = Math.max(
        0,
        HARD_TIMEOUT_MS - (Date.now() - startedAt)
      );
      const secondStage = await raceWithTimeout(networkPromise, remainingMs);
      if (secondStage.ok) {
        return secondStage.value;
      }
      if (secondStage.timedOut) {
        responseHandledByFallback = true;
        bg.track(networkPromise);
      }
    }

    const finalCtx = await resolveSessionContext({ forceIdb: true });
    if (isLockedFailClosed(finalCtx)) {
      return handleOfflineFallback(true);
    }

    if (finalCtx.activeUserId) {
      const pageCache = await caches.open(
        getPageCacheName(finalCtx.activeUserId)
      );
      const cachedResponse = await matchCachedPage(pageCache, urlObj);
      if (cachedResponse) {
        return withCacheHeaders(cachedResponse, {
          "X-Rupees-Cache-Fallback": "1",
        });
      }
    }

    return handleOfflineFallback(false);
  } finally {
    bg.finish();
  }
}

async function handleApiGetRequest(request, urlObj, bg) {
  const fetchPromise = fetch(request);
  try {
    const cacheKey = new URL(
      urlObj.pathname + urlObj.search,
      self.location.origin
    ).href;
    let responseHandledByFallback = false;

    const networkPromise = fetchPromise.then(async (response) => {
      const finalUrl = response.url ? new URL(response.url) : urlObj;
      if (response.status === 401 || finalUrl.pathname === "/login") {
        await purgeUserCaches(null);
        return response;
      }
      if (response.status === 423 || finalUrl.pathname === "/unlock") {
        await revokeSessionAppLock();
        return response;
      }
      if (
        response.ok &&
        !response.redirected &&
        !isNeverCachePath(finalUrl.pathname)
      ) {
        try {
          if (responseHandledByFallback) {
            await persistApiResponseToCache(response, cacheKey);
          } else {
            const cacheClone = response.clone();
            bg.track(persistApiResponseToCache(cacheClone, cacheKey));
          }
        } catch {
          // Ignore clone/cache errors
        }
      }
      return response;
    });

    const startedAt = Date.now();
    const softTimeoutMs = sessionContext.slowMode ? 3500 : 8000;
    const firstStage = await raceWithTimeout(networkPromise, softTimeoutMs);
    if (firstStage.ok) {
      return firstStage.value;
    }

    if (firstStage.timedOut) {
      const freshCtx = await resolveSessionContext({ forceIdb: true });
      if (!isLockedFailClosed(freshCtx) && freshCtx.activeUserId) {
        const apiCache = await caches.open(
          getApiCacheName(freshCtx.activeUserId)
        );
        const cachedResponse = await apiCache.match(cacheKey, {
          ignoreVary: true,
        });
        if (cachedResponse) {
          responseHandledByFallback = true;
          bg.track(networkPromise);
          return withCacheHeaders(cachedResponse, {
            "X-Rupees-Cache-Fallback": "1",
          });
        }
      }

      const remainingMs = Math.max(
        0,
        HARD_TIMEOUT_MS - (Date.now() - startedAt)
      );
      const secondStage = await raceWithTimeout(networkPromise, remainingMs);
      if (secondStage.ok) {
        return secondStage.value;
      }
      if (secondStage.timedOut) {
        responseHandledByFallback = true;
        bg.track(networkPromise);
      }
    }

    const finalCtx = await resolveSessionContext({ forceIdb: true });
    if (isLockedFailClosed(finalCtx)) {
      return new Response(
        JSON.stringify({
          error: "Aplicativo bloqueado. Reconecte-se para desbloquear.",
          code: "APP_LOCKED",
        }),
        {
          status: 423,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    if (finalCtx.activeUserId) {
      const apiCache = await caches.open(
        getApiCacheName(finalCtx.activeUserId)
      );
      const cachedResponse = await apiCache.match(cacheKey, {
        ignoreVary: true,
      });
      if (cachedResponse) {
        return withCacheHeaders(cachedResponse, {
          "X-Rupees-Cache-Fallback": "1",
        });
      }
    }

    return new Response(
      JSON.stringify({
        error:
          "Você está sem internet e estes dados ainda não foram salvos no dispositivo.",
        code: "OFFLINE",
      }),
      {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }
    );
  } finally {
    bg.finish();
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const urlObj = new URL(request.url);
  if (urlObj.origin !== self.location.origin) return;

  const pathname = urlObj.pathname;

  if (pathname === "/offline") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(STATIC_CACHE);
        const offlineUrl = new URL("/offline", self.location.origin).href;
        return (
          (await cache.match(offlineUrl, { ignoreVary: true })) ||
          handleOfflineFallback(false)
        );
      })
    );
    return;
  }

  if (isNeverCachePath(pathname)) return;

  if (isStaticAssetPath(pathname)) {
    const bg = attachBackgroundTracker(event);
    event.respondWith(handleStaticRequest(request, bg));
    return;
  }

  // Intercept Next.js RSC flight requests so offline/timeout gracefully triggers MPA fallback
  if (request.headers.get("RSC") === "1" || urlObj.searchParams.has("_rsc")) {
    const bg = attachBackgroundTracker(event);
    event.respondWith(handleRscRequest(request, urlObj, bg));
    return;
  }

  const isPrewarmHtml = request.headers.get("X-Rupees-Prewarm") === "1";
  if (isPrewarmHtml) {
    event.respondWith(handlePrewarmRequest(request, urlObj));
    return;
  }

  if (request.mode === "navigate") {
    const bg = attachBackgroundTracker(event);
    event.respondWith(handleNavigationRequest(request, urlObj, bg));
    return;
  }

  if (isCacheableApiPath(pathname)) {
    const bg = attachBackgroundTracker(event);
    event.respondWith(handleApiGetRequest(request, urlObj, bg));
  }
});
`;

export function GET() {
  return new Response(SW_SCRIPT, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Service-Worker-Allowed": "/",
    },
  });
}
