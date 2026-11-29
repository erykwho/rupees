import { describe, expect, it } from "vitest";
import {
  ABOUT_INVESTMENT_CLASS_COUNT,
  ABOUT_PILLARS,
  LONG_TERM_FUNDAMENTALS,
  SAMPLE_GOAL,
  SAMPLE_SIMULATOR_PRESETS,
  SAMPLE_USD_BRL,
  buildAboutRebalancingShowcase,
  computeSampleContributionPlan,
  getAboutResourcesCatalog,
  getDocumentedAboutRoutes,
  getSamplePortfolioSummary,
} from "@/lib/domain/about-content";
import { US_MIN_INVEST_USD } from "@/lib/domain/calculations";
import { DASHBOARD_WIDGET_METADATA } from "@/lib/domain/dashboard-config";
import { INVESTMENT_CLASSES } from "@/lib/domain/types";
import { APP_NAV_ROUTES } from "@/lib/navigation";
import { THEMES } from "@/lib/themes";

describe("about-content drift guardrails & real-engine examples", () => {
  it("documents every primary authenticated navigation route (excluding /sobre) and references no unknown routes", () => {
    const documented = getDocumentedAboutRoutes();
    const expectedRoutes = APP_NAV_ROUTES.filter((route) => route !== "/sobre").sort();

    const missing = expectedRoutes.filter((route) => !documented.includes(route));
    const stale = documented.filter((route) => !expectedRoutes.includes(route));

    expect(
      missing,
      `Routes missing from /sobre (update src/lib/domain/about-content.ts): ${missing.join(", ")}`
    ).toEqual([]);
    expect(
      stale,
      `Stale routes referenced in /sobre that no longer exist in src/lib/navigation.ts: ${stale.join(", ")}`
    ).toEqual([]);
  });

  it("documents all three separated financial pillars in canonical order", () => {
    expect(ABOUT_PILLARS.map((p) => p.pillar)).toEqual([
      "TODAY",
      "TOMORROW",
      "LONG_TERM",
    ]);
    expect(LONG_TERM_FUNDAMENTALS).toHaveLength(4);
  });

  it("keeps sample illustrative portfolio aligned with all investment classes and 100% target invariants", () => {
    const summary = getSamplePortfolioSummary();
    const showcase = buildAboutRebalancingShowcase();

    expect(ABOUT_INVESTMENT_CLASS_COUNT).toBe(INVESTMENT_CLASSES.length);

    // Every investment class is represented and active asset targets inside each class sum to 100%
    expect(summary.classes.map((c) => c.assetClass)).toEqual(INVESTMENT_CLASSES);
    for (const cls of summary.classes) {
      expect(cls.targetSumInClass).toBe(100);
    }

    // Derived class targets sum to 100%
    const derivedSum = Object.values(showcase.derivedTargets).reduce(
      (sum, pct) => sum + pct,
      0
    );
    expect(derivedSum).toBeCloseTo(100, 6);

    // Hierarchy pairs sum to 100%
    expect(SAMPLE_GOAL.fixedIncomePct + SAMPLE_GOAL.variableIncomePct).toBe(100);
    expect(SAMPLE_GOAL.brazilPct + SAMPLE_GOAL.usaPct).toBe(100);
    expect(SAMPLE_GOAL.brStocksPct + SAMPLE_GOAL.brFiisPct).toBe(100);
    expect(SAMPLE_GOAL.usStocksPct + SAMPLE_GOAL.usReitsPct).toBe(100);

    // Legacy Emergency Reserve is excluded from invested total & target percentages
    expect(summary.totalInvestedValueBRL).toBe(100_000);
    expect(summary.emergencyReserveBRL).toBe(15_000);
    const reserveAsset = summary.assets.find(
      (a) => a.assetClass === "EMERGENCY_RESERVE"
    );
    expect(reserveAsset).toBeDefined();
    expect(reserveAsset?.globalTargetPct).toBe(0);
    expect(reserveAsset?.actualPct).toBe(0);
  });

  it("computes the R$ 3.000 worked example via the real rebalancing engine (B3 integer FLOOR + US fractional)", () => {
    const showcase = buildAboutRebalancingShowcase();

    expect(showcase.workedAmountBRL).toBe(3000);
    expect(showcase.futureTotalBRL).toBe(103_000);
    expect(showcase.usMinInvestUSD).toBe(US_MIN_INVEST_USD);
    expect(showcase.usMinInvestBRL).toBeCloseTo(
      US_MIN_INVEST_USD * SAMPLE_USD_BRL,
      2
    );

    // Top 3 under-allocated classes in exact priority order
    expect(
      showcase.classDeficitsAtWorkedAmount
        .filter((c) => c.deficitBRL > 0)
        .map((c) => c.assetClass)
    ).toEqual(["BR_STOCK", "US_STOCK", "US_REIT"]);

    const [first, second, third] = showcase.workedPlan.suggestions;

    // 1) ITUB4 (B3 integer shares): needed R$ 2,548.80 / R$ 36 = 70.8 -> FLOOR 70 shares = R$ 2,520.00
    expect(first.ticker).toBe("ITUB4");
    expect(first.isFractional).toBe(false);
    expect(first.suggestedQty).toBe(70);
    expect(first.investBRL).toBe(2520);

    // 2) AAPL (US fractional): receives remaining R$ 480.00 >= R$ 27.50 (US$ 5)
    expect(second.ticker).toBe("AAPL");
    expect(second.isFractional).toBe(true);
    expect(second.investBRL).toBe(480);
    expect(second.investUSD).toBeCloseTo(480 / SAMPLE_USD_BRL, 2);

    // 3) O (US REIT): selected in top-3, 0 remaining in bucket for R$ 3.000
    expect(third.ticker).toBe("O");
    expect(third.investBRL).toBe(0);

    // Reserve is never suggested
    expect(
      showcase.workedPlan.suggestions.some((s) => s.ticker === "RESERVA-CDB")
    ).toBe(false);
    expect(showcase.workedPlan.totalAllocatedBRL).toBe(3000);
    expect(showcase.workedPlan.remainingBRL).toBe(0);
  });

  it("demonstrates US minimum US$ 5 threshold and Fixed Income allocation in the interactive simulator", () => {
    // Below US$ 5 minimum (R$ 27.50 at R$ 5.50/USD) when B3 stocks are ignored -> US assets get R$ 0
    const tinyUsPlan = computeSampleContributionPlan({
      amountBRL: 20,
      maxAssets: 3,
      ignoredClasses: ["BR_STOCK"],
    });
    expect(tinyUsPlan.totalAllocatedBRL).toBe(0);
    expect(tinyUsPlan.remainingBRL).toBe(20);

    // All presets produce valid non-empty contribution plans
    for (const preset of SAMPLE_SIMULATOR_PRESETS) {
      const plan = computeSampleContributionPlan({
        amountBRL: preset.amountBRL,
        maxAssets: preset.maxAssets,
      });
      expect(plan.suggestions.length).toBeGreaterThan(0);
      expect(plan.totalAllocatedBRL).toBeGreaterThan(0);
      expect(plan.totalAllocatedBRL + plan.remainingBRL).toBeCloseTo(
        preset.amountBRL,
        2
      );
    }

    // R$ 12,000 with maxAssets=5 reaches Fixed Income (TESOURO-IPCA)
    const fullPlan = computeSampleContributionPlan({
      amountBRL: 12_000,
      maxAssets: 5,
    });
    expect(fullPlan.suggestions.some((s) => s.assetClass === "FIXED_INCOME")).toBe(
      true
    );
  });

  it("reads theme and dashboard widget counts dynamically from production registries", () => {
    const resources = getAboutResourcesCatalog();
    const overview = resources.find((r) => r.id === "overview-widgets");
    const appearance = resources.find((r) => r.id === "appearance-privacy");

    expect(overview?.badge).toBe(
      `${Object.keys(DASHBOARD_WIDGET_METADATA).length} widgets`
    );
    expect(appearance?.badge).toBe(`${THEMES.length} temas`);
    for (const theme of THEMES) {
      expect(appearance?.bullets.join(" ")).toContain(theme.name);
    }
  });
});
