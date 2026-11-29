import { describe, expect, it } from "vitest";
import { resolveChartPointIndex } from "./chart-interaction";

describe("resolveChartPointIndex", () => {
  const plotRect = { left: 100, width: 240 };

  it("returns null for empty series", () => {
    expect(
      resolveChartPointIndex({
        pointCount: 0,
        scaleMode: "band",
        clientX: 150,
        plotRect,
      })
    ).toBeNull();
  });

  it("maps band scale clicks accurately across 12 bars", () => {
    // Each bar is 20px wide (240 / 12)
    expect(
      resolveChartPointIndex({
        pointCount: 12,
        scaleMode: "band",
        clientX: 100,
        plotRect,
      })
    ).toBe(0);
    expect(
      resolveChartPointIndex({
        pointCount: 12,
        scaleMode: "band",
        clientX: 119.9,
        plotRect,
      })
    ).toBe(0);
    expect(
      resolveChartPointIndex({
        pointCount: 12,
        scaleMode: "band",
        clientX: 120,
        plotRect,
      })
    ).toBe(1);
    expect(
      resolveChartPointIndex({
        pointCount: 12,
        scaleMode: "band",
        clientX: 340,
        plotRect,
      })
    ).toBe(11);
  });

  it("maps point scale clicks to the nearest vertex", () => {
    // 5 points at x = 100, 160, 220, 280, 340
    expect(
      resolveChartPointIndex({
        pointCount: 5,
        scaleMode: "point",
        clientX: 105,
        plotRect,
      })
    ).toBe(0);
    expect(
      resolveChartPointIndex({
        pointCount: 5,
        scaleMode: "point",
        clientX: 155,
        plotRect,
      })
    ).toBe(1);
    expect(
      resolveChartPointIndex({
        pointCount: 5,
        scaleMode: "point",
        clientX: 220,
        plotRect,
      })
    ).toBe(2);
    expect(
      resolveChartPointIndex({
        pointCount: 5,
        scaleMode: "point",
        clientX: 338,
        plotRect,
      })
    ).toBe(4);
  });

  it("clamps slightly outside edges within tolerance and rejects far-outside clicks", () => {
    // Within default 12px tolerance -> snaps to first/last
    expect(
      resolveChartPointIndex({
        pointCount: 6,
        scaleMode: "band",
        clientX: 92,
        plotRect,
      })
    ).toBe(0);
    expect(
      resolveChartPointIndex({
        pointCount: 6,
        scaleMode: "band",
        clientX: 348,
        plotRect,
      })
    ).toBe(5);

    // Far left (e.g. Y-axis tick labels) -> returns null
    expect(
      resolveChartPointIndex({
        pointCount: 6,
        scaleMode: "band",
        clientX: 60,
        plotRect,
      })
    ).toBeNull();
  });

  it("handles single-point series cleanly", () => {
    expect(
      resolveChartPointIndex({
        pointCount: 1,
        scaleMode: "point",
        clientX: 220,
        plotRect,
      })
    ).toBe(0);
  });

  it("falls back to activeTooltipIndex when pointer geometry is unavailable", () => {
    expect(
      resolveChartPointIndex({
        pointCount: 10,
        scaleMode: "band",
        fallbackTooltipIndex: 4,
      })
    ).toBe(4);
    expect(
      resolveChartPointIndex({
        pointCount: 10,
        scaleMode: "band",
        fallbackTooltipIndex: "7",
      })
    ).toBe(7);
    expect(
      resolveChartPointIndex({
        pointCount: 10,
        scaleMode: "band",
        fallbackTooltipIndex: 15,
      })
    ).toBeNull();
  });
});
