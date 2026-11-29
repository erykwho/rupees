import { describe, expect, it } from "vitest";
import { computePortfolioSummary } from "./calculations";
import {
  US_MIN_INVEST_USD,
  computeContributionPlan,
  computeNextRebalanceAssets,
  solveAbsoluteWaterFilling,
  solveRelativeWaterFilling,
} from "./rebalancing";
import type { AssetInput, GoalInput, TransactionInput } from "./types";

const BASE_GOAL: GoalInput = {
  fixedIncomePct: 10,
  variableIncomePct: 90,
  brazilPct: 60,
  usaPct: 40,
  brStocksPct: 70,
  brFiisPct: 30,
  usStocksPct: 70,
  usReitsPct: 30,
};

describe("water-filling primitives", () => {
  it("conserves exact budget and equalizes fill levels across all funded items in relative mode", () => {
    const items = [
      { id: "a", currentValue: 1000, weight: 0.2 }, // ratio 5,000
      { id: "b", currentValue: 1800, weight: 0.3 }, // ratio 6,000
      { id: "c", currentValue: 5000, weight: 0.5 }, // ratio 10,000
    ];

    const alloc = solveRelativeWaterFilling(items, 1000);
    const total = Array.from(alloc.values()).reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(1000, 6);

    // a needs 200 to catch up to b (ratio 6,000), leaving 800 split 2:3 between a and b -> +320 and +480
    // Final ratios: a = (1000+520)/0.2 = 7,600; b = (1800+480)/0.3 = 7,600; c untouched at 10,000
    expect(alloc.get("a")).toBeCloseTo(520, 4);
    expect(alloc.get("b")).toBeCloseTo(480, 4);
    expect(alloc.get("c")).toBeCloseTo(0, 6);
  });

  it("distributes surplus proportionally to weights when budget exceeds all deficits or all items are over-allocated", () => {
    const items = [
      { id: "small", currentValue: 240, weight: 0.2 }, // ratio 1,200
      { id: "large", currentValue: 960, weight: 0.8 }, // ratio 1,200
    ];

    const rel = solveRelativeWaterFilling(items, 1000);
    expect(rel.get("small")).toBeCloseTo(200, 4);
    expect(rel.get("large")).toBeCloseTo(800, 4);

    // In absolute mode with futureTotal=1000 (both already over-allocated), surplus still goes proportionally 20/80
    const abs = solveAbsoluteWaterFilling(items, 1000, 1000);
    expect(abs.get("small")).toBeCloseTo(200, 4);
    expect(abs.get("large")).toBeCloseTo(800, 4);
  });

  it("equalizes residual BRL deficits in absolute mode when budget is within total positive deficit", () => {
    const items = [
      { id: "a", currentValue: 19800, weight: 0.216 }, // target at 103k = 22,248 -> deficit 2,448
      { id: "b", currentValue: 15400, weight: 0.168 }, // target at 103k = 17,304 -> deficit 1,904
      { id: "c", currentValue: 6600, weight: 0.072 }, // target at 103k = 7,416 -> deficit 816
    ];

    const alloc = solveAbsoluteWaterFilling(items, 3000, 103_000);
    const total = Array.from(alloc.values()).reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(3000, 6);

    // Residual deficits should all be equal (~722.67)
    const resA = 22248 - (19800 + (alloc.get("a") ?? 0));
    const resB = 17304 - (15400 + (alloc.get("b") ?? 0));
    const resC = 7416 - (6600 + (alloc.get("c") ?? 0));
    expect(resA).toBeCloseTo(resB, 4);
    expect(resB).toBeCloseTo(resC, 4);
  });
});

