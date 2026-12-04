import { expect, test, type Page } from "@playwright/test";

function trackRuntimeErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

test.describe("Rupees Offline & Service Worker E2E Suite", () => {
  test("/sw.js is publicly served as no-cache JavaScript with root scope header", async ({
    request,
  }) => {
    const res = await request.get("/sw.js");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/javascript");
    expect(res.headers()["cache-control"]).toContain("no-cache");
    expect(res.headers()["service-worker-allowed"]).toBe("/");

    const body = await res.text();
    expect(body).toContain("Rupees PWA Service Worker");
    expect(body).toContain("rupees-offline-v1");
    expect(body).toContain("ignoreVary: true");
    expect(body).toContain("attachBackgroundTracker");
    expect(body).toContain("writeSessionLockRevokedToIdb");
    expect(body).toContain("isErrorFallbackHtml");
  });

  test("/offline and /offline?locked=1 render cleanly with saved theme and no runtime errors", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    await page.goto("/login");
    await page.getByRole("button", { name: "Selecionar tema" }).click();
    await page.getByRole("menuitemradio", { name: "Dracula" }).click();

    await page.goto("/offline");
    await expect(
      page.getByRole("heading", {
        name: "Esta tela ainda não está salva offline",
      })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Tentar reconectar" })
    ).toBeVisible();

    const themeAttr = await page.locator("html").getAttribute("data-theme");
    expect(themeAttr).toBe("dracula");

    await page.goto("/offline?locked=1");
    await expect(
      page.getByRole("heading", { name: "Aplicativo bloqueado offline" })
    ).toBeVisible();
    await expect(
      page.getByText("Telas disponíveis offline")
    ).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test("Service Worker precaches /_next/static assets, serves genuinely cached HTML pages offline, and falls back to /offline for uncached routes", async ({
    page,
    context,
  }) => {
    await page.goto("/offline");

    const swRegistered = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const reg = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
      });
      await navigator.serviceWorker.ready;
      return Boolean(reg.active || reg.installing || reg.waiting);
    });
    expect(swRegistered).toBe(true);

    // Reload once so the activated SW controls the page
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

    // Verify /offline precache ALSO extracted and cached /_next/static/** JS/CSS chunks
    const cachedStaticCount = await page.evaluate(async () => {
      const names = await caches.keys();
      const staticName = names.find((n) => n.startsWith("rupees-static-"));
      if (!staticName) return 0;
      const cache = await caches.open(staticName);
      const keys = await cache.keys();
      return keys.filter((req) =>
        new URL(req.url).pathname.startsWith("/_next/static/")
      ).length;
    });
    expect(cachedStaticCount).toBeGreaterThan(0);

    // Seed a valid unlocked session meta + cached HTML page in Cache Storage (simulating
    // a prewarmed user page) and verify offline navigation serves the actual cached page
    // (including pathname fallback with query string) instead of /offline.
    await page.evaluate(async () => {
      const userId = "e2e-offline-user";
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("rupees-offline-v1", 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("meta")) {
            db.createObjectStore("meta", { keyPath: "key" });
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
          const tx = db.transaction("meta", "readwrite");
          tx.objectStore("meta").put({
            key: "session",
            value: {
              activeUserId: userId,
              appLockEnabled: false,
              appLockExpiresAtMs: null,
              updatedAt: new Date().toISOString(),
            },
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });

      const cacheNames = await caches.keys();
      const staticName = cacheNames.find((n) => n.startsWith("rupees-static-"));
      const swVersion = staticName
        ? staticName.replace("rupees-static-", "")
        : "dev-v3";
      const pageCache = await caches.open(
        `rupees-pages-${userId}-${swVersion}`
      );
      const targetUrl = new URL("/caixinhas", window.location.origin).href;
      await pageCache.put(
        targetUrl,
        new Response(
          "<!DOCTYPE html><html lang='pt-BR'><body><h1>Caixinhas Offline OK</h1></body></html>",
          {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }
        )
      );
    });

    await context.setOffline(true);
    try {
      // 1) Offline RSC request receives non-RSC 503 HTML header (MPA fallback)
      const rscProbe = await page.evaluate(async () => {
        const res = await fetch("/caixinhas?_rsc=test123", {
          headers: { RSC: "1" },
        });
        return {
          status: res.status,
          contentType: res.headers.get("content-type"),
          fallbackHeader: res.headers.get("x-rupees-mpa-fallback"),
        };
      });
      expect(rscProbe.status).toBe(503);
      expect(rscProbe.contentType).toContain("text/html");
      expect(rscProbe.fallbackHeader).toBe("1");

      // 2) Navigating offline to cached /caixinhas (even with query params) serves the cached HTML!
      await page.goto("/caixinhas?tab=metas");
      await expect(
        page.getByRole("heading", { name: "Caixinhas Offline OK" })
      ).toBeVisible();

      // 3) Navigating offline to an uncached route serves /offline cleanly (NOT error.tsx)
      await page.goto("/carteira");
      await expect(
        page.getByRole("heading", {
          name: "Esta tela ainda não está salva offline",
        })
      ).toBeVisible();
      // And /offline lists ONLY the genuinely cached /caixinhas route!
      await expect(page.getByRole("link", { name: "Caixinhas" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Carteira" })).toHaveCount(0);

      // 4) Persisted fail-closed App Lock revocation (appLockExpiresAtMs: 0) blocks cached HTML offline
      await page.evaluate(async () => {
        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.open("rupees-offline-v1", 1);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction("meta", "readwrite");
            tx.objectStore("meta").put({
              key: "session",
              value: {
                activeUserId: "e2e-offline-user",
                appLockEnabled: true,
                appLockExpiresAtMs: 0,
                updatedAt: new Date().toISOString(),
              },
            });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        });
      });

      await page.goto("/caixinhas");
      await expect(page).toHaveURL(/\/offline\?locked=1/);
      await expect(
        page.getByRole("heading", { name: "Aplicativo bloqueado offline" })
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Caixinhas Offline OK" })
      ).toHaveCount(0);
    } finally {
      await context.setOffline(false);
    }
  });
});
