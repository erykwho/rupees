import { describe, expect, it } from "vitest";
import {
  classifyB3DividendLabel,
  matchesB3IsinForTicker,
  matchesB3TypeStockForTicker,
  parseB3CashHistoryDividends,
  parseB3SupplementDividends,
  parseBrDateToISO,
  parseBrDecimal,
} from "@/lib/dividends-providers";

describe("dividends-providers B3 parsing and filtering", () => {
  it("parses Brazilian dates and decimals safely while rejecting invalid inputs", () => {
    expect(parseBrDateToISO("16/11/2026")).toBe("2026-11-16");
    expect(parseBrDateToISO("2026-08-31T00:00:00")).toBe("2026-08-31");
    expect(parseBrDateToISO("31/02/2026")).toBeNull();
    expect(parseBrDateToISO("")).toBeNull();

    expect(parseBrDecimal("0,11000000000")).toBeCloseTo(0.11, 8);
    expect(parseBrDecimal("1.234,56")).toBeCloseTo(1234.56, 2);
    expect(parseBrDecimal("0,00")).toBeNull();
    expect(parseBrDecimal("invalid")).toBeNull();
  });

  it("matches B3 ISINs strictly for ON/PN stocks and FIIs while rejecting subscription receipts", () => {
    // ON vs PN stocks
    expect(matchesB3IsinForTicker("BRITSAACNOR0", "ITSA3", "BR_STOCK")).toBe(true);
    expect(matchesB3IsinForTicker("BRITSAACNPR7", "ITSA3", "BR_STOCK")).toBe(false);
    expect(matchesB3IsinForTicker("BRITSAACNPR7", "ITSA4", "BR_STOCK")).toBe(true);
    expect(matchesB3IsinForTicker("BRWEGEACNOR0", "WEGE3", "BR_STOCK")).toBe(true);

    // FIIs: main CTF share class only, never subscription receipts (R11M, R44M, etc.)
    expect(matchesB3IsinForTicker("BRKNCRCTF000", "KNCR11", "BR_FII")).toBe(true);
    expect(matchesB3IsinForTicker("BRKNCRR44M19", "KNCR11", "BR_FII")).toBe(false);
    expect(matchesB3IsinForTicker("BRHGRER11M10", "HGRE11", "BR_FII")).toBe(false);
    expect(matchesB3IsinForTicker("BRHGRECTF006", "HGRE11", "BR_FII")).toBe(true);
  });

  it("matches B3 typeStock for historical stock cash dividends", () => {
    expect(matchesB3TypeStockForTicker("ON", "ITSA3")).toBe(true);
    expect(matchesB3TypeStockForTicker("PN", "ITSA3")).toBe(false);
    expect(matchesB3TypeStockForTicker("PN", "ITSA4")).toBe(true);
    expect(matchesB3TypeStockForTicker("UNT", "TAEE11")).toBe(true);
  });

  it("classifies cash dividends/JCP/FII yields and filters out amortizations and stock bonuses", () => {
    expect(classifyB3DividendLabel("DIVIDENDO", "BR_STOCK")).toBe("DIVIDEND");
    expect(classifyB3DividendLabel("JRS CAP PROPRIO", "BR_STOCK")).toBe("JCP");
    expect(classifyB3DividendLabel("RENDIMENTO", "BR_FII")).toBe("FII_YIELD");
    expect(classifyB3DividendLabel("AMORTIZACAO", "BR_FII")).toBeNull();
    expect(classifyB3DividendLabel("BONIFICACAO", "BR_STOCK")).toBeNull();
    expect(classifyB3DividendLabel("DESDOBRAMENTO", "BR_STOCK")).toBeNull();
  });

  it("preserves multiple same-date installments (e.g. B3SA3 / WEGE3) with distinct eventKeys", () => {
    const events = parseB3SupplementDividends({
      symbol: "B3SA3.SA",
      ticker: "B3SA3",
      assetClass: "BR_STOCK",
      payload: {
        tradingName: "B3",
        cashDividends: [
          {
            assetIssued: "BRB3SAACNOR6",
            paymentDate: "07/10/2026",
            rate: "0,15068791747",
            relatedTo: "Complementar/2026",
            label: "JRS CAP PROPRIO",
            lastDatePrior: "22/09/2026",
          },
          {
            assetIssued: "BRB3SAACNOR6",
            paymentDate: "07/10/2026",
            rate: "0,07594671040",
            relatedTo: "3º Trimestre/2026",
            label: "JRS CAP PROPRIO",
            lastDatePrior: "22/09/2026",
          },
          {
            assetIssued: "BRB3SAACNOR6",
            paymentDate: "12/01/2026",
            rate: "0,07448513949",
            relatedTo: "Complementar/2025",
            label: "JRS CAP PROPRIO",
            lastDatePrior: "30/12/2025",
          },
          {
            assetIssued: "BRB3SAACNOR6",
            paymentDate: "13/04/2026",
            rate: "0,07448513949",
            relatedTo: "Complementar/2025",
            label: "JRS CAP PROPRIO",
            lastDatePrior: "30/12/2025",
          },
        ],
      },
    });

    expect(events).toHaveLength(4);
    expect(new Set(events.map((e) => e.eventKey)).size).toBe(4);
    expect(events[0].eventType).toBe("JCP");
    expect(events[0].dataCom).toBe("2026-09-22");
    expect(events[0].paymentDate).toBe("2026-10-07");
  });

  it("filters historical B3 cash dividends strictly before the supplement coverage date", () => {
    const older = parseB3CashHistoryDividends({
      symbol: "ITSA3.SA",
      ticker: "ITSA3",
      assetClass: "BR_STOCK",
      fromISO: "2024-01-01",
      beforeDataComISO: "2025-11-28",
      rows: [
        {
          typeStock: "ON",
          valueCash: "0,138",
          corporateAction: "JRS CAP PROPRIO",
          lastDatePriorEx: "18/06/2026", // excluded (>= beforeDataComISO)
        },
        {
          typeStock: "PN",
          valueCash: "0,10",
          corporateAction: "DIVIDENDO",
          lastDatePriorEx: "10/08/2025", // excluded (PN != ITSA3)
        },
        {
          typeStock: "ON",
          valueCash: "0,10",
          corporateAction: "DIVIDENDO",
          lastDatePriorEx: "10/08/2025", // included!
        },
      ],
    });

    expect(older).toHaveLength(1);
    expect(older[0].dataCom).toBe("2025-08-10");
    expect(older[0].eventType).toBe("DIVIDEND");
    expect(older[0].paymentDate).toBeNull();
  });
});
