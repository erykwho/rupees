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

  test("Service Worker precaches /_next/static assets, triggers MPA fallback on offline RSC requests, and serves /offline cleanly", async ({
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
      return keys.filter((req) => new URL(req.url).pathname.startsWith("/_next/static/")).length;
    });
    expect(cachedStaticCount).toBeGreaterThan(0);

    // Switch browser context offline and verify:
    // 1) Offline RSC request receives non-RSC 503 HTML header (so Next.js performs MPA fallback instead of crashing into error.tsx)
    // 2) Navigating offline to an uncached route serves /offline cleanly (NOT error.tsx)
    await context.setOffline(true);
    try {
      const rscProbe = await page.evaluate(async () => {
        const res = await fetch("/carteira?_rsc=test123", {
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

      await page.goto("/carteira");
      await expect(
        page.getByRole("heading", {
          name: "Esta tela ainda não está salva offline",
        })
      ).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });
});
