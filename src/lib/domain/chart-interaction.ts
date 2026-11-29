export type ChartScaleMode = "band" | "point";

export interface ResolveChartIndexInput {
  /** Number of visible data points currently plotted on the X axis. */
  pointCount: number;
  /** "band" for BarChart (equal-width buckets); "point" for AreaChart/LineChart (vertices). */
  scaleMode: ChartScaleMode;
  /** Pointer X coordinate in viewport space (e.g. MouseEvent.clientX or Touch.clientX). */
  clientX?: number | null;
  /** Bounding box of the Recharts plot grid (.recharts-cartesian-grid). */
  plotRect?: { left: number; width: number } | null;
  /** Fallback Recharts activeTooltipIndex when pointer geometry is unavailable. */
  fallbackTooltipIndex?: number | string | null;
  /** Horizontal tolerance (px) outside plot edges that still snaps to the first/last point. */
  edgeTolerancePx?: number;
}

/**
 * Pure coordinate-to-index resolver for Recharts Cartesian charts.
 *
 * Computes the clicked/tapped bar or data point directly from pointer X against
 * the rendered plot grid bounds so single taps on mobile touch devices are
 * immediate and never suffer from Recharts v3 hover-vs-click middleware lag.
 */
export function resolveChartPointIndex(
  input: ResolveChartIndexInput
): number | null {
  const {
    pointCount,
    scaleMode,
    clientX,
    plotRect,
    fallbackTooltipIndex,
    edgeTolerancePx = 12,
  } = input;

  if (!Number.isInteger(pointCount) || pointCount <= 0) {
    return null;
  }

  if (
    typeof clientX === "number" &&
    Number.isFinite(clientX) &&
    plotRect &&
    Number.isFinite(plotRect.left) &&
    Number.isFinite(plotRect.width) &&
    plotRect.width > 0
  ) {
    const minX = plotRect.left - edgeTolerancePx;
    const maxX = plotRect.left + plotRect.width + edgeTolerancePx;
    if (clientX < minX || clientX > maxX) {
      return null;
    }

    if (pointCount === 1) {
      return 0;
    }

    const rawRatio = (clientX - plotRect.left) / plotRect.width;
    const ratio = Math.min(1, Math.max(0, rawRatio));

    if (scaleMode === "band") {
      return Math.min(pointCount - 1, Math.floor(ratio * pointCount));
    }

    return Math.min(pointCount - 1, Math.round(ratio * (pointCount - 1)));
  }

  if (fallbackTooltipIndex != null && fallbackTooltipIndex !== "") {
    const parsed =
      typeof fallbackTooltipIndex === "number"
        ? fallbackTooltipIndex
        : Number(fallbackTooltipIndex);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed < pointCount) {
      return parsed;
    }
  }

  return null;
}