describe("computeContributionPlan — Hierarchical Water-Filling", () => {
  it("eliminates class starvation when the top underweight class has many tickers", () => {
    // BR_FII target 16.2% (deficit ~R$ 500 across 3 FIIs), US_STOCK target 25.2% (deficit ~R$ 490 in 1 ETF)
    const goal: GoalInput = {
      fixedIncomePct: 0,
      variableIncomePct: 100,
      brazilPct: 50,
      usaPct: 50,
      brStocksPct: 0,
      brFiisPct: 100,
      usStocksPct: 100,
      usReitsPct: 0,
    };

    const assets: AssetInput[] = [
      { id: "f1", ticker: "FII1", assetClass: "BR_FII", sector: "Log", currency: "BRL", targetPctInClass: 34, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "f2", ticker: "FII2", assetClass: "BR_FII", sector: "Log", currency: "BRL", targetPctInClass: 33, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "f3", ticker: "FII3", assetClass: "BR_FII", sector: "Log", currency: "BRL", targetPctInClass: 33, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "u1", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];

    // Total V = 10,000: BR_FII = 4,995 (deficit 505 at 11k), US_STOCK = 5,005 (deficit 495 at 11k)
    const transactions: TransactionInput[] = [
      { id: "t1", assetId: "f1", date: "2025-01-01", type: "BUY", quantity: 100, unitPrice: 10, totalAmount: 1000 },
      { id: "t2", assetId: "f2", date: "2025-01-01", type: "BUY", quantity: 100, unitPrice: 10, totalAmount: 1000 },
      { id: "t3", assetId: "f3", date: "2025-01-01", type: "BUY", quantity: 299.5, unitPrice: 10, totalAmount: 2995 },
      { id: "t4", assetId: "u1", date: "2025-01-01", type: "BUY", quantity: 2, unitPrice: 500.5, totalAmount: 1001 },
    ];

    const summary = computePortfolioSummary({
      assets,
      transactions,
      goal,
      quotes: {
        "FII1.SA": { price: 10, updatedAt: null },
        "FII2.SA": { price: 10, updatedAt: null },
        "FII3.SA": { price: 10, updatedAt: null },
        VOO: { price: 500.5, updatedAt: null },
      },
      usdBrl: 5,
    });

    const plan = computeContributionPlan({
      summary,
      amountBRL: 1000,
      maxAssets: 3,
    });

    const fiiAlloc = plan.suggestions
      .filter((s) => s.assetClass === "BR_FII")
      .reduce((sum, s) => sum + s.investBRL, 0);
    const usAlloc = plan.suggestions
      .filter((s) => s.assetClass === "US_STOCK")
      .reduce((sum, s) => sum + s.investBRL, 0);

    // Both classes must be funded near ~505 / ~495 instead of BR_FII monopolizing all 3 slots
    expect(fiiAlloc).toBeGreaterThanOrEqual(480);
    expect(fiiAlloc).toBeLessThanOrEqual(520);
    expect(usAlloc).toBeGreaterThanOrEqual(480);
    expect(usAlloc).toBeLessThanOrEqual(520);
    expect(plan.totalAllocatedBRL).toBe(1000);
    expect(plan.remainingBRL).toBe(0);
    expect(plan.totalDriftAfterPp).toBeLessThanOrEqual(plan.totalDriftBeforePp);
  });

  it("avoids size bias in RELATIVE mode vs prioritizing larger BRL gap in ABSOLUTE mode", () => {
    const goal: GoalInput = {
      fixedIncomePct: 10,
      variableIncomePct: 90,
      brazilPct: 100,
      usaPct: 0,
      brStocksPct: 100,
      brFiisPct: 0,
      usStocksPct: 50,
      usReitsPct: 50,
    };

    const assets: AssetInput[] = [
      { id: "fi", ticker: "IPCA", assetClass: "FIXED_INCOME", sector: "Tesouro", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "big", ticker: "BIG3", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 95, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "small", ticker: "SML3", assetClass: "BR_STOCK", sector: "Tech", currency: "BRL", targetPctInClass: 5, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];

    // Total V = 100,000: FI = 15,000 (overweight 15% vs 10%)
    // BR_STOCK = 85,000 (target 90%): BIG3 = 85,000 (target 85.5%, ~99.4% filled), SML3 = 0 (target 4.5%, 0% filled!)
    // At +1,000 (101k): BIG3 target 86,355 (deficit 1,355), SML3 target 4,545 (deficit 4,545)
    // Now make BIG3 deficit slightly LARGER than SML3 deficit:
    // Give BIG3 80,000 (target at 101k = 86,355 -> deficit 6,355, fill 92.6%) and SML3 0 (target 4,545 -> deficit 4,545, fill 0%)
    const transactions: TransactionInput[] = [
      { id: "t1", assetId: "fi", date: "2025-01-01", type: "BUY", quantity: 20000, unitPrice: 1, totalAmount: 20000 },
      { id: "t2", assetId: "big", date: "2025-01-01", type: "BUY", quantity: 8000, unitPrice: 10, totalAmount: 80000 },
    ];

    const summary = computePortfolioSummary({
      assets,
      transactions,
      goal,
      quotes: {
        "BIG3.SA": { price: 10, updatedAt: null },
        "SML3.SA": { price: 10, updatedAt: null },
      },
      usdBrl: 5,
    });

    const relPlan = computeContributionPlan({
      summary,
      amountBRL: 1000,
      maxAssets: 1,
      strategy: "RELATIVE",
    });
    expect(relPlan.suggestions[0].ticker).toBe("SML3");

    const absPlan = computeContributionPlan({
      summary,
      amountBRL: 1000,
      maxAssets: 1,
      strategy: "ABSOLUTE",
    });
    expect(absPlan.suggestions[0].ticker).toBe("BIG3");
  });

  it("distributes large surplus proportionally to target weights rather than equally", () => {
    const goal: GoalInput = {
      fixedIncomePct: 80,
      variableIncomePct: 20,
      brazilPct: 0,
      usaPct: 100,
      brStocksPct: 50,
      brFiisPct: 50,
      usStocksPct: 100,
      usReitsPct: 0,
    };

    const assets: AssetInput[] = [
      { id: "fi", ticker: "IPCA", assetClass: "FIXED_INCOME", sector: "Tesouro", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "us", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];

    // Already perfectly balanced 80/20 on R$ 10,000
    const transactions: TransactionInput[] = [
      { id: "t1", assetId: "fi", date: "2025-01-01", type: "BUY", quantity: 8000, unitPrice: 1, totalAmount: 8000 },
      { id: "t2", assetId: "us", date: "2025-01-01", type: "BUY", quantity: 4, unitPrice: 100, totalAmount: 400 },
    ];

    const summary = computePortfolioSummary({
      assets,
      transactions,
      goal,
      quotes: { VOO: { price: 100, updatedAt: null } },
      usdBrl: 5,
    });

    const plan = computeContributionPlan({
      summary,
      amountBRL: 5000,
      maxAssets: 2,
    });

    const fiSug = plan.suggestions.find((s) => s.ticker === "IPCA");
    const usSug = plan.suggestions.find((s) => s.ticker === "VOO");
    expect(fiSug?.investBRL).toBeCloseTo(4000, 1);
    expect(usSug?.investBRL).toBeCloseTo(1000, 1);
    expect(plan.remainingBRL).toBe(0);
    expect(plan.totalDriftAfterPp).toBeCloseTo(0, 1);
  });

  it("falls back gracefully without returning empty when all remaining eligible classes are over-allocated", () => {
    const assets: AssetInput[] = [
      { id: "fi", ticker: "IPCA", assetClass: "FIXED_INCOME", sector: "Tesouro", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "brs", ticker: "WEGE3", assetClass: "BR_STOCK", sector: "Indústria", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "uss", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];

    // FI = 9,000 (90% actual vs 10% target — heavily over-allocated!)
    // BR_STOCK = 1,000, US_STOCK = 0
    const transactions: TransactionInput[] = [
      { id: "t1", assetId: "fi", date: "2025-01-01", type: "BUY", quantity: 9000, unitPrice: 1, totalAmount: 9000 },
      { id: "t2", assetId: "brs", date: "2025-01-01", type: "BUY", quantity: 20, unitPrice: 50, totalAmount: 1000 },
    ];

    const summary = computePortfolioSummary({
      assets,
      transactions,
      goal: BASE_GOAL,
      quotes: {
        "WEGE3.SA": { price: 50, updatedAt: null },
        VOO: { price: 500, updatedAt: null },
      },
      usdBrl: 5,
    });

    // User ignores all Variable Income classes and wants to invest R$ 1,000 into Fixed Income only
    const plan = computeContributionPlan({
      summary,
      amountBRL: 1000,
      maxAssets: 3,
      ignoredClasses: ["BR_STOCK", "BR_FII", "US_STOCK", "US_REIT"],
    });

    expect(plan.suggestions).toHaveLength(1);
    expect(plan.suggestions[0].ticker).toBe("IPCA");
    expect(plan.suggestions[0].investBRL).toBe(1000);
    expect(plan.remainingBRL).toBe(0);
  });

  it("enforces US$ 5 minimum, avoids forcing an expensive B3 share for a tiny gap, and sweeps remainder cleanly", () => {
    const goal: GoalInput = {
      fixedIncomePct: 50,
      variableIncomePct: 50,
      brazilPct: 50,
      usaPct: 50,
      brStocksPct: 100,
      brFiisPct: 0,
      usStocksPct: 100,
      usReitsPct: 0,
    };

    const assets: AssetInput[] = [
      { id: "fi", ticker: "IPCA", assetClass: "FIXED_INCOME", sector: "Tesouro", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "exp", ticker: "EXP3", assetClass: "BR_STOCK", sector: "Tech", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "us", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];

    // V = 10,000: FI = 4,800 (needs 200+100), EXP3 = 2,520 (price R$ 180, target at 10,200 = 2,550 -> tiny gap 30!), VOO = 2,680
    const transactions: TransactionInput[] = [
      { id: "t1", assetId: "fi", date: "2025-01-01", type: "BUY", quantity: 4800, unitPrice: 1, totalAmount: 4800 },
      { id: "t2", assetId: "exp", date: "2025-01-01", type: "BUY", quantity: 14, unitPrice: 180, totalAmount: 2520 },
      { id: "t3", assetId: "us", date: "2025-01-01", type: "BUY", quantity: 5.36, unitPrice: 100, totalAmount: 536 },
    ];

    const summary = computePortfolioSummary({
      assets,
      transactions,
      goal,
      quotes: {
        "EXP3.SA": { price: 180, updatedAt: null },
        VOO: { price: 100, updatedAt: null },
      },
      usdBrl: 5,
    });

    // With R$ 200, EXP3 should NOT be forced to buy a R$ 180 share for a R$ 30 gap; IPCA absorbs R$ 200
    const plan = computeContributionPlan({
      summary,
      amountBRL: 200,
      maxAssets: 3,
    });
    expect(plan.suggestions.some((s) => s.ticker === "EXP3")).toBe(false);
    expect(plan.suggestions[0].ticker).toBe("IPCA");
    expect(plan.totalAllocatedBRL).toBe(200);
    expect(plan.remainingBRL).toBe(0);

    // Below US$ 5 minimum (R$ 25 at usdBrl = 5) when only US_STOCK is eligible -> returns 0 allocated
    const tinyUs = computeContributionPlan({
      summary,
      amountBRL: US_MIN_INVEST_USD * 5 - 5,
      maxAssets: 3,
      ignoredClasses: ["FIXED_INCOME", "BR_STOCK"],
    });
    expect(tinyUs.suggestions).toEqual([]);
    expect(tinyUs.totalAllocatedBRL).toBe(0);
    expect(tinyUs.remainingBRL).toBe(20);
  });

  it("handles brand-new R$ 0 portfolio, R$ 0 contribution, ignoredTickers, and strictly excludes EMERGENCY_RESERVE", () => {
    const assets: AssetInput[] = [
      { id: "res", ticker: "SELIC-RES", assetClass: "EMERGENCY_RESERVE", sector: "Reserva", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "fi", ticker: "IPCA", assetClass: "FIXED_INCOME", sector: "Tesouro", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "brs", ticker: "WEGE3", assetClass: "BR_STOCK", sector: "Indústria", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "uss", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];

    const summary = computePortfolioSummary({
      assets,
      transactions: [
        { id: "r1", assetId: "res", date: "2025-01-01", type: "BUY", quantity: 50000, unitPrice: 1, totalAmount: 50000 },
      ],
      goal: BASE_GOAL,
      quotes: {
        "WEGE3.SA": { price: 50, updatedAt: null },
        VOO: { price: 500, updatedAt: null },
      },
      usdBrl: 5,
    });

    const zeroPlan = computeContributionPlan({ summary, amountBRL: 0, maxAssets: 3 });
    expect(zeroPlan.suggestions).toEqual([]);
    expect(zeroPlan.totalAllocatedBRL).toBe(0);
    expect(zeroPlan.remainingBRL).toBe(0);

    const firstPlan = computeContributionPlan({
      summary,
      amountBRL: 1000,
      maxAssets: 3,
      ignoredTickers: ["WEGE3"],
    });

    expect(firstPlan.suggestions.some((s) => s.ticker === "SELIC-RES")).toBe(false);
    expect(firstPlan.suggestions.some((s) => s.ticker === "WEGE3")).toBe(false);
    expect(firstPlan.suggestions.map((s) => s.ticker).sort()).toEqual(["IPCA", "VOO"]);
    expect(firstPlan.totalAllocatedBRL).toBe(1000);
    expect(firstPlan.remainingBRL).toBe(0);
  });

  it("interleaves underweight classes in computeNextRebalanceAssets instead of filling all slots with one class", () => {
    const multiClassGoal: GoalInput = {
      fixedIncomePct: 20,
      variableIncomePct: 80,
      brazilPct: 50,
      usaPct: 50,
      brStocksPct: 0,
      brFiisPct: 100,
      usStocksPct: 100,
      usReitsPct: 0,
    };

    const multiAssets: AssetInput[] = [
      { id: "f1", ticker: "KNRI11", assetClass: "BR_FII", sector: "Híbrido", currency: "BRL", targetPctInClass: 34, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "f2", ticker: "VILG11", assetClass: "BR_FII", sector: "Log", currency: "BRL", targetPctInClass: 33, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "f3", ticker: "XPML11", assetClass: "BR_FII", sector: "Shop", currency: "BRL", targetPctInClass: 33, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "u1", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 50, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "u2", ticker: "QQQ", assetClass: "US_STOCK", sector: "Tech", currency: "USD", targetPctInClass: 50, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "fi1", ticker: "IPCA", assetClass: "FIXED_INCOME", sector: "Tesouro", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
    ];

    // V = 10,000:
    // BR_FII target 40% (4,000): KNRI11=0 (target 1,360), VILG11=1,000 (target 1,320), XPML11=2,000 (overweight) -> actual 3,000 (75% filled, deficit 1,000)
    // FIXED_INCOME target 20% (2,000): IPCA=1,600 -> 80% filled, deficit 400
    // US_STOCK target 40% (4,000): VOO=1,400, QQQ=4,000 -> actual 5,400 (overweight)
    const summary = computePortfolioSummary({
      assets: multiAssets,
      transactions: [
        { id: "t1", assetId: "f2", date: "2025-01-01", type: "BUY", quantity: 10, unitPrice: 100, totalAmount: 1000 },
        { id: "t2", assetId: "f3", date: "2025-01-01", type: "BUY", quantity: 20, unitPrice: 100, totalAmount: 2000 },
        { id: "t3", assetId: "fi1", date: "2025-01-01", type: "BUY", quantity: 1600, unitPrice: 1, totalAmount: 1600 },
        { id: "t4", assetId: "u1", date: "2025-01-01", type: "BUY", quantity: 2.8, unitPrice: 100, totalAmount: 280 },
        { id: "t5", assetId: "u2", date: "2025-01-01", type: "BUY", quantity: 8, unitPrice: 100, totalAmount: 800 },
      ],
      goal: multiClassGoal,
      quotes: {
        "KNRI11.SA": { price: 100, updatedAt: null },
        "VILG11.SA": { price: 100, updatedAt: null },
        "XPML11.SA": { price: 100, updatedAt: null },
        VOO: { price: 100, updatedAt: null },
        QQQ: { price: 100, updatedAt: null },
      },
      usdBrl: 5,
    });

    const next3 = computeNextRebalanceAssets(summary, 3);
    // Pick 1: KNRI11 (BR_FII at 75% filled; KNRI11 deficit 1,360 covers BR_FII's entire 1,000 deficit!)
    // Pick 2: IPCA (FIXED_INCOME at 80% filled — NOT VILG11, because BR_FII is now virtually covered!)
    expect(next3[0].ticker).toBe("KNRI11");
    expect(next3[1].ticker).toBe("IPCA");
    expect(new Set(next3.map((a) => a.assetClass)).size).toBeGreaterThanOrEqual(2);
  });

  it("sweeps leftover cash across B3 integer shares and prunes tight budgets cleanly without zero-invest rows", () => {
    const b3OnlyGoal: GoalInput = {
      fixedIncomePct: 0,
      variableIncomePct: 100,
      brazilPct: 100,
      usaPct: 0,
      brStocksPct: 100,
      brFiisPct: 0,
      usStocksPct: 50,
      usReitsPct: 50,
    };

    const b3Assets: AssetInput[] = [
      { id: "s1", ticker: "AAA3", assetClass: "BR_STOCK", sector: "S1", currency: "BRL", targetPctInClass: 34, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "s2", ticker: "BBB3", assetClass: "BR_STOCK", sector: "S2", currency: "BRL", targetPctInClass: 33, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "s3", ticker: "CCC3", assetClass: "BR_STOCK", sector: "S3", currency: "BRL", targetPctInClass: 33, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];

    const summary = computePortfolioSummary({
      assets: b3Assets,
      transactions: [],
      goal: b3OnlyGoal,
      quotes: {
        "AAA3.SA": { price: 50, updatedAt: null },
        "BBB3.SA": { price: 50, updatedAt: null },
        "CCC3.SA": { price: 50, updatedAt: null },
      },
      usdBrl: 5,
    });

    // R$ 360 across 3 equal-ish R$ 50 stocks -> continuous ~120 each -> floor 100 each (rem R$ 60) -> B3 sweep buys +1 share (R$ 350 allocated, R$ 10 left)
    const sweepPlan = computeContributionPlan({
      summary,
      amountBRL: 360,
      maxAssets: 3,
    });
    expect(sweepPlan.totalAllocatedBRL).toBe(350);
    expect(sweepPlan.remainingBRL).toBe(10);
    expect(sweepPlan.suggestions.every((s) => s.investBRL > 0 && Number.isInteger(s.suggestedQty))).toBe(true);

    // Tight budget R$ 60 with 3 stocks at R$ 50 each -> prunes down to 1 actionable buy (1 share = R$ 50, R$ 10 left)
    const tightPlan = computeContributionPlan({
      summary,
      amountBRL: 60,
      maxAssets: 3,
    });
    expect(tightPlan.totalAllocatedBRL).toBe(50);
    expect(tightPlan.remainingBRL).toBe(10);
    expect(tightPlan.suggestions).toHaveLength(1);
    expect(tightPlan.suggestions[0].suggestedQty).toBe(1);
  });

  it("uses 3-stage Sector-Aware Water-Filling (Class -> Sector -> Asset) to prevent inflating an over-allocated sector", () => {
    const brStocksOnlyGoal: GoalInput = {
      fixedIncomePct: 0,
      variableIncomePct: 100,
      brazilPct: 100,
      usaPct: 0,
      brStocksPct: 100,
      brFiisPct: 0,
      usStocksPct: 100,
      usReitsPct: 0,
    };

    // Bancos goal 30% (ITUB4 15% + BBAS3 15%), Energia goal 20% (EGIE3 20%), Indústria goal 50% (WEGE3 50%)
    // Actual (total 100k): Bancos = 36k (ITUB4 25.5k + BBAS3 10.5k -> BBAS3 fill 70%, Bancos fill 120%!)
    // Energia = 15k (EGIE3 15k -> fill 75%), Indústria = 49k (WEGE3 49k -> fill 98%)
    const assets: AssetInput[] = [
      { id: "itub", ticker: "ITUB4", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 15, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "bbas", ticker: "BBAS3", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 15, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "egie", ticker: "EGIE3", assetClass: "BR_STOCK", sector: "Energia", currency: "BRL", targetPctInClass: 20, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "wege", ticker: "WEGE3", assetClass: "BR_STOCK", sector: "Indústria", currency: "BRL", targetPctInClass: 50, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];
    const txs: TransactionInput[] = [
      { id: "t1", assetId: "itub", date: "2025-01-01", type: "BUY", quantity: 850, unitPrice: 30, totalAmount: 25_500 },
      { id: "t2", assetId: "bbas", date: "2025-01-01", type: "BUY", quantity: 350, unitPrice: 30, totalAmount: 10_500 },
      { id: "t3", assetId: "egie", date: "2025-01-01", type: "BUY", quantity: 300, unitPrice: 50, totalAmount: 15_000 },
      { id: "t4", assetId: "wege", date: "2025-01-01", type: "BUY", quantity: 980, unitPrice: 50, totalAmount: 49_000 },
    ];
    const summary = computePortfolioSummary({
      assets,
      transactions: txs,
      goal: brStocksOnlyGoal,
      sectorGoals: [
        { id: "sg1", assetClass: "BR_STOCK", name: "Bancos", targetPct: 30 },
        { id: "sg2", assetClass: "BR_STOCK", name: "Energia", targetPct: 20 },
        { id: "sg3", assetClass: "BR_STOCK", name: "Indústria", targetPct: 50 },
      ],
      quotes: {
        "ITUB4.SA": { price: 30, updatedAt: null },
        "BBAS3.SA": { price: 30, updatedAt: null },
        "EGIE3.SA": { price: 50, updatedAt: null },
        "WEGE3.SA": { price: 50, updatedAt: null },
      },
      usdBrl: 5,
    });

    // With respectSectorGoals=true (default): allocates 100% to Energia (EGIE3), never inflating Bancos (36% vs 30% goal)
    const sectorAware = computeContributionPlan({
      summary,
      amountBRL: 3000,
      maxAssets: 1,
      respectSectorGoals: true,
    });
    expect(sectorAware.suggestions.map((s) => s.ticker)).toEqual(["EGIE3"]);
    expect(sectorAware.sectorImpacts.length).toBe(3);

    // With respectSectorGoals=false (2-stage legacy): picks BBAS3 because its individual fill (70%) < EGIE3 (75%)
    const legacy2Stage = computeContributionPlan({
      summary,
      amountBRL: 3000,
      maxAssets: 1,
      respectSectorGoals: false,
    });
    expect(legacy2Stage.suggestions.map((s) => s.ticker)).toEqual(["BBAS3"]);

    // Home widget computeNextRebalanceAssets also prioritizes underweight Energia over over-allocated Bancos
    const homeNext = computeNextRebalanceAssets(summary, 1);
    expect(homeNext.map((a) => a.ticker)).toEqual(["EGIE3"]);
  });

  it("blocks HOLD_ONLY and EXIT_PLANNED assets from buys while preserving real sector exposure and emitting warnings", () => {
    const brStocksOnlyGoal: GoalInput = {
      fixedIncomePct: 0,
      variableIncomePct: 100,
      brazilPct: 100,
      usaPct: 0,
      brStocksPct: 100,
      brFiisPct: 0,
      usStocksPct: 100,
      usReitsPct: 0,
    };

    const assets: AssetInput[] = [
      { id: "a1", ticker: "VALE3", assetClass: "BR_STOCK", sector: "Mineração", currency: "BRL", targetPctInClass: 40, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true, thesisStatus: "HOLD_ONLY" },
      { id: "a2", ticker: "ITUB4", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 30, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true, thesisStatus: "BUY_OK" },
      { id: "a3", ticker: "BBAS3", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 30, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true, thesisStatus: "EXIT_PLANNED" },
    ];
    // Total 100k: Mineração = 10k (deeply underweight vs 40% goal, but VALE3 is HOLD_ONLY), Bancos = 90k (ITUB4 30k + BBAS3 60k)
    const txs: TransactionInput[] = [
      { id: "t1", assetId: "a1", date: "2025-01-01", type: "BUY", quantity: 200, unitPrice: 50, totalAmount: 10_000 },
      { id: "t2", assetId: "a2", date: "2025-01-01", type: "BUY", quantity: 1000, unitPrice: 30, totalAmount: 30_000 },
      { id: "t3", assetId: "a3", date: "2025-01-01", type: "BUY", quantity: 2000, unitPrice: 30, totalAmount: 60_000 },
    ];
    const summary = computePortfolioSummary({
      assets,
      transactions: txs,
      goal: brStocksOnlyGoal,
      sectorGoals: [
        { id: "sg1", assetClass: "BR_STOCK", name: "Mineração", targetPct: 40 },
        { id: "sg2", assetClass: "BR_STOCK", name: "Bancos", targetPct: 60 },
      ],
      quotes: {
        "VALE3.SA": { price: 50, updatedAt: null },
        "ITUB4.SA": { price: 30, updatedAt: null },
        "BBAS3.SA": { price: 30, updatedAt: null },
      },
      usdBrl: 5,
    });

    const plan = computeContributionPlan({
      summary,
      amountBRL: 1500,
      maxAssets: 3,
      respectSectorGoals: true,
    });

    expect(plan.thesisBlockedTickers).toEqual(["BBAS3", "VALE3"]);
    expect(plan.suggestions.map((s) => s.ticker)).toEqual(["ITUB4"]);
    expect(
      plan.sectorWarnings.some(
        (w) =>
          w.sector === "Mineração" && w.reason === "ALL_BLOCKED_UNDERWEIGHT"
      )
    ).toBe(true);

    // Home widget must also skip HOLD_ONLY and EXIT_PLANNED
    const homeNext = computeNextRebalanceAssets(summary, 3);
    expect(homeNext.some((a) => a.ticker === "VALE3" || a.ticker === "BBAS3")).toBe(
      false
    );
  });
});
