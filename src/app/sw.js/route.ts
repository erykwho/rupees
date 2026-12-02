export const dynamic = "force-static";

const SW_VERSION = (
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.VERCEL_DEPLOYMENT_ID ||
  "dev-v2"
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

let sessionContext = {
  activeUserId: null,
  appLockEnabled: false,
  appLockExpiresAtMs: null,
  slowMode: false,
};

function readSessionMetaFromIdb() {
  return new Promise((resolve) => {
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
        try {
          if (!db.objectStoreNames.contains(OFFLINE_META_STORE)) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction(OFFLINE_META_STORE, "readonly");
          const store = tx.objectStore(OFFLINE_META_STORE);
          const getReq = store.get("session");
          getReq.onsuccess = () => {
            const val = getReq.result && getReq.result.value ? getReq.result.value : null;
            db.close();
            resolve(val);
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          db.close();
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function resolveSessionContext() {
  const fromIdb = await readSessionMetaFromIdb();
  if (fromIdb && fromIdb.activeUserId) {
    sessionContext = {
      ...sessionContext,
      activeUserId: fromIdb.activeUserId,
      appLockEnabled: Boolean(fromIdb.appLockEnabled),
      appLockExpiresAtMs:
        typeof fromIdb.appLockExpiresAtMs === "number"
          ? fromIdb.appLockExpiresAtMs
          : null,
    };
  }
  return sessionContext;
}

function isLockedFailClosed(ctx) {
  if (!ctx || !ctx.appLockEnabled) return false;
  if (typeof ctx.appLockExpiresAtMs !== "number") return true;
  return Date.now() >= ctx.appLockExpiresAtMs;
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

        await cache.put(resolved.href, res.clone());
        if (resolved.pathname.endsWith(".css")) {
          const cssText = await res.text().catch(() => "");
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
              await cache.put(resolved.href, res);
            }
          } catch {
            // Ignore font prefetch failure
          }
        })
      );
    }
  }
}

async function cacheHtmlDocument(cache, canonicalUrl, response) {
  try {
    const htmlText = await response.clone().text();
    const headers = buildCleanHeaders(response.headers, {
      "Content-Type": "text/html; charset=utf-8",
      "X-Rupees-Cached-At": new Date().toISOString(),
    });
    await cache.put(
      canonicalUrl,
      new Response(htmlText, { status: 200, headers })
    );
    const subresources = extractNextStaticUrls(htmlText);
    if (subresources.length > 0) {
      await cacheStaticUrlList(subresources);
    }
  } catch {
    // Ignore cache write failure
  }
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
                const htmlText = await res.clone().text();
                const headers = buildCleanHeaders(res.headers, {
                  "Content-Type": "text/html; charset=utf-8",
                });
                await cache.put(
                  new URL("/offline", self.location.origin).href,
                  new Response(htmlText, { status: 200, headers })
                );
                await cacheStaticUrlList(extractNextStaticUrls(htmlText));
              } else {
                await cache.put(new URL(url, self.location.origin).href, res);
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
    sessionContext = {
      activeUserId:
        typeof data.userId === "string"
          ? data.userId
          : sessionContext.activeUserId,
      appLockEnabled: Boolean(data.appLockEnabled),
      appLockExpiresAtMs:
        typeof data.appLockExpiresAtMs === "number"
          ? data.appLockExpiresAtMs
          : null,
      slowMode: Boolean(data.slowMode),
    };
    if (
      prevUserId &&
      sessionContext.activeUserId &&
      prevUserId !== sessionContext.activeUserId
    ) {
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

async function handleStaticRequest(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request.url, { ignoreVary: true });
  if (cached) return cached;

  const response = await fetch(request);
  if (
    response &&
    response.ok &&
    (response.type === "basic" || response.type === "cors")
  ) {
    cache.put(request.url, response.clone()).catch(() => {});
  }
  return response;
}

async function handleOfflineFallback(isLocked) {
  if (isLocked) {
    return Response.redirect("/offline?locked=1", 302);
  }
  const cache = await caches.open(STATIC_CACHE);
  const offlineUrl = new URL("/offline", self.location.origin).href;
  const cachedOffline = await cache.match(offlineUrl, { ignoreVary: true });
  if (cachedOffline) {
    return cachedOffline;
  }
  return new Response(
    "<!DOCTYPE html><html lang='pt-BR'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Rupees — Sem internet</title></head><body style='font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;text-align:center'><div><h1>Sem conexão com a internet</h1><p>Reconecte-se para atualizar seus dados no Rupees.</p></div></body></html>",
    {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    }
  );
}

/**
 * Handles Next.js App Router RSC flight requests (RSC: 1 / ?_rsc=...).
 * Never caches raw RSC payloads (to avoid Next-Router-State-Tree mismatches).
 * Instead, when offline or timed out, returns a non-RSC 503 HTML response so
 * Next.js's own fetchServerResponse triggers clean MPA navigation into
 * handleNavigationRequest — serving the SW-cached HTML without crashing into error.tsx.
 */
async function handleRscRequest(event, urlObj) {
  const request = event.request;
  const ctx = await resolveSessionContext();
  const canonicalUrl = buildCanonicalPageUrl(urlObj);
  const pageCache = ctx.activeUserId
    ? await caches.open(getPageCacheName(ctx.activeUserId))
    : null;
  const hasCachedPage = pageCache
    ? Boolean(await pageCache.match(canonicalUrl, { ignoreVary: true }))
    : false;
  const timeoutMs = hasCachedPage ? (ctx.slowMode ? 3500 : 8000) : 15000;

  try {
    return await Promise.race([
      fetch(request),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("SW_RSC_TIMEOUT")), timeoutMs)
      ),
    ]);
  } catch {
    return new Response("", {
      status: 503,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "X-Rupees-Mpa-Fallback": "1",
      },
    });
  }
}

