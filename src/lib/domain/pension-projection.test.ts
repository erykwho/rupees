import { describe, expect, it } from "vitest";
import { computePensionProjection } from "./pension-projection";

describe("computePensionProjection", () => {
  it("models cohort regressive IR decay to ~10% over long horizons and separates pocket vs employer vs interest", () => {
    const result = computePensionProjection({
      initialBalanceBRL: 50000,
      initialCostBasisBRL: 40000,
      monthlyEmployeeContributionBRL: 1000,
      monthlyEmployerContributionBRL: 1000,
      annualReturnPct: 10,
      annualInflationPct: 4,
      horizonYears: 20,
      planType: "PGBL",
      taxRegime: "REGRESSIVE",
      adjustContributionsForInflation: true,
      startYear: 2026,
    });

    expect(result.points).toHaveLength(21); // year 0..20
    const year1 = result.points[1];
    const year20 = result.points[20];

    // Year 1 PGBL regressive cohorts are < 2y -> 35% IR
    expect(year1.effectiveIrRatePct).toBeCloseTo(35, 1);

    // By year 20, majority of balance is > 10y old -> effective IR drops sharply below 20%
    expect(year20.effectiveIrRatePct).toBeLessThan(18);
    expect(year20.effectiveIrRatePct).toBeGreaterThanOrEqual(10);

    // Nominal exceeds real under positive inflation
    expect(result.summary.finalNominalGrossBRL).toBeGreaterThan(
      result.summary.finalRealGrossBRL
    );

    // Employer match contributes significantly
    expect(result.summary.totalEmployerRealBRL).toBeGreaterThan(200000);
    expect(result.summary.totalEmployeeRealBRL).toBeGreaterThan(200000);
    expect(result.summary.totalInterestRealBRL).toBeGreaterThan(0);

    // Estimated monthly net income (4% SWR / 12) matches net balance
    expect(result.summary.estimatedMonthlyNetIncomeRealBRL).toBeCloseTo(
      (result.summary.finalRealNetBRL * 0.04) / 12,
      1
    );
  });

  it("charges VGBL tax strictly on gains rather than total gross balance", () => {
    const common = {
      initialBalanceBRL: 100000,
      initialCostBasisBRL: 100000,
      monthlyEmployeeContributionBRL: 1000,
      monthlyEmployerContributionBRL: 0,
      annualReturnPct: 10,
      annualInflationPct: 4,
      horizonYears: 15,
      taxRegime: "REGRESSIVE" as const,
      adjustContributionsForInflation: false,
      startYear: 2026,
    };

    const pgbl = computePensionProjection({ ...common, planType: "PGBL" });
    const vgbl = computePensionProjection({ ...common, planType: "VGBL" });

    expect(vgbl.summary.finalNominalGrossBRL).toBeCloseTo(
      pgbl.summary.finalNominalGrossBRL,
      2
    );
    expect(vgbl.summary.finalNominalNetBRL).toBeGreaterThan(
      pgbl.summary.finalNominalNetBRL
    );
    expect(vgbl.summary.finalEffectiveIrRatePct).toBeLessThan(
      pgbl.summary.finalEffectiveIrRatePct
    );
  });
});
