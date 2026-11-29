import { describe, expect, it } from "vitest";
import { computeDividendProjection } from "@/lib/domain/dividend-projection";

describe("dividend-projection passive income simulator", () => {
  it("demonstrates snowball compounding when reinvesting dividends vs withdrawing them", () => {
    const base = {
      initialRvValueBRL: 100_000,
      monthlyContributionBRL: 2_000,
      annualDividendYieldPct: 8,
      annualPriceGrowthPct: 4,
      annualInflationPct: 4.5,
      horizonYears: 15,
      adjustContributionForInflation: true,
      monthlyGoalBRL: 5_000,
      startDateISO: "2026-11-29",
    };

    const withReinvest = computeDividendProjection({
      ...base,
      reinvestDividends: true,
    });
    const withoutReinvest = computeDividendProjection({
      ...base,
      reinvestDividends: false,
    });

    expect(withReinvest.points).toHaveLength(15 * 12 + 1);
    expect(withReinvest.yearlyPoints).toHaveLength(16);
    expect(withReinvest.currentMonthlyIncomeBRL).toBeCloseTo(
      (100_000 * 0.08) / 12,
      2
    );
    expect(withReinvest.requiredPatrimonyForGoalBRL).toBe(750_000);
    expect(withReinvest.finalMonthlyIncomeRealBRL).toBeGreaterThan(
      withoutReinvest.finalMonthlyIncomeRealBRL * 1.5
    );
    expect(withReinvest.finalPatrimonyNominalBRL).toBeGreaterThan(
      withReinvest.finalPatrimonyRealBRL
    );

    // 25%, 50%, 75%, 100% milestones monotonically increase in time
    const reachedMonths = withReinvest.milestonesReal
      .map((m) => m.month)
      .filter((m): m is number => m !== null);
    expect(reachedMonths.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < reachedMonths.length; i++) {
      expect(reachedMonths[i]).toBeGreaterThanOrEqual(reachedMonths[i - 1]);
    }
  });

  it("marks milestones as reachedNow when current passive income already exceeds target", () => {
    const res = computeDividendProjection({
      initialRvValueBRL: 600_000,
      monthlyContributionBRL: 0,
      annualDividendYieldPct: 10, // R$ 5.000/month right now
      annualPriceGrowthPct: 0,
      annualInflationPct: 0,
      horizonYears: 5,
      reinvestDividends: false,
      adjustContributionForInflation: false,
      monthlyGoalBRL: 4_000,
      startDateISO: "2026-11-29",
    });

    expect(res.currentMonthlyIncomeBRL).toBe(5000);
    expect(res.currentProgressPct).toBe(125);
    expect(res.milestonesReal).toHaveLength(4);
    for (const ms of res.milestonesReal) {
      expect(ms.reachedNow).toBe(true);
      expect(ms.month).toBe(0);
    }
  });

  it("handles null goal and zero yield safely without NaN or Infinity", () => {
    const res = computeDividendProjection({
      initialRvValueBRL: 10_000,
      monthlyContributionBRL: 500,
      annualDividendYieldPct: 0,
      annualPriceGrowthPct: 5,
      annualInflationPct: 4.5,
      horizonYears: 5,
      reinvestDividends: true,
      adjustContributionForInflation: false,
      monthlyGoalBRL: null,
      startDateISO: "2026-11-29",
    });

    expect(res.requiredPatrimonyForGoalBRL).toBeNull();
    expect(res.currentProgressPct).toBeNull();
    expect(res.milestonesReal).toEqual([]);
    expect(res.finalMonthlyIncomeRealBRL).toBe(0);
    expect(Number.isFinite(res.finalPatrimonyRealBRL)).toBe(true);
  });
});