async function handleNavigationRequest(event, urlObj) {
  const request = event.request;
  const ctx = await resolveSessionContext();
  const userId = ctx.activeUserId;
  const canonicalUrl = buildCanonicalPageUrl(urlObj);
  const pageCache = userId ? await caches.open(getPageCacheName(userId)) : null;
  const cachedResponse = pageCache
    ? await pageCache.match(canonicalUrl, { ignoreVary: true })
    : null;

  const timeoutMs = cachedResponse ? (ctx.slowMode ? 3500 : 8000) : 15000;

  const networkPromise = fetch(request).then(async (response) => {
    const finalUrl = response.url ? new URL(response.url) : urlObj;
    if (finalUrl.pathname === "/login") {
      await purgeUserCaches(null);
      return response;
    }
    if (finalUrl.pathname === "/unlock") {
      sessionContext.appLockExpiresAtMs = 0;
      return response;
    }
    if (
      response.ok &&
      !response.redirected &&
      userId &&
      pageCache &&
      (response.headers.get("content-type") || "").includes("text/html")
    ) {
      event.waitUntil(cacheHtmlDocument(pageCache, canonicalUrl, response.clone()));
    }
    return response;
  });

  try {
    if (cachedResponse) {
      return await Promise.race([
        networkPromise,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("SW_TIMEOUT")), timeoutMs)
        ),
      ]);
    }
    return await networkPromise;
  } catch {
    event.waitUntil(networkPromise.catch(() => {}));

    const freshCtx = await resolveSessionContext();
    if (isLockedFailClosed(freshCtx)) {
      return handleOfflineFallback(true);
    }

    if (cachedResponse) {
      return withCacheHeaders(cachedResponse, {
        "X-Rupees-Cache-Fallback": "1",
      });
    }

    return handleOfflineFallback(false);
  }
}

async function handleApiGetRequest(event, urlObj) {
  const request = event.request;
  const ctx = await resolveSessionContext();
  const userId = ctx.activeUserId;
  const apiCache = userId ? await caches.open(getApiCacheName(userId)) : null;
  const cacheKey = new URL(urlObj.pathname + urlObj.search, self.location.origin).href;
  const cachedResponse = apiCache
    ? await apiCache.match(cacheKey, { ignoreVary: true })
    : null;
  const timeoutMs = cachedResponse ? (ctx.slowMode ? 3500 : 8000) : 15000;

  const networkPromise = fetch(request).then(async (response) => {
    if (response.status === 401) {
      await purgeUserCaches(null);
      return response;
    }
    if (response.status === 423) {
      sessionContext.appLockExpiresAtMs = 0;
      return response;
    }
    if (response.ok && userId && apiCache) {
      const bodyText = await response.clone().text().catch(() => null);
      if (bodyText !== null) {
        const headers = buildCleanHeaders(response.headers, {
          "Content-Type":
            response.headers.get("content-type") || "application/json",
          "X-Rupees-Cached-At": new Date().toISOString(),
        });
        await apiCache.put(
          cacheKey,
          new Response(bodyText, { status: response.status, headers })
        );
      }
    }
    return response;
  });

  try {
    if (cachedResponse) {
      return await Promise.race([
        networkPromise,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("SW_TIMEOUT")), timeoutMs)
        ),
      ]);
    }
    return await networkPromise;
  } catch {
    event.waitUntil(networkPromise.catch(() => {}));

    const freshCtx = await resolveSessionContext();
    if (isLockedFailClosed(freshCtx)) {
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

    if (cachedResponse) {
      return withCacheHeaders(cachedResponse, {
        "X-Rupees-Cache-Fallback": "1",
      });
    }

    return new Response(
      JSON.stringify({
        error: "Você está sem internet e estes dados ainda não foram salvos no dispositivo.",
        code: "OFFLINE",
      }),
      {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }
    );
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
    event.respondWith(handleStaticRequest(request));
    return;
  }

  // Intercept Next.js RSC flight requests so offline/timeout gracefully triggers MPA fallback
  if (request.headers.get("RSC") === "1" || urlObj.searchParams.has("_rsc")) {
    event.respondWith(handleRscRequest(event, urlObj));
    return;
  }

  const isPrewarmHtml = request.headers.get("X-Rupees-Prewarm") === "1";
  if (request.mode === "navigate" || isPrewarmHtml) {
    event.respondWith(handleNavigationRequest(event, urlObj));
    return;
  }

  if (isCacheableApiPath(pathname)) {
    event.respondWith(handleApiGetRequest(event, urlObj));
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
