import { describe, expect, it } from "vitest";
import {
  DEFAULT_DRAWDOWN_ALERT_PCT,
  DEFAULT_REVIEW_INTERVAL_DAYS,
  evaluateAssetReviewStatus,
  formatReviewAgeLabel,
  isAssetBuyBlockedByThesis,
  normalizeAssetThesisStatus,
} from "./asset-thesis";

describe("asset-thesis domain module", () => {
  it("normalizes thesis status and blocks buys only on HOLD_ONLY and EXIT_PLANNED", () => {
    expect(normalizeAssetThesisStatus(undefined)).toBe("BUY_OK");
    expect(normalizeAssetThesisStatus("HOLD_ONLY")).toBe("HOLD_ONLY");
    expect(normalizeAssetThesisStatus("EXIT_PLANNED")).toBe("EXIT_PLANNED");

    expect(isAssetBuyBlockedByThesis({ thesisStatus: "BUY_OK" })).toBe(false);
    expect(isAssetBuyBlockedByThesis({ thesisStatus: "HOLD_ONLY" })).toBe(true);
    expect(isAssetBuyBlockedByThesis({ thesisStatus: "EXIT_PLANNED" })).toBe(
      true
    );
  });

  it("never raises review alerts for Fixed Income, Emergency Reserve, or inactive assets", () => {
    const fi = evaluateAssetReviewStatus({
      assetClass: "FIXED_INCOME",
      isActive: true,
      quantity: 10000,
      profitLossPct: -40,
      lastReviewedAt: "2020-01-01",
      referenceDateISO: "2026-11-29",
    });
    expect(fi.status).toBe("OK");
    expect(fi.needsAttention).toBe(false);

    const inactive = evaluateAssetReviewStatus({
      assetClass: "BR_STOCK",
      isActive: false,
      quantity: 100,
      profitLossPct: -50,
      lastReviewedAt: "2020-01-01",
      referenceDateISO: "2026-11-29",
    });
    expect(inactive.status).toBe("OK");
    expect(inactive.needsAttention).toBe(false);
  });

  it("keeps unreviewed healthy VI assets quiet (UNREVIEWED) to avoid day-1 alert fatigue", () => {
    const healthy = evaluateAssetReviewStatus({
      assetClass: "BR_STOCK",
      isActive: true,
      quantity: 100,
      profitLossPct: 12,
      thesisStatus: "BUY_OK",
      lastReviewedAt: null,
      referenceDateISO: "2026-11-29",
    });
    expect(healthy.status).toBe("UNREVIEWED");
    expect(healthy.needsAttention).toBe(false);
  });

  it("raises DRAWDOWN_ALERT when BUY_OK position drops <= -25% and snoozes for 90 days after review", () => {
    const alerting = evaluateAssetReviewStatus({
      assetClass: "BR_FII",
      isActive: true,
      quantity: 50,
      profitLossPct: DEFAULT_DRAWDOWN_ALERT_PCT - 3,
      thesisStatus: "BUY_OK",
      lastReviewedAt: null,
      referenceDateISO: "2026-11-29",
    });
    expect(alerting.status).toBe("DRAWDOWN_ALERT");
    expect(alerting.needsAttention).toBe(true);

    // Reviewed 30 days ago -> snoozed
    const snoozed = evaluateAssetReviewStatus({
      assetClass: "BR_FII",
      isActive: true,
      quantity: 50,
      profitLossPct: -32,
      thesisStatus: "BUY_OK",
      lastReviewedAt: "2026-10-30",
      referenceDateISO: "2026-11-29",
    });
    expect(snoozed.status).toBe("OK");
    expect(snoozed.needsAttention).toBe(false);
    expect(snoozed.daysSinceReview).toBe(30);

    // Quarantined position in drawdown does not double-fire DRAWDOWN_ALERT
    const quarantined = evaluateAssetReviewStatus({
      assetClass: "BR_FII",
      isActive: true,
      quantity: 50,
      profitLossPct: -35,
      thesisStatus: "HOLD_ONLY",
      lastReviewedAt: "2026-06-01",
      referenceDateISO: "2026-11-29",
    });
    expect(quarantined.status).toBe("OK");
    expect(quarantined.needsAttention).toBe(false);
  });

  it("raises REVIEW_DUE when last review exceeds 365 days", () => {
    const overdue = evaluateAssetReviewStatus({
      assetClass: "US_STOCK",
      isActive: true,
      quantity: 10,
      profitLossPct: 25,
      thesisStatus: "BUY_OK",
      lastReviewedAt: "2025-10-01",
      referenceDateISO: "2026-11-29",
    });
    expect(overdue.status).toBe("REVIEW_DUE");
    expect(overdue.needsAttention).toBe(true);
    expect(overdue.daysSinceReview).toBeGreaterThan(DEFAULT_REVIEW_INTERVAL_DAYS);
    expect(formatReviewAgeLabel(overdue.daysSinceReview!)).toContain("meses");
  });
});
