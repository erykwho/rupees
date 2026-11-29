import {
  type HierarchyRow,
  type InvestmentClassKey,
  type PortfolioSummary,
  type ToleranceBandConfig,
  type ToleranceBandStatus,
} from "./types";

export const DEFAULT_REBALANCE_ABS_BAND_PP = 5;
export const DEFAULT_REBALANCE_REL_BAND_PCT = 25;
export const MIN_REBALANCE_ABS_BAND_PP = 0.5;
export const MAX_REBALANCE_ABS_BAND_PP = 25;
export const MIN_REBALANCE_REL_BAND_PCT = 5;
export const MAX_REBALANCE_REL_BAND_PCT = 100;
export const BAND_BREACH_EPSILON_PP = 0.05;

const EPSILON = 1e-8;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface ToleranceBandEvaluation {
  targetPct: number;
  actualPct: number;
  diffPct: number;
  tolerancePp: number;
  lowerPct: number;
  upperPct: number;
  status: ToleranceBandStatus;
  breachPp: number;
  excessAboveBandBRL: number;
  deficitBelowBandBRL: number;
}

export interface ClassBandSummary extends ToleranceBandEvaluation {
  assetClass: InvestmentClassKey;
  label: string;
  currentValueBRL: number;
}

export interface HierarchyBandSummary extends ToleranceBandEvaluation {
  key: string;
  label: string;
  group: HierarchyRow["group"];
}

export interface PortfolioToleranceBandReport {
  config: ToleranceBandConfig;
  classes: ClassBandSummary[];
  hierarchy: HierarchyBandSummary[];
  overBandClasses: ClassBandSummary[];
  underBandClasses: ClassBandSummary[];
  hasAnyBreach: boolean;
  hasOverBandBreach: boolean;
}

export function normalizeToleranceBandConfig(
  input?: Partial<ToleranceBandConfig> | null
): ToleranceBandConfig {
  const rawAbs =
    typeof input?.absBandPp === "number" && Number.isFinite(input.absBandPp)
      ? input.absBandPp
      : DEFAULT_REBALANCE_ABS_BAND_PP;
  const rawRel =
    typeof input?.relBandPct === "number" && Number.isFinite(input.relBandPct)
      ? input.relBandPct
      : DEFAULT_REBALANCE_REL_BAND_PCT;

  return {
    absBandPp: round2(
      Math.max(
        MIN_REBALANCE_ABS_BAND_PP,
        Math.min(MAX_REBALANCE_ABS_BAND_PP, rawAbs)
      )
    ),
    relBandPct: round2(
      Math.max(
        MIN_REBALANCE_REL_BAND_PCT,
        Math.min(MAX_REBALANCE_REL_BAND_PCT, rawRel)
      )
    ),
  };
}

/**
 * Evaluates Larry Swedroe's 5/25 (configurable) tolerance band rule:
 * tolerancePp = min(absBandPp, (relBandPct / 100) * targetPct).
 */
