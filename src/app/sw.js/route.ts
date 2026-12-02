export const dynamic = "force-static";

const SW_VERSION = (
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.VERCEL_DEPLOYMENT_ID ||
  "dev-v1"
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
  return clean.href;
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

function fetchWithTimeout(request, timeoutMs) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error("SW_TIMEOUT"));
    }, timeoutMs);

    fetch(request, { signal: controller.signal })
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.all(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: "reload" })).catch(() => {})
          )
        )
      )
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
        typeof data.userId === "string" ? data.userId : sessionContext.activeUserId,
      appLockEnabled: Boolean(data.appLockEnabled),
      appLockExpiresAtMs:
        typeof data.appLockExpiresAtMs === "number"
          ? data.appLockExpiresAtMs
          : null,
      slowMode: Boolean(data.slowMode),
    };
    if (prevUserId && sessionContext.activeUserId && prevUserId !== sessionContext.activeUserId) {
      event.waitUntil(purgeUserCaches(prevUserId));
    }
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
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response && response.ok && response.type === "basic") {
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

async function handleOfflineFallback(isLocked) {
  if (isLocked) {
    return Response.redirect("/offline?locked=1", 302);
  }
  const cache = await caches.open(STATIC_CACHE);
  const cachedOffline = await cache.match("/offline");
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

async function handleNavigationRequest(event, urlObj) {
  const request = event.request;
  const ctx = await resolveSessionContext();
  const userId = ctx.activeUserId;
  const canonicalUrl = buildCanonicalPageUrl(urlObj);
  const pageCache = userId ? await caches.open(getPageCacheName(userId)) : null;
  const cachedResponse = pageCache ? await pageCache.match(canonicalUrl) : null;

  const timeoutMs = cachedResponse ? (ctx.slowMode ? 3500 : 8000) : 15000;

  const networkPromise = fetch(request)
    .then(async (response) => {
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
        const stamped = withCacheHeaders(response.clone(), {
          "X-Rupees-Cached-At": new Date().toISOString(),
        });
        await pageCache.put(canonicalUrl, stamped);
      }
      return response;
    });

  try {
    if (cachedResponse) {
      const winner = await Promise.race([
        networkPromise,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("SW_TIMEOUT")), timeoutMs)
        ),
      ]);
      return winner;
    }
    return await networkPromise;
  } catch {
    // Keep network update alive in background if it only timed out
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
  const cacheKey = urlObj.pathname + urlObj.search;
  const cachedResponse = apiCache ? await apiCache.match(cacheKey) : null;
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
      const stamped = withCacheHeaders(response.clone(), {
        "X-Rupees-Cached-At": new Date().toISOString(),
      });
      await apiCache.put(cacheKey, stamped);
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
        return (await cache.match("/offline")) || handleOfflineFallback(false);
      })
    );
    return;
  }

  if (isNeverCachePath(pathname)) return;

  if (isStaticAssetPath(pathname)) {
    event.respondWith(handleStaticRequest(request));
    return;
  }

  // Never cache Next.js RSC flight requests to avoid Next-Router-State-Tree mismatches
  if (request.headers.get("RSC") === "1" || urlObj.searchParams.has("_rsc")) {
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
