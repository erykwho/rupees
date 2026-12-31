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

test.describe("Rupees E2E Smoke Suite (Mobile PWA)", () => {
  test("/api/health responds 200 ok with no-store cache headers", async ({
    request,
  }) => {
    const res = await request.get("/api/health");
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");

    const body = (await res.json()) as { status: string; timestamp: string };
    expect(body.status).toBe("ok");
    expect(typeof body.timestamp).toBe("string");
  });

  test("unauthenticated visits to protected pages redirect to /login without runtime errors", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    for (const route of [
      "/",
      "/pendentes",
      "/mes",
      "/caixinhas",
      "/carteira",
      "/lancamentos",
      "/aporte",
      "/objetivos",
      "/evolucao",
      "/proventos",
      "/previdencia",
      "/eventos",
      "/configuracoes",
      "/seguranca",
      "/sobre",
    ]) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login$/);
    }

    await expect(page.getByRole("heading", { name: "Rupees" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Entrar com Google" })
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("/login renders AccessDenied feedback and 5-theme popover persists across reload", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    await page.goto("/login?error=AccessDenied");
    await expect(
      page.getByText(
        "Acesso negado. Sua conta Google não está na lista de e-mails autorizados."
      )
    ).toBeVisible();

    const trigger = page.getByRole("button", { name: "Selecionar tema" });

    // Select Dracula theme via popover and verify persistence across reload
    await trigger.click();
    await page.getByRole("menuitemradio", { name: "Dracula" }).click();

    await expect
      .poll(() =>
        page.locator("html").evaluate((el) => ({
          theme: el.dataset.theme ?? null,
          isDark: el.classList.contains("dark"),
        }))
      )
      .toEqual({ theme: "dracula", isDark: true });

    await page.reload();

    const draculaCheck = await page.evaluate(() => {
      const shield = document.querySelector("svg.lucide-shield-check");
      return {
        theme: document.documentElement.dataset.theme ?? null,
        isDark: document.documentElement.classList.contains("dark"),
        bg: getComputedStyle(document.body).backgroundColor,
        brandAccent: getComputedStyle(document.documentElement)
          .getPropertyValue("--color-brand-400")
          .trim()
          .toLowerCase(),
        shieldColor: shield ? getComputedStyle(shield).color : null,
        fontFamily: getComputedStyle(document.body).fontFamily,
        themeColor:
          document
            .querySelector('meta[name="theme-color"]')
            ?.getAttribute("content") ?? null,
      };
    });
    expect(draculaCheck.theme).toBe("dracula");
    expect(draculaCheck.isDark).toBe(true);
    expect(draculaCheck.bg).toBe("rgb(40, 42, 54)");
    expect(draculaCheck.brandAccent).toBe("#bd93f9");
    expect(draculaCheck.shieldColor).toBe("rgb(189, 147, 249)");
    expect(draculaCheck.themeColor).toBe("#282a36");
    expect(draculaCheck.fontFamily.toLowerCase()).toContain("geist");

    // Switch to Papel & Areia (warm light theme) and verify light mode contract
    await trigger.click();
    await page.getByRole("menuitemradio", { name: "Papel & Areia" }).click();

    await expect
      .poll(() =>
        page.evaluate(() => ({
          theme: document.documentElement.dataset.theme ?? null,
          isDark: document.documentElement.classList.contains("dark"),
          bg: getComputedStyle(document.body).backgroundColor,
          themeColor:
            document
              .querySelector('meta[name="theme-color"]')
              ?.getAttribute("content") ?? null,
        }))
      )
      .toEqual({
        theme: "paper",
        isDark: false,
        bg: "rgb(242, 236, 225)",
        themeColor: "#f2ece1",
      });

    // Switch to Nord (Arctic dark theme) and verify computed styles & theme-color
    await trigger.click();
    await page.getByRole("menuitemradio", { name: "Nord" }).click();

    await expect
      .poll(() =>
        page.evaluate(() => ({
          theme: document.documentElement.dataset.theme ?? null,
          isDark: document.documentElement.classList.contains("dark"),
          bg: getComputedStyle(document.body).backgroundColor,
          themeColor:
            document
              .querySelector('meta[name="theme-color"]')
              ?.getAttribute("content") ?? null,
        }))
      )
      .toEqual({
        theme: "nord",
        isDark: true,
        bg: "rgb(46, 52, 64)",
        themeColor: "#2e3440",
      });

    // Switch to Café & Pedra (legacy "dark" ID) and verify backward-compatible palette
    await trigger.click();
    await page.getByRole("menuitemradio", { name: "Café & Pedra" }).click();

    await expect
      .poll(() =>
        page.evaluate(() => ({
          theme: document.documentElement.dataset.theme ?? null,
          isDark: document.documentElement.classList.contains("dark"),
          bg: getComputedStyle(document.body).backgroundColor,
          themeColor:
            document
              .querySelector('meta[name="theme-color"]')
              ?.getAttribute("content") ?? null,
        }))
      )
      .toEqual({
        theme: "dark",
        isDark: true,
        bg: "rgb(24, 23, 21)",
        themeColor: "#181715",
      });

    expect(errors).toEqual([]);
  });

  test("protected /api/* routes fail closed with 401 when unauthenticated", async ({
    request,
  }) => {
    for (const endpoint of [
      "/api/portfolio",
      "/api/assets",
      "/api/transactions",
      "/api/pending-launches",
      "/api/goals",
      "/api/sector-goals",
      "/api/evolution",
      "/api/fixed-income",
      "/api/dividends",
      "/api/pension",
      "/api/pension/plans",
      "/api/pension/movements",
      "/api/events",
      "/api/events/undo-stack",
      "/api/savings",
      "/api/monthly-budget",
      "/api/preferences/dashboard",
      "/api/preferences/dividend-goal",
      "/api/security/status",
    ]) {
      const res = await request.get(endpoint);
      expect(res.status(), `expected 401 for ${endpoint}`).toBe(401);
    }

    for (const endpoint of [
      "/api/savings/goals/reorder",
      "/api/savings/vehicles/reorder",
      "/api/monthly-budget/test-budget/reorder",
    ]) {
      const res = await request.put(endpoint, {
        data: { orderedIds: ["x"] },
      });
      expect(res.status(), `expected 401 for PUT ${endpoint}`).toBe(401);
    }

    const pendingPostRes = await request.post("/api/pending-launches", {
      data: { pillar: "LONG_TERM" },
    });
    expect(
      pendingPostRes.status(),
      "expected 401 for POST /api/pending-launches"
    ).toBe(401);

    const pendingBatchRes = await request.post("/api/pending-launches/batch", {
      data: { items: [] },
    });
    expect(
      pendingBatchRes.status(),
      "expected 401 for POST /api/pending-launches/batch"
    ).toBe(401);

    const pendingConfirmRes = await request.post(
      "/api/pending-launches/test-id/confirm",
      {
        data: { pillar: "LONG_TERM", date: "2026-12-31" },
      }
    );
    expect(
      pendingConfirmRes.status(),
      "expected 401 for POST /api/pending-launches/[id]/confirm"
    ).toBe(401);

    const goalRes = await request.put("/api/preferences/dividend-goal", {
      data: { dividendMonthlyGoalBRL: 5000 },
    });
    expect(
      goalRes.status(),
      "expected 401 for PUT /api/preferences/dividend-goal"
    ).toBe(401);

    const pensionIncomeRes = await request.put(
      "/api/preferences/pension-income",
      {
        data: { annualTaxableIncomeBRL: 180000 },
      }
    );
    expect(
      pensionIncomeRes.status(),
      "expected 401 for PUT /api/preferences/pension-income"
    ).toBe(401);

    const pensionImportPreviewRes = await request.post(
      "/api/pension/import/preview"
    );
    expect(
      pensionImportPreviewRes.status(),
      "expected 401 for POST /api/pension/import/preview"
    ).toBe(401);

    const pensionImportCommitRes = await request.post(
      "/api/pension/import/commit",
      {
        data: { fundMappings: {}, movements: [] },
      }
    );
    expect(
      pensionImportCommitRes.status(),
      "expected 401 for POST /api/pension/import/commit"
    ).toBe(401);

    const planRes = await request.post("/api/contribution-plan", {
      data: { amountBRL: 1000 },
    });
    expect(planRes.status(), "expected 401 for POST /api/contribution-plan").toBe(
      401
    );

    const taxPlanRes = await request.post("/api/rebalance-tax-aware", {
      data: { newCashBRL: 0 },
    });
    expect(
      taxPlanRes.status(),
      "expected 401 for POST /api/rebalance-tax-aware"
    ).toBe(401);

    const moveItemRes = await request.post("/api/monthly-budget/move-item", {
      data: {
        itemType: "EXPENSE",
        itemId: "x",
        targetYear: 2027,
        targetMonth: 1,
      },
    });
    expect(
      moveItemRes.status(),
      "expected 401 for POST /api/monthly-budget/move-item"
    ).toBe(401);
  });

  test("PWA manifest is publicly accessible and valid", async ({ request }) => {
    const res = await request.get("/manifest.webmanifest");
    expect(res.status()).toBe(200);
    const manifest = (await res.json()) as { name?: string; short_name?: string };
    expect(manifest.short_name ?? manifest.name).toContain("Rupees");
  });
});
