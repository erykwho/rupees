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

  test("Service Worker installs and serves /offline fallback when navigating offline", async ({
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

    // Switch browser context offline and navigate to an uncached route
    await context.setOffline(true);
    try {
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
