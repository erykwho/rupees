import { describe, expect, it } from "vitest";
import {
  computeUnitPriceDelta,
  normalizeLongTermPendingAmounts,
  parseOptionalScheduledDate,
  recomputeOnQuantityChange,
  recomputeOnTotalChange,
  recomputeOnUnitPriceChange,
  supportsFractionalShareRecalc,
} from "./pending-launches";

describe("pending-launches domain helpers", () => {
  describe("normalizeLongTermPendingAmounts", () => {
    it("derives totalAmount from quantity and unitPrice for BUY/SELL", () => {
      const result = normalizeLongTermPendingAmounts({
        type: "BUY",
        quantity: 39,
        unitPrice: 36.5,
      });

      expect(result).toEqual({
        quantity: 39,
        unitPrice: 36.5,
        totalAmount: 1423.5,
      });
    });

    it("derives unitPrice from totalAmount and quantity when unitPrice is zero", () => {
      const result = normalizeLongTermPendingAmounts({
        type: "SELL",
        quantity: -10,
        unitPrice: 0,
        totalAmount: -425,
      });

      expect(result).toEqual({
        quantity: 10,
        unitPrice: 42.5,
        totalAmount: 425,
      });
    });

    it("preserves negative sign and forces unitPrice = 1 for BALANCE_ADJUSTMENT", () => {
      const result = normalizeLongTermPendingAmounts({
        type: "BALANCE_ADJUSTMENT",
        quantity: -150.25,
        unitPrice: 99,
        totalAmount: -150.25,
      });

      expect(result).toEqual({
        quantity: -150.25,
        unitPrice: 1,
        totalAmount: -150.25,
      });
    });
  });

  describe("recomputeOnUnitPriceChange", () => {
    it("recalculates totalAmount when lockMode is KEEP_QUANTITY (B3 shares)", () => {
      const next = recomputeOnUnitPriceChange({
        quantity: 10,
        unitPrice: 35.85,
        totalAmount: 350,
        lockMode: "KEEP_QUANTITY",
      });

      expect(next).toEqual({
        quantity: 10,
        unitPrice: 35.85,
        totalAmount: 358.5,
      });
    });

    it("recalculates fractional quantity when lockMode is KEEP_TOTAL (US fractional buys)", () => {
      const next = recomputeOnUnitPriceChange({
        quantity: 0.5,
        unitPrice: 205,
        totalAmount: 100,
        lockMode: "KEEP_TOTAL",
      });

      expect(next.totalAmount).toBe(100);
      expect(next.unitPrice).toBe(205);
      expect(next.quantity).toBeCloseTo(0.487805, 6);
    });

    it("returns unchanged values when unitPrice is non-positive", () => {
      const next = recomputeOnUnitPriceChange({
        quantity: 10,
        unitPrice: 0,
        totalAmount: 350,
        lockMode: "KEEP_QUANTITY",
      });

      expect(next).toEqual({
        quantity: 10,
        unitPrice: 0,
        totalAmount: 350,
      });
    });
  });

  describe("recomputeOnQuantityChange & recomputeOnTotalChange", () => {
    it("updates totalAmount when quantity changes", () => {
      expect(
        recomputeOnQuantityChange({
          quantity: 12,
          unitPrice: 25.5,
          totalAmount: 255,
        })
      ).toEqual({
        quantity: 12,
        unitPrice: 25.5,
        totalAmount: 306,
      });
    });

    it("updates unitPrice when totalAmount changes", () => {
      expect(
        recomputeOnTotalChange({
          quantity: 8,
          unitPrice: 10,
          totalAmount: 100,
        })
      ).toEqual({
        quantity: 8,
        unitPrice: 12.5,
        totalAmount: 100,
      });
    });
  });

  describe("computeUnitPriceDelta", () => {
    it("computes positive and negative diffs and percentages", () => {
      expect(computeUnitPriceDelta(35, 35.7)).toEqual({
        diffAbs: 0.7,
        diffPct: 2,
        changed: true,
      });

      expect(computeUnitPriceDelta(100, 95)).toEqual({
        diffAbs: -5,
        diffPct: -5,
        changed: true,
      });
    });

    it("marks unchanged when scheduled and confirmed prices match", () => {
      expect(computeUnitPriceDelta(42.15, 42.15)).toEqual({
        diffAbs: 0,
        diffPct: 0,
        changed: false,
      });
    });

    it("handles zero scheduled price safely without division by zero", () => {
      expect(computeUnitPriceDelta(0, 10)).toEqual({
        diffAbs: 10,
        diffPct: null,
        changed: true,
      });
    });
  });

  describe("supportsFractionalShareRecalc & parseOptionalScheduledDate", () => {
    it("identifies US variable income classes as fractional", () => {
      expect(supportsFractionalShareRecalc("US_STOCK")).toBe(true);
      expect(supportsFractionalShareRecalc("US_REIT")).toBe(true);
      expect(supportsFractionalShareRecalc("BR_STOCK")).toBe(false);
      expect(supportsFractionalShareRecalc("BR_FII")).toBe(false);
      expect(supportsFractionalShareRecalc("FIXED_INCOME")).toBe(false);
    });

    it("parses optional scheduled dates cleanly", () => {
      expect(parseOptionalScheduledDate(null)).toBeNull();
      expect(parseOptionalScheduledDate("")).toBeNull();
      expect(parseOptionalScheduledDate("   ")).toBeNull();
      const parsed = parseOptionalScheduledDate("2026-12-31");
      expect(parsed?.toISOString()).toBe("2026-12-31T12:00:00.000Z");
    });
  });
});
