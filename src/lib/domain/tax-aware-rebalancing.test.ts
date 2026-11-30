import { describe, expect, it } from "vitest";
import { computePortfolioSummary } from "./calculations";
import {
  BR_STOCK_MONTHLY_EXEMPTION_BRL,
  buildPortfolioTaxContext,
  computeTaxAwareRebalancePlan,
} from "./tax-aware-rebalancing";
import type {
  AssetInput,
  GoalInput,
  SectorGoalInput,
  TransactionInput,
} from "./types";

const STANDARD_GOAL: GoalInput = {
  fixedIncomePct: 40,
  variableIncomePct: 60,
  brazilPct: 50,
  usaPct: 50,
  brStocksPct: 60,
  brFiisPct: 40,
  usStocksPct: 100,
  usReitsPct: 0,
  rebalanceAbsBandPp: 5,
  rebalanceRelBandPct: 25,
};
// Derived targets: FIXED_INCOME 40% (35-45), BR_STOCK 18% (13.5-22.5), BR_FII 12% (9-15), US_STOCK 30% (25-35)

describe("tax-aware-rebalancing", () => {
  it("computes remaining monthly BR_STOCK R$ 20k exemption strictly from current-month SELL transactions", () => {
    const assets: AssetInput[] = [
      { id: "br1", ticker: "ITUB4", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "fii1", ticker: "HGLG11", assetClass: "BR_FII", sector: "Log", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "fi1", ticker: "CDB", assetClass: "FIXED_INCOME", sector: "RF", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
    ];
    const txs: TransactionInput[] = [
      { id: "t1", assetId: "br1", date: "2026-10-15", type: "SELL", quantity: 100, unitPrice: 30, totalAmount: 3000 }, // previous month -> ignored
      { id: "t2", assetId: "br1", date: "2026-11-05", type: "SELL", quantity: 200, unitPrice: 35, totalAmount: 7000 }, // current month -> counts
      { id: "t3", assetId: "fii1", date: "2026-11-10", type: "SELL", quantity: 50, unitPrice: 150, totalAmount: 7500 }, // FII -> does not count toward BR_STOCK 20k
      { id: "t4", assetId: "fi1", date: "2024-06-01", type: "BUY", quantity: 10000, unitPrice: 1, totalAmount: 10000 },
    ];

    const ctx = buildPortfolioTaxContext({
      assets,
      transactions: txs,
      asOfDate: "2026-11-29",
    });

    expect(ctx.referenceMonthISO).toBe("2026-11");
    expect(ctx.brStockMonthlySoldBRL).toBe(7000);
    expect(ctx.brStockExemptionRemainingBRL).toBe(
      BR_STOCK_MONTHLY_EXEMPTION_BRL - 7000
    );
    expect(ctx.fixedIncomeFirstBuyDateByAssetId["fi1"]).toBe("2024-06-01");
  });

  it("skips sells when new cash dilution already brings an OVER_BAND class back inside the tolerance band", () => {
    const assets: AssetInput[] = [
      { id: "fi", ticker: "TESOURO", assetClass: "FIXED_INCOME", sector: "RF", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "br", ticker: "ITUB4", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "fii", ticker: "HGLG11", assetClass: "BR_FII", sector: "Log", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "us", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];
    // Total 100k: BR_STOCK = 24k (24% vs 22.5% upper band). Adding 10k new cash dilutes BR_STOCK to 24/110 = 21.8% (inside band!)
    const txs: TransactionInput[] = [
      { id: "t1", assetId: "fi", date: "2024-01-01", type: "BUY", quantity: 36_000, unitPrice: 1, totalAmount: 36_000 },
      { id: "t2", assetId: "br", date: "2024-01-01", type: "BUY", quantity: 800, unitPrice: 20, totalAmount: 16_000 },
      { id: "t3", assetId: "fii", date: "2024-01-01", type: "BUY", quantity: 100, unitPrice: 120, totalAmount: 12_000 },
      { id: "t4", assetId: "us", date: "2024-01-01", type: "BUY", quantity: 56, unitPrice: 100, totalAmount: 5_600 },
    ];
    const summary = computePortfolioSummary({
      assets,
      transactions: txs,
      goal: STANDARD_GOAL,
      quotes: {
        "ITUB4.SA": { price: 30, updatedAt: null }, // 24k
        "HGLG11.SA": { price: 120, updatedAt: null }, // 12k
        VOO: { price: 100, updatedAt: null }, // 28k at usdBrl=5
      },
      usdBrl: 5,
    });
    const taxContext = buildPortfolioTaxContext({
      assets,
      transactions: txs,
      asOfDate: "2026-11-29",
    });

    const plan = computeTaxAwareRebalancePlan({
      summary,
      taxContext,
      newCashBRL: 10_000,
      targetMode: "BAND_EDGE",
    });

    expect(plan.sellSuggestions).toHaveLength(0);
    expect(plan.totalGrossSellBRL).toBe(0);
    expect(plan.totalEstimatedTaxBRL).toBe(0);
    expect(plan.totalBoughtBRL).toBeCloseTo(10_000, 1);
  });

  it("caps BR_STOCK sells to remaining R$ 20k exemption (IR=0) and models the 15% cliff when cap is disabled", () => {
    const assets: AssetInput[] = [
      { id: "fi", ticker: "TESOURO", assetClass: "FIXED_INCOME", sector: "RF", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "br", ticker: "WEGE3", assetClass: "BR_STOCK", sector: "Ind", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "fii", ticker: "HGLG11", assetClass: "BR_FII", sector: "Log", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "us", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];
    // Total 200k: WEGE3 = 70k (35% vs 22.5% upper band -> excess 25k > R$ 20k!) with 50% gain ratio (bought at 25, now 50)
    const txs: TransactionInput[] = [
      { id: "t1", assetId: "fi", date: "2024-01-01", type: "BUY", quantity: 60_000, unitPrice: 1, totalAmount: 60_000 },
      { id: "t2", assetId: "br", date: "2024-01-01", type: "BUY", quantity: 1400, unitPrice: 25, totalAmount: 35_000 },
      { id: "t3", assetId: "fii", date: "2024-01-01", type: "BUY", quantity: 200, unitPrice: 100, totalAmount: 20_000 },
      { id: "t4", assetId: "us", date: "2024-01-01", type: "BUY", quantity: 100, unitPrice: 100, totalAmount: 10_000 },
    ];
    const summary = computePortfolioSummary({
      assets,
      transactions: txs,
      goal: STANDARD_GOAL,
      quotes: {
        "WEGE3.SA": { price: 50, updatedAt: null }, // 70k
        "HGLG11.SA": { price: 100, updatedAt: null }, // 20k
        VOO: { price: 100, updatedAt: null }, // 50k at usdBrl=5
      },
      usdBrl: 5,
    });
    const taxContext = buildPortfolioTaxContext({
      assets,
      transactions: txs,
      asOfDate: "2026-11-29",
    });

    // Respecting 20k exemption -> capped at R$ 20,000, IR = R$ 0
    const capped = computeTaxAwareRebalancePlan({
      summary,
      taxContext,
      newCashBRL: 0,
      targetMode: "BAND_EDGE",
      respectBr20kExemption: true,
    });
    expect(capped.brStockPlannedSellBRL).toBeLessThanOrEqual(20_000);
    expect(capped.brStockPlannedSellBRL).toBe(20_000);
    expect(capped.totalEstimatedTaxBRL).toBe(0);
    expect(capped.brStockExemptionBreached).toBe(false);
    expect(capped.sellSuggestions[0].taxReason).toBe("EXEMPT_BR_STOCK_20K");
    expect(capped.warnings.some((w) => w.code === "BR_20K_CAPPED")).toBe(true);
    // Zero round-trip: WEGE3 and BR_STOCK are never suggested for buys
    expect(capped.buySuggestions.some((b) => b.assetClass === "BR_STOCK")).toBe(
      false
    );
    expect(capped.totalDriftAfterPp).toBeLessThan(capped.totalDriftBeforePp);

    // Disabling 20k cap -> sells full R$ 25,000 excess -> cliff triggers 15% tax on ALL R$ 12,500 gain = R$ 1,875
    const uncapped = computeTaxAwareRebalancePlan({
      summary,
      taxContext,
      newCashBRL: 0,
      targetMode: "BAND_EDGE",
      respectBr20kExemption: false,
    });
    expect(uncapped.brStockPlannedSellBRL).toBe(25_000);
    expect(uncapped.brStockExemptionBreached).toBe(true);
    expect(uncapped.totalEstimatedTaxBRL).toBeCloseTo(1875, 2);
    expect(uncapped.sellSuggestions[0].taxReason).toBe("TAXABLE_BR_STOCK");
    expect(uncapped.warnings.some((w) => w.code === "BR_20K_BREACHED")).toBe(
      true
    );
  });

  it("prioritizes Tax-Loss Harvesting and lowest effective tax drag on taxable US positions, and enforces zeroTaxOnly", () => {
    const assets: AssetInput[] = [
      { id: "fi", ticker: "TESOURO", assetClass: "FIXED_INCOME", sector: "RF", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "us-loss", ticker: "INTC", assetClass: "US_STOCK", sector: "Tech", currency: "USD", targetPctInClass: 30, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "us-low", ticker: "MSFT", assetClass: "US_STOCK", sector: "Tech", currency: "USD", targetPctInClass: 35, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "us-high", ticker: "NVDA", assetClass: "US_STOCK", sector: "Tech", currency: "USD", targetPctInClass: 35, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "br", ticker: "ITUB4", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "fii", ticker: "HGLG11", assetClass: "BR_FII", sector: "Log", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];
    // Total 100k: US_STOCK = 48k (48% vs 35% upper band -> excess 13k)
    // INTC: 14k value (cost 18k -> LOSS, target 9k -> passA excess 5k)
    // MSFT: 17k value (cost 15.45k -> +10% gain, target 10.5k -> passA excess 6.5k)
    // NVDA: 17k value (cost 5.67k -> +200% gain, target 10.5k -> passA excess 6.5k)
    const txs: TransactionInput[] = [
      { id: "t1", assetId: "fi", date: "2024-01-01", type: "BUY", quantity: 30_000, unitPrice: 1, totalAmount: 30_000 },
      { id: "t2", assetId: "br", date: "2024-01-01", type: "BUY", quantity: 400, unitPrice: 30, totalAmount: 12_000 },
      { id: "t3", assetId: "fii", date: "2024-01-01", type: "BUY", quantity: 100, unitPrice: 100, totalAmount: 10_000 },
      { id: "t4", assetId: "us-loss", date: "2024-01-01", type: "BUY", quantity: 140, unitPrice: 25.7143, totalAmount: 3600 },
      { id: "t5", assetId: "us-low", date: "2024-01-01", type: "BUY", quantity: 17, unitPrice: 181.8182, totalAmount: 3090.91 },
      { id: "t6", assetId: "us-high", date: "2024-01-01", type: "BUY", quantity: 17, unitPrice: 66.6667, totalAmount: 1133.33 },
    ];
    const summary = computePortfolioSummary({
      assets,
      transactions: txs,
      goal: STANDARD_GOAL,
      quotes: {
        "ITUB4.SA": { price: 30, updatedAt: null },
        "HGLG11.SA": { price: 100, updatedAt: null },
        INTC: { price: 20, updatedAt: null }, // 2800 USD = 14k BRL
        MSFT: { price: 200, updatedAt: null }, // 3400 USD = 17k BRL
        NVDA: { price: 200, updatedAt: null }, // 3400 USD = 17k BRL
      },
      usdBrl: 5,
    });
    const taxContext = buildPortfolioTaxContext({
      assets,
      transactions: txs,
      asOfDate: "2026-11-29",
    });

    // Taxable allowed: sells INTC first (loss harvest), then MSFT (+10% gain), then only remaining 1.5k from NVDA (+200% gain)
    const plan = computeTaxAwareRebalancePlan({
      summary,
      taxContext,
      newCashBRL: 0,
      targetMode: "BAND_EDGE",
      zeroTaxOnly: false,
    });
    const intcSell = plan.sellSuggestions.find((s) => s.ticker === "INTC");
    const msftSell = plan.sellSuggestions.find((s) => s.ticker === "MSFT");
    const nvdaSell = plan.sellSuggestions.find((s) => s.ticker === "NVDA");

    expect(intcSell).toBeDefined();
    expect(intcSell?.estimatedTaxBRL).toBe(0);
    expect(intcSell?.taxLossHarvestedBRL).toBeGreaterThan(0);
    expect(msftSell?.grossSellBRL).toBeGreaterThan(nvdaSell?.grossSellBRL ?? 0);

    // Strict Zero-IR mode: ONLY sells loss-making INTC -> totalEstimatedTaxBRL strictly 0!
    const zeroTax = computeTaxAwareRebalancePlan({
      summary,
      taxContext,
      newCashBRL: 0,
      targetMode: "BAND_EDGE",
      zeroTaxOnly: true,
    });
    expect(zeroTax.totalEstimatedTaxBRL).toBe(0);
    expect(zeroTax.sellSuggestions.map((s) => s.ticker)).toEqual(["INTC"]);
    expect(
      zeroTax.warnings.some((w) => w.code === "ZERO_TAX_LIMIT_REACHED")
    ).toBe(true);
  });

  it("liquidates EXIT_PLANNED holdings first even when parent class is within band and reinvests respecting SectorGoals", () => {
    const assets: AssetInput[] = [
      { id: "fi", ticker: "TESOURO", assetClass: "FIXED_INCOME", sector: "RF", currency: "BRL", targetPctInClass: 100, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "br-exit", ticker: "VALE3", assetClass: "BR_STOCK", sector: "Mineração", currency: "BRL", targetPctInClass: 30, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true, thesisStatus: "EXIT_PLANNED" },
      { id: "br-bank", ticker: "ITUB4", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 40, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "br-eng", ticker: "EGIE3", assetClass: "BR_STOCK", sector: "Energia", currency: "BRL", targetPctInClass: 30, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "fii", ticker: "HGLG11", assetClass: "BR_FII", sector: "Log", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "us", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];
    const sectorGoals: SectorGoalInput[] = [
      { id: "sg1", assetClass: "BR_STOCK", name: "Bancos", targetPct: 40 },
      { id: "sg2", assetClass: "BR_STOCK", name: "Energia", targetPct: 60 },
    ];
    // Total 100k: all classes exactly on target (BR_STOCK = 18k: VALE3 6k, ITUB4 10k, EGIE3 2k)
    const txs: TransactionInput[] = [
      { id: "t1", assetId: "fi", date: "2024-01-01", type: "BUY", quantity: 40_000, unitPrice: 1, totalAmount: 40_000 },
      { id: "t2", assetId: "br-exit", date: "2024-01-01", type: "BUY", quantity: 100, unitPrice: 50, totalAmount: 5_000 },
      { id: "t3", assetId: "br-bank", date: "2024-01-01", type: "BUY", quantity: 250, unitPrice: 40, totalAmount: 10_000 },
      { id: "t4", assetId: "br-eng", date: "2024-01-01", type: "BUY", quantity: 50, unitPrice: 40, totalAmount: 2_000 },
      { id: "t5", assetId: "fii", date: "2024-01-01", type: "BUY", quantity: 120, unitPrice: 100, totalAmount: 12_000 },
      { id: "t6", assetId: "us", date: "2024-01-01", type: "BUY", quantity: 60, unitPrice: 100, totalAmount: 6_000 },
    ];
    const summary = computePortfolioSummary({
      assets,
      transactions: txs,
      goal: STANDARD_GOAL,
      sectorGoals,
      quotes: {
        "VALE3.SA": { price: 60, updatedAt: null }, // 6k
        "ITUB4.SA": { price: 40, updatedAt: null }, // 10k (Bancos overweight inside BR_STOCK)
        "EGIE3.SA": { price: 40, updatedAt: null }, // 2k (Energia deeply underweight)
        "HGLG11.SA": { price: 100, updatedAt: null },
        VOO: { price: 100, updatedAt: null },
      },
      usdBrl: 5,
    });
    const taxContext = buildPortfolioTaxContext({
      assets,
      transactions: txs,
      asOfDate: "2026-11-29",
    });

    const plan = computeTaxAwareRebalancePlan({
      summary,
      taxContext,
      newCashBRL: 0,
      includeExitPlannedSells: true,
      respectSectorGoals: true,
    });

    // Sells VALE3 completely tax-free (<= 20k) and rotates into underweight Energia (EGIE3), never repurchasing VALE3
    expect(plan.sellSuggestions.map((s) => s.ticker)).toEqual(["VALE3"]);
    expect(plan.sellSuggestions[0].grossSellBRL).toBe(6000);
    expect(plan.totalEstimatedTaxBRL).toBe(0);
    expect(plan.buySuggestions.some((b) => b.ticker === "VALE3")).toBe(false);
    expect(plan.buySuggestions[0].ticker).toBe("EGIE3");
  });

  it("excludes Fixed Income sells by default and applies taxExempt / regressive IR when enabled, never touching EMERGENCY_RESERVE", () => {
    const assets: AssetInput[] = [
      { id: "fi-lci", ticker: "LCI-2027", assetClass: "FIXED_INCOME", sector: "RF", currency: "BRL", targetPctInClass: 50, priceMode: "MANUAL", manualPrice: 1, isActive: true, taxExempt: true, maturityDate: "2027-06-01" },
      { id: "fi-cdb", ticker: "CDB-LIQ", assetClass: "FIXED_INCOME", sector: "RF", currency: "BRL", targetPctInClass: 50, priceMode: "MANUAL", manualPrice: 1, isActive: true, taxExempt: false },
      { id: "res", ticker: "RESERVA", assetClass: "EMERGENCY_RESERVE", sector: "Reserva", currency: "BRL", targetPctInClass: 0, priceMode: "MANUAL", manualPrice: 1, isActive: true },
      { id: "br", ticker: "ITUB4", assetClass: "BR_STOCK", sector: "Bancos", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "fii", ticker: "HGLG11", assetClass: "BR_FII", sector: "Log", currency: "BRL", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
      { id: "us", ticker: "VOO", assetClass: "US_STOCK", sector: "Index", currency: "USD", targetPctInClass: 100, priceMode: "AUTO_YAHOO", manualPrice: null, isActive: true },
    ];
    // Total invested 100k: FIXED_INCOME = 60k (60% vs 45% upper band -> excess 15k)
    // Both LCI and CDB have 25k cost and 30k accrued value (+5k yield): passA excess is 10k each
    const txs: TransactionInput[] = [
      { id: "t1", assetId: "fi-lci", date: "2025-01-01", type: "BUY", quantity: 25_000, unitPrice: 1, totalAmount: 25_000 },
      { id: "t2", assetId: "fi-cdb", date: "2026-09-01", type: "BUY", quantity: 25_000, unitPrice: 1, totalAmount: 25_000 }, // <180d -> 22.5% IR
      { id: "tr", assetId: "res", date: "2024-01-01", type: "BUY", quantity: 50_000, unitPrice: 1, totalAmount: 50_000 },
      { id: "t3", assetId: "br", date: "2024-01-01", type: "BUY", quantity: 400, unitPrice: 30, totalAmount: 12_000 },
      { id: "t4", assetId: "fii", date: "2024-01-01", type: "BUY", quantity: 80, unitPrice: 100, totalAmount: 8_000 },
      { id: "t5", assetId: "us", date: "2024-01-01", type: "BUY", quantity: 40, unitPrice: 100, totalAmount: 4_000 },
    ];
    const summary = computePortfolioSummary({
      assets,
      transactions: txs,
      goal: STANDARD_GOAL,
      quotes: {
        "ITUB4.SA": { price: 30, updatedAt: null },
        "HGLG11.SA": { price: 100, updatedAt: null },
        VOO: { price: 100, updatedAt: null },
      },
      usdBrl: 5,
      estimatedFixedIncomeValues: {
        "fi-lci": 30_000,
        "fi-cdb": 30_000,
      },
    });
    const taxContext = buildPortfolioTaxContext({
      assets,
      transactions: txs,
      asOfDate: "2026-11-29",
    });

    // Default: Fixed Income excluded with info warning
    const defaultPlan = computeTaxAwareRebalancePlan({
      summary,
      taxContext,
      newCashBRL: 0,
    });
    expect(defaultPlan.sellSuggestions).toHaveLength(0);
    expect(
      defaultPlan.warnings.some((w) => w.code === "FIXED_INCOME_EXCLUDED")
    ).toBe(true);

    // Enabled: sells taxExempt LCI first (10k, IR=0) then CDB for remaining 5k (22.5% regressive IR on 1/6 gain = 187.50), never touching RESERVA
    const fiEnabled = computeTaxAwareRebalancePlan({
      summary,
      taxContext,
      newCashBRL: 0,
      includeFixedIncomeSells: true,
    });
    expect(fiEnabled.sellSuggestions.some((s) => s.ticker === "RESERVA")).toBe(
      false
    );
    const lciSell = fiEnabled.sellSuggestions.find(
      (s) => s.ticker === "LCI-2027"
    );
    const cdbSell = fiEnabled.sellSuggestions.find(
      (s) => s.ticker === "CDB-LIQ"
    );
    expect(lciSell).toMatchObject({
      grossSellBRL: 10_000,
      taxReason: "TAX_EXEMPT_FI",
      hasFutureMaturity: true,
      estimatedTaxBRL: 0,
    });
    expect(cdbSell).toMatchObject({
      grossSellBRL: 5_000,
      taxReason: "TAXABLE_FI_REGRESSIVE",
      hasFutureMaturity: false,
    });
    expect(cdbSell?.estimatedTaxBRL).toBeCloseTo(187.5, 2);
  });

  it("handles missing or partial taxContext defensively without throwing", () => {
    const assets: AssetInput[] = [
      {
        id: "st1",
        ticker: "WEGE3",
        assetClass: "BR_STOCK",
        sector: "Industria",
        currency: "BRL",
        targetPctInClass: 100,
        priceMode: "AUTO_YAHOO",
        manualPrice: null,
        isActive: true,
      },
      {
        id: "fi1",
        ticker: "TESOURO",
        assetClass: "FIXED_INCOME",
        sector: "RF",
        currency: "BRL",
        targetPctInClass: 100,
        priceMode: "MANUAL",
        manualPrice: 1,
        isActive: true,
      },
    ];
    const txs: TransactionInput[] = [
      {
        id: "t1",
        assetId: "st1",
        date: "2025-01-10",
        type: "BUY",
        quantity: 2000,
        unitPrice: 30,
        totalAmount: 60_000,
      },
      {
        id: "t2",
        assetId: "fi1",
        date: "2025-01-10",
        type: "BUY",
        quantity: 20_000,
        unitPrice: 1,
        totalAmount: 20_000,
      },
    ];
    const summary = computePortfolioSummary({
      assets,
      transactions: txs,
      goal: {
        ...STANDARD_GOAL,
        fixedIncomePct: 50,
        variableIncomePct: 50,
        brazilPct: 100,
        usaPct: 0,
        brStocksPct: 100,
        brFiisPct: 0,
      },
      quotes: { "WEGE3.SA": { price: 40, updatedAt: null } },
      usdBrl: 5,
    });

    const planWithMissingCtx = computeTaxAwareRebalancePlan({
      summary,
      taxContext: undefined,
      newCashBRL: 0,
    });

    expect(planWithMissingCtx.brStockMonthlySoldBeforeBRL).toBe(0);
    expect(planWithMissingCtx.sellSuggestions.length).toBeGreaterThan(0);
    expect(planWithMissingCtx.totalEstimatedTaxBRL).toBe(0);
  });
});
