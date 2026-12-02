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
    const expectedRoutes = APP_NAV_ROUTES.filter(
      (route) => route !== "/sobre"
    ).sort();

    const missing = expectedRoutes.filter(
      (route) => !documented.includes(route)
    );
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
    expect(summary.classes.map((c) => c.assetClass)).toEqual(
      INVESTMENT_CLASSES
    );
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
    expect(SAMPLE_GOAL.fixedIncomePct + SAMPLE_GOAL.variableIncomePct).toBe(
      100
    );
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

  it("computes the R$ 3.000 worked example via the Hierarchical Water-Filling engine without starving classes", () => {
    const showcase = buildAboutRebalancingShowcase();

    expect(showcase.workedAmountBRL).toBe(3000);
    expect(showcase.futureTotalBRL).toBe(103_000);
    expect(showcase.usMinInvestUSD).toBe(US_MIN_INVEST_USD);
    expect(showcase.usMinInvestBRL).toBeCloseTo(
      US_MIN_INVEST_USD * SAMPLE_USD_BRL,
      2
    );

    // All 3 under-allocated classes start at the exact same fill level (~91.7% of current target)
    expect(
      showcase.classDeficitsAtWorkedAmount
        .filter((c) => c.deficitBRL > 0)
        .map((c) => c.assetClass)
    ).toEqual(["BR_STOCK", "US_STOCK", "US_REIT"]);

    const [first, second, third] = showcase.workedPlan.suggestions;

    // 1) ITUB4 (B3 integer shares): Stage-1 BR_STOCK allocation ~R$ 1,421.05 -> 39 shares = R$ 1,404.00
    expect(first.ticker).toBe("ITUB4");
    expect(first.isFractional).toBe(false);
    expect(first.suggestedQty).toBe(39);
    expect(first.investBRL).toBe(1404);

    // 2) AAPL (US fractional): receives Stage-1 US_STOCK share + B3 rounding remainder sweep
    expect(second.ticker).toBe("AAPL");
    expect(second.isFractional).toBe(true);
    expect(second.investBRL).toBeCloseTo(1122.32, 2);
    expect(second.investUSD).toBeCloseTo(1122.32 / SAMPLE_USD_BRL, 2);

    // 3) O (US REIT): receives Stage-1 US_REIT share instead of being starved at R$ 0
    expect(third.ticker).toBe("O");
    expect(third.isFractional).toBe(true);
    expect(third.investBRL).toBeCloseTo(473.68, 2);
    expect(third.investUSD).toBeCloseTo(473.68 / SAMPLE_USD_BRL, 2);

    // Reserve is never suggested and portfolio drift improves cleanly
    expect(
      showcase.workedPlan.suggestions.some((s) => s.ticker === "RESERVA-CDB")
    ).toBe(false);
    expect(showcase.workedPlan.totalAllocatedBRL).toBe(3000);
    expect(showcase.workedPlan.remainingBRL).toBe(0);
    expect(showcase.workedPlan.totalDriftBeforePp).toBeCloseTo(3.8, 2);
    expect(showcase.workedPlan.totalDriftAfterPp).toBeCloseTo(2.1, 2);
    expect(showcase.workedPlan.totalDriftAfterPp).toBeLessThan(
      showcase.workedPlan.totalDriftBeforePp
    );
  });

  it("demonstrates US$ 5 minimum, strategy toggle, over-allocated fallback, and all presets in the simulator", () => {
    // Below US$ 5 minimum (R$ 27.50 at R$ 5.50/USD) when only US classes remain eligible -> R$ 0 allocated
    const tinyUsPlan = computeSampleContributionPlan({
      amountBRL: 20,
      maxAssets: 3,
      ignoredClasses: ["BR_STOCK", "BR_FII", "FIXED_INCOME"],
    });
    expect(tinyUsPlan.totalAllocatedBRL).toBe(0);
    expect(tinyUsPlan.remainingBRL).toBe(20);
    expect(tinyUsPlan.suggestions).toEqual([]);

    // Ignoring all under-allocated classes falls back gracefully to least over-allocated eligible classes
    const overAllocatedFallback = computeSampleContributionPlan({
      amountBRL: 1000,
      maxAssets: 2,
      ignoredClasses: ["BR_STOCK", "US_STOCK", "US_REIT"],
    });
    expect(overAllocatedFallback.totalAllocatedBRL).toBe(1000);
    expect(overAllocatedFallback.remainingBRL).toBe(0);
    expect(overAllocatedFallback.suggestions.length).toBeGreaterThan(0);

    // All presets produce valid non-empty contribution plans under both strategies
    for (const strategy of ["RELATIVE", "ABSOLUTE"] as const) {
      for (const preset of SAMPLE_SIMULATOR_PRESETS) {
        const plan = computeSampleContributionPlan({
          amountBRL: preset.amountBRL,
          maxAssets: preset.maxAssets,
          strategy,
        });
        expect(plan.strategy).toBe(strategy);
        expect(plan.suggestions.length).toBeGreaterThan(0);
        expect(plan.totalAllocatedBRL).toBeGreaterThan(0);
        expect(plan.totalAllocatedBRL + plan.remainingBRL).toBeCloseTo(
          preset.amountBRL,
          2
        );
      }
    }

    // R$ 12,000 with maxAssets=5 reaches all 5 classes including Fixed Income (TESOURO-IPCA)
    const fullPlan = computeSampleContributionPlan({
      amountBRL: 12_000,
      maxAssets: 5,
    });
    expect(
      fullPlan.suggestions.some((s) => s.assetClass === "FIXED_INCOME")
    ).toBe(true);
    expect(fullPlan.suggestions).toHaveLength(5);
    expect(fullPlan.totalDriftAfterPp).toBeLessThan(0.2);
  });

  it("reads theme and dashboard widget counts dynamically from production registries", () => {
    const resources = getAboutResourcesCatalog();
    const overview = resources.find((r) => r.id === "overview-widgets");
    const appearance = resources.find((r) => r.id === "appearance-privacy");
    const offline = resources.find((r) => r.id === "offline-resilience");

    expect(overview?.badge).toBe(
      `${Object.keys(DASHBOARD_WIDGET_METADATA).length} widgets`
    );
    expect(appearance?.badge).toBe(`${THEMES.length} temas`);
    expect(offline?.badge).toBe("PWA Offline");
    expect(offline?.routes.some((r) => r.href === "/configuracoes")).toBe(true);
    for (const theme of THEMES) {
      expect(appearance?.bullets.join(" ")).toContain(theme.name);
    }
  });

  it("computes the 5/25 tolerance band showcase from the real domain engine", () => {
    const showcase = buildAboutRebalancingShowcase();
    expect(showcase.defaultAbsBandPp).toBe(5);
    expect(showcase.defaultRelBandPct).toBe(25);
    expect(showcase.brStockExemptionBRL).toBe(20_000);
    expect(showcase.toleranceBandReport.classes).toHaveLength(
      INVESTMENT_CLASSES.length
    );

    const fiBand = showcase.toleranceBandReport.classes.find(
      (c) => c.assetClass === "FIXED_INCOME"
    );
    const reitBand = showcase.toleranceBandReport.classes.find(
      (c) => c.assetClass === "US_REIT"
    );
    expect(fiBand).toMatchObject({ lowerPct: 35, upperPct: 45, tolerancePp: 5 });
    expect(reitBand).toMatchObject({
      lowerPct: 5.4,
      upperPct: 9,
      tolerancePp: 1.8,
    });
  });
});
