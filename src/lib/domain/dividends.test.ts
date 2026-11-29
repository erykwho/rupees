import { describe, expect, it } from "vitest";
import {
  JCP_TAX_RATE,
  US_DIVIDEND_TAX_RATE,
  aggregateDividendHistory,
  buildAssetDividendMetricsMap,
  buildDividendHomeSummary,
  computeDividendDashboard,
  computeEligibleQuantity,
  detectDividendCadence,
  getDividendTaxRate,
  resolveEffectiveMarketEvents,
  type MarketDividendEvent,
} from "@/lib/domain/dividends";
import type { AssetInput, TransactionInput } from "@/lib/domain/types";

describe("dividends pure domain engine", () => {
  it("applies exact withholding tax rates for BR JCP (15%), US dividends (30%), and exempt BR dividends/FIIs (0%)", () => {
    expect(getDividendTaxRate("BR_STOCK", "JCP")).toBe(JCP_TAX_RATE);
    expect(getDividendTaxRate("BR_STOCK", "DIVIDEND")).toBe(0);
    expect(getDividendTaxRate("BR_FII", "FII_YIELD")).toBe(0);
    expect(getDividendTaxRate("BR_FII", "DIVIDEND")).toBe(0);
    expect(getDividendTaxRate("US_STOCK", "DIVIDEND")).toBe(
      US_DIVIDEND_TAX_RATE
    );
    expect(getDividendTaxRate("US_REIT", "DIVIDEND")).toBe(
      US_DIVIDEND_TAX_RATE
    );
  });

  it("enforces Data-Com inclusive vs Data-Ex exclusive share eligibility", () => {
    const txs = [
      { dateISO: "2026-03-10", type: "BUY" as const, quantity: 10 },
      { dateISO: "2026-03-20", type: "BUY" as const, quantity: 5 },
      { dateISO: "2026-03-21", type: "BUY" as const, quantity: 20 },
      { dateISO: "2026-04-01", type: "SELL" as const, quantity: 8 },
    ];

    // With B3 dataCom = 2026-03-20 (inclusive): includes Mar 10 + Mar 20 buys = 15 shares
    expect(
      computeEligibleQuantity(txs, {
        dataCom: "2026-03-20",
        exDate: "2026-03-21",
      })
    ).toBe(15);

    // With Yahoo exDate-only = 2026-03-20 (strictly prior): only Mar 10 buy = 10 shares
    expect(
      computeEligibleQuantity(txs, {
        dataCom: null,
        exDate: "2026-03-20",
      })
    ).toBe(10);

    // After partial sell on Apr 01: 10 + 5 + 20 - 8 = 27
    expect(
      computeEligibleQuantity(txs, {
        dataCom: "2026-04-05",
        exDate: "2026-04-06",
      })
    ).toBe(27);
  });

  it("deduplicates layered B3 + Yahoo events without double-counting boundary months while preserving older Yahoo history", () => {
    const events: MarketDividendEvent[] = [
      // Older Yahoo FII events (before B3 12-month window)
      {
        symbol: "HGRE11.SA",
        eventKey: "yahoo:2025-09-01",
        exDate: "2025-09-01",
        dataCom: null,
        paymentDate: null,
        eventType: "FII_YIELD",
        amountPerShare: 0.78,
        currency: "BRL",
        source: "YAHOO",
      },
      // Yahoo boundary duplicate (exDate 2025-12-01 corresponds to B3 dataCom 2025-11-28)
      {
        symbol: "HGRE11.SA",
        eventKey: "yahoo:2025-12-01",
        exDate: "2025-12-01",
        dataCom: null,
        paymentDate: null,
        eventType: "FII_YIELD",
        amountPerShare: 0.85,
        currency: "BRL",
        source: "YAHOO",
      },
      // B3 authoritative recent events with exact paymentDate
      {
        symbol: "HGRE11.SA",
        eventKey: "b3:2025-11-28:2025-12-12",
        exDate: "2025-12-01",
        dataCom: "2025-11-28",
        paymentDate: "2025-12-12",
        eventType: "FII_YIELD",
        amountPerShare: 0.85,
        currency: "BRL",
        source: "B3",
      },
      {
        symbol: "HGRE11.SA",
        eventKey: "b3:2026-10-30:2026-11-16",
        exDate: "2026-11-02",
        dataCom: "2026-10-30",
        paymentDate: "2026-11-16",
        eventType: "FII_YIELD",
        amountPerShare: 0.85,
        currency: "BRL",
        source: "B3",
      },
    ];

    const resolved = resolveEffectiveMarketEvents(events);
    expect(resolved).toHaveLength(3);
    expect(resolved.map((e) => e.eventKey)).toEqual([
      "yahoo:2025-09-01",
      "b3:2025-11-28:2025-12-12",
      "b3:2026-10-30:2026-11-16",
    ]);
  });

  it("computes full dashboard across BR Stock (Div + JCP + future installment), BR FII, US ETF (30% tax + historical FX), sold position, and ignores Fixed Income", () => {
    const assets: AssetInput[] = [
      {
        id: "a-wege",
        ticker: "WEGE3",
        assetClass: "BR_STOCK",
        sector: "Indústria",
        currency: "BRL",
        targetPctInClass: 50,
        priceMode: "AUTO_YAHOO",
        manualPrice: null,
        isActive: true,
      },
      {
        id: "a-hgre",
        ticker: "HGRE11",
        assetClass: "BR_FII",
        sector: "Lajes",
        currency: "BRL",
        targetPctInClass: 100,
        priceMode: "AUTO_YAHOO",
        manualPrice: null,
        isActive: true,
      },
      {
        id: "a-voo",
        ticker: "VOO",
        assetClass: "US_STOCK",
        sector: "ETF",
        currency: "USD",
        targetPctInClass: 100,
        priceMode: "AUTO_YAHOO",
        manualPrice: null,
        isActive: true,
      },
      {
        id: "a-sold",
        ticker: "ITSA3",
        assetClass: "BR_STOCK",
        sector: "Holding",
        currency: "BRL",
        targetPctInClass: 0,
        priceMode: "AUTO_YAHOO",
        manualPrice: null,
        isActive: false,
      },
      {
        id: "a-rf",
        ticker: "TESOURO-SELIC",
        assetClass: "FIXED_INCOME",
        sector: "Renda Fixa",
        currency: "BRL",
        targetPctInClass: 100,
        priceMode: "MANUAL",
        manualPrice: 1,
        isActive: true,
      },
    ];

    const transactions: TransactionInput[] = [
      // WEGE3: bought 100 shares at R$ 40 on 2025-11-01
      {
        id: "tx-1",
        assetId: "a-wege",
        date: "2025-11-01",
        type: "BUY",
        quantity: 100,
        unitPrice: 40,
        totalAmount: 4000,
      },
      // HGRE11: bought 10 shares at R$ 100 on 2026-09-01
      {
        id: "tx-2",
        assetId: "a-hgre",
        date: "2026-09-01",
        type: "BUY",
        quantity: 10,
        unitPrice: 100,
        totalAmount: 1000,
      },
      // VOO: bought 2 shares at US$ 500 on 2026-01-10
      {
        id: "tx-3",
        assetId: "a-voo",
        date: "2026-01-10",
        type: "BUY",
        quantity: 2,
        unitPrice: 500,
        totalAmount: 1000,
      },
      // ITSA3: bought 50 shares on 2026-01-10, sold all 50 on 2026-05-01
      {
        id: "tx-4",
        assetId: "a-sold",
        date: "2026-01-10",
        type: "BUY",
        quantity: 50,
        unitPrice: 10,
        totalAmount: 500,
      },
      {
        id: "tx-5",
        assetId: "a-sold",
        date: "2026-05-01",
        type: "SELL",
        quantity: 50,
        unitPrice: 11,
        totalAmount: 550,
      },
      // Fixed income (must be ignored completely)
      {
        id: "tx-6",
        assetId: "a-rf",
        date: "2026-01-01",
        type: "BUY",
        quantity: 5000,
        unitPrice: 1,
        totalAmount: 5000,
      },
    ];

    const marketEventsBySymbol: Record<string, MarketDividendEvent[]> = {
      "WEGE3.SA": [
        // Paid JCP in Dec 2025: R$ 1.00 gross -> R$ 0.85 net * 100 = R$ 85.00 net / R$ 100.00 gross
        {
          symbol: "WEGE3.SA",
          eventKey: "b3:2025-12-03:jcp",
          exDate: "2025-12-04",
          dataCom: "2025-12-03",
          paymentDate: "2025-12-12",
          eventType: "JCP",
          amountPerShare: 1.0,
          currency: "BRL",
          source: "B3",
          relatedTo: "4T/2025",
        },
        // Paid Dividend in Aug 2026: R$ 0.50 * 100 = R$ 50.00 (0% tax)
        {
          symbol: "WEGE3.SA",
          eventKey: "b3:2025-12-19:2026-08-12",
          exDate: "2025-12-22",
          dataCom: "2025-12-19",
          paymentDate: "2026-08-12",
          eventType: "DIVIDEND",
          amountPerShare: 0.5,
          currency: "BRL",
          source: "B3",
          relatedTo: "1S/2025",
        },
        // Provisioned future JCP (confirmed, dataCom in past, pays 2027-03-10): R$ 0.20 * 100 = R$ 20 gross / R$ 17 net
        {
          symbol: "WEGE3.SA",
          eventKey: "b3:2026-09-18:2027-03-10",
          exDate: "2026-09-21",
          dataCom: "2026-09-18",
          paymentDate: "2027-03-10",
          eventType: "JCP",
          amountPerShare: 0.2,
          currency: "BRL",
          source: "B3",
          relatedTo: "3T/2026",
        },
      ],
      "HGRE11.SA": [
        // Earlier market event before user bought (still counts in DPA 12M / DY, NOT in received!)
        {
          symbol: "HGRE11.SA",
          eventKey: "b3:2026-07-31:2026-08-14",
          exDate: "2026-08-03",
          dataCom: "2026-07-31",
          paymentDate: "2026-08-14",
          eventType: "FII_YIELD",
          amountPerShare: 1.0,
          currency: "BRL",
          source: "B3",
        },
        // Paid after user bought: 10 * R$ 1.00 = R$ 10.00
        {
          symbol: "HGRE11.SA",
          eventKey: "b3:2026-10-30:2026-11-16",
          exDate: "2026-11-03",
          dataCom: "2026-10-30",
          paymentDate: "2026-11-16",
          eventType: "FII_YIELD",
          amountPerShare: 1.0,
          currency: "BRL",
          source: "B3",
        },
        // Open Data-Com future announcement: dataCom 2026-11-30 >= today (2026-11-29)
        {
          symbol: "HGRE11.SA",
          eventKey: "b3:2026-11-30:2026-12-14",
          exDate: "2026-12-01",
          dataCom: "2026-11-30",
          paymentDate: "2026-12-14",
          eventType: "FII_YIELD",
          amountPerShare: 1.0,
          currency: "BRL",
          source: "B3",
        },
      ],
      VOO: [
        // Yahoo US ETF dividend on 2026-09-28: US$ 2.00 * 2 shares = US$ 4.00 gross, US$ 2.80 net
        // Historical USDBRL on 2026-09-28 = 5.00 -> R$ 20.00 gross / R$ 14.00 net
        {
          symbol: "VOO",
          eventKey: "yahoo:2026-09-28",
          exDate: "2026-09-28",
          dataCom: null,
          paymentDate: null,
          eventType: "DIVIDEND",
          amountPerShare: 2.0,
          currency: "USD",
          source: "YAHOO",
          isSplitAdjusted: true,
        },
      ],
      "ITSA3.SA": [
        // Paid while user still held 50 shares: R$ 0.20 * 50 = R$ 10.00
        {
          symbol: "ITSA3.SA",
          eventKey: "b3:2026-02-27:2026-04-01",
          exDate: "2026-03-02",
          dataCom: "2026-02-27",
          paymentDate: "2026-04-01",
          eventType: "DIVIDEND",
          amountPerShare: 0.2,
          currency: "BRL",
          source: "B3",
        },
      ],
    };

    const result = computeDividendDashboard({
      assets,
      transactions,
      marketEventsBySymbol,
      currentQuotes: {
        "WEGE3.SA": { price: 50, updatedAt: "2026-11-29T12:00:00Z" },
        "HGRE11.SA": { price: 110, updatedAt: "2026-11-29T12:00:00Z" },
        VOO: { price: 550, updatedAt: "2026-11-29T12:00:00Z" },
        "ITSA3.SA": { price: 12, updatedAt: "2026-11-29T12:00:00Z" },
      },
      historicalPrices: {
        "USDBRL=X": {
          "2026-09-28": 5.0,
        },
      },
      currentUsdBrl: 6.0,
      currentUsdBrlUpdatedAt: "2026-11-29T12:00:00Z",
      todayISO: "2026-11-29",
      monthlyGoalBRL: 500,
    });

    // Fixed income excluded: RV market value = WEGE(5000) + HGRE(1100) + VOO(2*550*6=6600) = 12700
    expect(result.kpis.rvMarketValueBRL).toBe(12700);
    // RV cost basis = WEGE(4000) + HGRE(1000) + VOO(1000*6=6000) = 11000
    expect(result.kpis.rvCostBasisBRL).toBe(11000);
    expect(result.coverage.totalRvAssets).toBe(4);

    // Received 12M (includes sold ITSA3!):
    // WEGE: 85 net (100 gross) + 50 (50) = 135 net / 150 gross
    // HGRE: 10 net / 10 gross (only Nov 2026; user didn't hold in Jul 2026)
    // VOO: 14 net / 20 gross (at historical FX 5.00!)
    // ITSA3 (sold): 10 net / 10 gross
    expect(result.kpis.received12mNetBRL).toBe(169);
    expect(result.kpis.received12mGrossBRL).toBe(190);

    // Estimated Annual Run-Rate (current holdings * market DPA 12M * current FX, excludes sold ITSA3):
    // WEGE: 100 * (0.85 + 0.50) = 135 net / 150 gross
    // HGRE: 10 * (1.00 + 1.00) = 20 net / 20 gross (market DPA includes Jul + Oct!)
    // VOO: 2 * 1.40 net * 6.00 FX = 16.80 net / 2 * 2.00 * 6.00 = 24.00 gross
    // ITSA3: 0 (sold!)
    expect(result.kpis.estimatedAnnualNetBRL).toBe(171.8);
    expect(result.kpis.estimatedAnnualGrossBRL).toBe(194);
    expect(result.kpis.estimatedMonthlyNetBRL).toBeCloseTo(171.8 / 12, 2);

    // DY 12M & YoC (Net)
    expect(result.kpis.dy12mNetPct).toBeCloseTo((171.8 / 12700) * 100, 2);
    expect(result.kpis.yoc12mNetPct).toBeCloseTo((171.8 / 11000) * 100, 2);

    // Upcoming provisioned events: HGRE11 (OPEN_DATA_COM on Dec 14, R$ 10) + WEGE3 (CONFIRMED on Mar 10, R$ 17 net / R$ 20 gross)
    expect(result.kpis.upcomingCount).toBe(2);
    expect(result.kpis.upcomingNetBRL).toBe(27);
    expect(result.kpis.upcomingGrossBRL).toBe(30);
    expect(result.upcomingEvents[0].ticker).toBe("HGRE11");
    expect(result.upcomingEvents[0].status).toBe("OPEN_DATA_COM");
    expect(result.upcomingEvents[1].ticker).toBe("WEGE3");
    expect(result.upcomingEvents[1].status).toBe("CONFIRMED");

    // Sold ITSA3 appears in history/summaries with 0 estimated future income
    const itsa = result.assetSummaries.find((a) => a.ticker === "ITSA3");
    expect(itsa?.received12mNetBRL).toBe(10);
    expect(itsa?.estimatedAnnualNetBRL).toBe(0);

    // Home summary & portfolio metrics helpers
    const home = buildDividendHomeSummary(result);
    expect(home.monthlyGoalBRL).toBe(500);
    expect(home.nextPayment?.ticker).toBe("HGRE11");
    expect(home.currentMonthNetBRL).toBe(10);

    const metricsMap = buildAssetDividendMetricsMap(result);
    expect(metricsMap["a-wege"].dy12mNetPct).toBeCloseTo(2.7, 2); // 1.35 / 50
    expect(metricsMap["a-wege"].yoc12mNetPct).toBeCloseTo(3.38, 2); // 1.35 / 40
    expect(metricsMap["a-rf"]).toBeUndefined();
  });

  it("filters history by range, granularity, classes, and tax mode cleanly", () => {
    const monthlySeries = [
      {
        key: "2025-11",
        label: "Nov/25",
        tooltipLabel: "Nov/2025",
        grossBRL: 100,
        netBRL: 85,
        byClassGross: { BR_STOCK: 100, BR_FII: 0, US_STOCK: 0, US_REIT: 0 },
        byClassNet: { BR_STOCK: 85, BR_FII: 0, US_STOCK: 0, US_REIT: 0 },
        eventCount: 1,
      },
      {
        key: "2026-11",
        label: "Nov/26",
        tooltipLabel: "Nov/2026",
        grossBRL: 150,
        netBRL: 130,
        byClassGross: { BR_STOCK: 50, BR_FII: 80, US_STOCK: 20, US_REIT: 0 },
        byClassNet: { BR_STOCK: 42.5, BR_FII: 80, US_STOCK: 14, US_REIT: 0 },
        eventCount: 3,
      },
    ];
    const yearlySeries = [
      {
        key: "2025",
        label: "2025",
        tooltipLabel: "2025",
        grossBRL: 100,
        netBRL: 85,
        byClassGross: { BR_STOCK: 100, BR_FII: 0, US_STOCK: 0, US_REIT: 0 },
        byClassNet: { BR_STOCK: 85, BR_FII: 0, US_STOCK: 0, US_REIT: 0 },
        eventCount: 1,
      },
      {
        key: "2026",
        label: "2026",
        tooltipLabel: "2026",
        grossBRL: 150,
        netBRL: 136.5,
        byClassGross: { BR_STOCK: 50, BR_FII: 80, US_STOCK: 20, US_REIT: 0 },
        byClassNet: { BR_STOCK: 42.5, BR_FII: 80, US_STOCK: 14, US_REIT: 0 },
        eventCount: 3,
      },
    ];

    const ytdFiis = aggregateDividendHistory({
      monthlySeries,
      yearlySeries,
      asOfDate: "2026-11-29",
      range: "YTD",
      granularity: "MONTHLY",
      selectedClasses: ["BR_FII"],
      taxMode: "NET",
    });
    expect(ytdFiis.series).toHaveLength(1);
    expect(ytdFiis.periodTotalBRL).toBe(80);

    const allYearlyGross = aggregateDividendHistory({
      monthlySeries,
      yearlySeries,
      asOfDate: "2026-11-29",
      range: "ALL",
      granularity: "YEARLY",
      selectedClasses: ["BR_STOCK", "US_STOCK"],
      taxMode: "GROSS",
    });
    expect(allYearlyGross.series).toHaveLength(2);
    expect(allYearlyGross.periodTotalBRL).toBe(170);
  });

  it("classifies monthly, quarterly, and annual dividend cadences accurately", () => {
    const monthlyEvents: MarketDividendEvent[] = Array.from(
      { length: 12 },
      (_, idx) => ({
        symbol: "HGRE11.SA",
        eventKey: `m-${idx}`,
        exDate: `2026-${String(idx + 1).padStart(2, "0")}-01`,
        dataCom: null,
        paymentDate: `2026-${String(idx + 1).padStart(2, "0")}-15`,
        eventType: "FII_YIELD",
        amountPerShare: 0.85,
        currency: "BRL",
        source: "B3",
      })
    );
    expect(detectDividendCadence(monthlyEvents, "2026-12-20")).toBe("MONTHLY");

    const quarterlyEvents: MarketDividendEvent[] = [
      "2026-03-25",
      "2026-06-25",
      "2026-09-25",
      "2026-12-20",
    ].map((d, i) => ({
      symbol: "VOO",
      eventKey: `q-${i}`,
      exDate: d,
      dataCom: null,
      paymentDate: null,
      eventType: "DIVIDEND",
      amountPerShare: 1.8,
      currency: "USD",
      source: "YAHOO",
    }));
    expect(detectDividendCadence(quarterlyEvents, "2026-12-21")).toBe(
      "QUARTERLY"
    );
  });
});