export function evaluateToleranceBand(params: {
  targetPct: number;
  actualPct: number;
  currentValueBRL?: number;
  totalValueBRL?: number;
  config?: Partial<ToleranceBandConfig> | null;
}): ToleranceBandEvaluation {
  const config = normalizeToleranceBandConfig(params.config);
  const targetPct = Math.max(0, Math.min(100, params.targetPct));
  const actualPct = Math.max(0, Math.min(100, params.actualPct));
  const diffPct = actualPct - targetPct;
  const currentValueBRL = Math.max(0, params.currentValueBRL ?? 0);
  const totalValueBRL = Math.max(0, params.totalValueBRL ?? 0);

  if (targetPct <= EPSILON) {
    if (actualPct > BAND_BREACH_EPSILON_PP) {
      return {
        targetPct: 0,
        actualPct: round2(actualPct),
        diffPct: round2(diffPct),
        tolerancePp: 0,
        lowerPct: 0,
        upperPct: 0,
        status: "OVER_BAND",
        breachPp: round2(actualPct),
        excessAboveBandBRL: round2(currentValueBRL),
        deficitBelowBandBRL: 0,
      };
    }

    return {
      targetPct: 0,
      actualPct: round2(actualPct),
      diffPct: round2(diffPct),
      tolerancePp: 0,
      lowerPct: 0,
      upperPct: 0,
      status: "OK",
      breachPp: 0,
      excessAboveBandBRL: 0,
      deficitBelowBandBRL: 0,
    };
  }

  const tolerancePp = Math.min(
    config.absBandPp,
    (config.relBandPct / 100) * targetPct
  );
  const lowerPct = Math.max(0, targetPct - tolerancePp);
  const upperPct = Math.min(100, targetPct + tolerancePp);

  // When portfolio has no invested capital yet, avoid spurious UNDER_BAND alarms
  if (totalValueBRL <= EPSILON && params.totalValueBRL !== undefined) {
    return {
      targetPct: round2(targetPct),
      actualPct: round2(actualPct),
      diffPct: round2(diffPct),
      tolerancePp: round2(tolerancePp),
      lowerPct: round2(lowerPct),
      upperPct: round2(upperPct),
      status: "OK",
      breachPp: 0,
      excessAboveBandBRL: 0,
      deficitBelowBandBRL: 0,
    };
  }

  let status: ToleranceBandStatus = "OK";
  let breachPp = 0;
  let excessAboveBandBRL = 0;
  let deficitBelowBandBRL = 0;

  if (actualPct > upperPct + BAND_BREACH_EPSILON_PP) {
    status = "OVER_BAND";
    breachPp = actualPct - upperPct;
    if (totalValueBRL > EPSILON) {
      excessAboveBandBRL = Math.max(
        0,
        currentValueBRL - (upperPct / 100) * totalValueBRL
      );
    }
  } else if (actualPct < lowerPct - BAND_BREACH_EPSILON_PP) {
    status = "UNDER_BAND";
    breachPp = actualPct - lowerPct;
    if (totalValueBRL > EPSILON) {
      deficitBelowBandBRL = Math.max(
        0,
        (lowerPct / 100) * totalValueBRL - currentValueBRL
      );
    }
  }

  return {
    targetPct: round2(targetPct),
    actualPct: round2(actualPct),
    diffPct: round2(diffPct),
    tolerancePp: round2(tolerancePp),
    lowerPct: round2(lowerPct),
    upperPct: round2(upperPct),
    status,
    breachPp: round2(breachPp),
    excessAboveBandBRL: round2(excessAboveBandBRL),
    deficitBelowBandBRL: round2(deficitBelowBandBRL),
  };
}

export function computePortfolioToleranceBands(
  summary: PortfolioSummary,
  configOverride?: Partial<ToleranceBandConfig> | null
): PortfolioToleranceBandReport {
  const config = normalizeToleranceBandConfig(
    configOverride ?? summary.bandConfig
  );

  const classes: ClassBandSummary[] = summary.classes.map((cls) => {
    const evalBand = evaluateToleranceBand({
      targetPct: cls.targetPct,
      actualPct: cls.actualPct,
      currentValueBRL: cls.currentValueBRL,
      totalValueBRL: summary.totalInvestedValueBRL,
      config,
    });
    return {
      assetClass: cls.assetClass,
      label: cls.label,
      currentValueBRL: cls.currentValueBRL,
      ...evalBand,
    };
  });

  const hierarchy: HierarchyBandSummary[] = summary.hierarchy.map((row) => {
    const evalBand = evaluateToleranceBand({
      targetPct: row.targetPct,
      actualPct: row.actualPct,
      totalValueBRL: summary.totalInvestedValueBRL,
      config,
    });
    return {
      key: row.key,
      label: row.label,
      group: row.group,
      ...evalBand,
    };
  });

  const overBandClasses = classes.filter((c) => c.status === "OVER_BAND");
  const underBandClasses = classes.filter((c) => c.status === "UNDER_BAND");

  return {
    config,
    classes,
    hierarchy,
    overBandClasses,
    underBandClasses,
    hasAnyBreach: overBandClasses.length > 0 || underBandClasses.length > 0,
    hasOverBandBreach: overBandClasses.length > 0,
  };
}
