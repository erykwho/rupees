import { describe, expect, it } from "vitest";
import { computePortfolioSummary } from "./calculations";
import {
  computePortfolioToleranceBands,
  evaluateToleranceBand,
  normalizeToleranceBandConfig,
} from "./tolerance-bands";
import type { AssetInput, GoalInput, TransactionInput } from "./types";

describe("tolerance-bands (5/25 rule)", () => {
  it("computes min(absBandPp, relBandPct * targetPct) across large, medium, and small class targets", () => {
    // 40% target -> min(5, 10) = 5pp -> 35% to 45%
    const fi = evaluateToleranceBand({
      targetPct: 40,
      actualPct: 43,
      currentValueBRL: 43_000,
      totalValueBRL: 100_000,
    });
    expect(fi.tolerancePp).toBe(5);
    expect(fi.lowerPct).toBe(35);
    expect(fi.upperPct).toBe(45);
    expect(fi.status).toBe("OK");

    // 14.4% target -> min(5, 3.6) = 3.6pp -> 10.8% to 18.0%
    const fii = evaluateToleranceBand({
      targetPct: 14.4,
      actualPct: 19.5,
      currentValueBRL: 19_500,
      totalValueBRL: 100_000,
    });
    expect(fii.tolerancePp).toBe(3.6);
    expect(fii.lowerPct).toBe(10.8);
    expect(fii.upperPct).toBe(18);
    expect(fii.status).toBe("OVER_BAND");
    expect(fii.breachPp).toBe(1.5);
    expect(fii.excessAboveBandBRL).toBe(1500);

    // 7.2% target -> min(5, 1.8) = 1.8pp -> 5.4% to 9.0%
    const reit = evaluateToleranceBand({
      targetPct: 7.2,
      actualPct: 4.5,
      currentValueBRL: 4_500,
      totalValueBRL: 100_000,
    });
    expect(reit.tolerancePp).toBe(1.8);
    expect(reit.lowerPct).toBe(5.4);
    expect(reit.upperPct).toBe(9);
    expect(reit.status).toBe("UNDER_BAND");
    expect(reit.breachPp).toBe(-0.9);
    expect(reit.deficitBelowBandBRL).toBe(900);
  });

  it("flags 0% target with positive actual balance as OVER_BAND and avoids false alarms on empty portfolios", () => {
    const residual = evaluateToleranceBand({
      targetPct: 0,
      actualPct: 2.5,
      currentValueBRL: 2500,
      totalValueBRL: 100_000,
    });
    expect(residual.status).toBe("OVER_BAND");
    expect(residual.excessAboveBandBRL).toBe(2500);

    const empty = evaluateToleranceBand({
      targetPct: 40,
      actualPct: 0,
      currentValueBRL: 0,
      totalValueBRL: 0,
    });
    expect(empty.status).toBe("OK");
  });

  it("clamps custom band configuration safely and integrates with computePortfolioSummary", () => {
    expect(
      normalizeToleranceBandConfig({ absBandPp: 0.1, relBandPct: 200 })
    ).toEqual({ absBandPp: 0.5, relBandPct: 100 });

    const goal: GoalInput = {
      fixedIncomePct: 40,
      variableIncomePct: 60,
      brazilPct: 50,
      usaPct: 50,
      brStocksPct: 100,
      brFiisPct: 0,
      usStocksPct: 100,
      usReitsPct: 0,
      rebalanceAbsBandPp: 3,
      rebalanceRelBandPct: 20,
    };
    const assets: AssetInput[] = [
      { id: "rf", ticker: "TESOURO", assetClass: "FIXED_INCOME", sector: "RF", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "br", ticker: "ITUB4", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "us", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];
    const txs: TransactionInput[] = [
      { id: "t1", assetId: "rf", date: "2025-01-01", type: "BUY", quantity: 35_000, unitPrice: 1, totalAmount: 35_000 },
      { id: "t2", assetId: "br", date: "2025-01-01", type: "BUY", quantity: 1000, unitPrice: 40, totalAmount: 40_000 },
      { id: "t3", assetId: "us", date: "2025-01-01", type: "BUY", quantity: 50, unitPrice: 100, totalAmount: 5_000 },
    ];
    const summary = computePortfolioSummary({
      assets,
      transactions: txs,
      goal,
      quotes: { "ITUB4.SA": { price: 40, updatedAt: null }, VOO: { price: 100, updatedAt: null } },
      usdBrl: 5,
    });

    const report = computePortfolioToleranceBands(summary);
    expect(report.config).toEqual({ absBandPp: 3, relBandPct: 20 });
    expect(report.hasOverBandBreach).toBe(true);
    expect(report.overBandClasses.map((c) => c.assetClass)).toEqual(["BR_STOCK"]);
    expect(report.underBandClasses.map((c) => c.assetClass)).toEqual([
      "FIXED_INCOME",
      "US_STOCK",
    ]);
  });
});
