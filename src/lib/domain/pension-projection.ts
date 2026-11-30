import {
  type PensionPlanTypeKey,
  type PensionTaxRegimeKey,
  getPensionRegressiveIrRate,
  round2,
} from "./pension";

const EPSILON = 1e-8;
const PROGRESSIVE_REF_IR_RATE = 0.15;
const SAFE_WITHDRAWAL_ANNUAL_RATE = 0.04;

export interface PensionProjectionInput {
  initialBalanceBRL: number;
  initialCostBasisBRL?: number;
  monthlyEmployeeContributionBRL: number;
  monthlyEmployerContributionBRL: number;
  annualReturnPct: number;
  annualInflationPct: number;
  horizonYears: number;
  planType: PensionPlanTypeKey;
  taxRegime: PensionTaxRegimeKey;
  adjustContributionsForInflation: boolean;
  startYear?: number;
}

export interface PensionProjectionYearPoint {
  year: number;
  calendarYear: number;
  label: string;
  nominalGrossBalanceBRL: number;
  realGrossBalanceBRL: number;
  nominalNetBalanceBRL: number;
  realNetBalanceBRL: number;
  nominalEmployeeContributedBRL: number;
  nominalEmployerContributedBRL: number;
  realEmployeeContributedBRL: number;
  realEmployerContributedBRL: number;
  nominalInterestBRL: number;
  realInterestBRL: number;
  effectiveIrRatePct: number;
  estimatedMonthlyNetIncomeRealBRL: number;
}

export interface PensionProjectionResult {
  points: PensionProjectionYearPoint[];
  summary: {
    horizonYears: number;
    finalNominalGrossBRL: number;
    finalRealGrossBRL: number;
    finalNominalNetBRL: number;
    finalRealNetBRL: number;
    totalEmployeeRealBRL: number;
    totalEmployerRealBRL: number;
    totalInterestRealBRL: number;
    finalEffectiveIrRatePct: number;
    estimatedMonthlyNetIncomeRealBRL: number;
    estimatedMonthlyNetIncomeNominalBRL: number;
    realAnnualReturnPct: number;
  };
}

interface SimCohort {
  ageMonths: number;
  nominalValue: number;
  nominalCost: number;
}

/**
 * Projects Private Pension accumulation over 1..40 years with explicit cohort tracking
 * so regressive IR naturally decays from 35% down to 10% as each year's contributions age,
 * separating employee pocket contributions, employer matching, and compounding gains.
 */
export function computePensionProjection(
  input: PensionProjectionInput
): PensionProjectionResult {
  const horizonYears = Math.min(40, Math.max(1, Math.round(input.horizonYears)));
  const initialGross = Math.max(0, Number.isFinite(input.initialBalanceBRL) ? input.initialBalanceBRL : 0);
  const initialCost = Math.max(
    0,
    input.initialCostBasisBRL !== undefined && Number.isFinite(input.initialCostBasisBRL)
      ? input.initialCostBasisBRL
      : initialGross
  );
  const baseEmpMonthly = Math.max(0, input.monthlyEmployeeContributionBRL || 0);
  const baseErMonthly = Math.max(0, input.monthlyEmployerContributionBRL || 0);
  const annualReturnPct = Math.max(-50, Math.min(50, input.annualReturnPct || 0));
  const annualInflationPct = Math.max(0, Math.min(30, input.annualInflationPct || 0));
  const startYear = input.startYear ?? new Date().getUTCFullYear();

  const monthlyNominalRate = Math.pow(1 + annualReturnPct / 100, 1 / 12) - 1;
  const monthlyInflationRate = Math.pow(1 + annualInflationPct / 100, 1 / 12) - 1;
  const realAnnualReturnPct = round2(
    ((1 + annualReturnPct / 100) / (1 + annualInflationPct / 100) - 1) * 100
  );

  // Track annual cohorts for accurate regressive tax aging
  const cohorts: SimCohort[] = [];
  if (initialGross > EPSILON) {
    cohorts.push({
      ageMonths: 0,
      nominalValue: initialGross,
      nominalCost: initialCost,
    });
  }

  let cpiFactor = 1;
  let cumNomEmployee = initialCost;
  let cumNomEmployer = 0;
  let cumRealEmployee = initialCost;
  let cumRealEmployer = 0;

  const evaluateNetAndTax = (): {
    grossNominal: number;
    netNominal: number;
    effectiveIrPct: number;
  } => {
    let grossNominal = 0;
    let totalTax = 0;
    for (const c of cohorts) {
      grossNominal += c.nominalValue;
      const holdingDays = Math.round((c.ageMonths / 12) * 365);
      const irRate =
        input.taxRegime === "REGRESSIVE"
          ? getPensionRegressiveIrRate(holdingDays)
          : PROGRESSIVE_REF_IR_RATE;
      const taxableBase =
        input.planType === "PGBL"
          ? c.nominalValue
          : Math.max(0, c.nominalValue - c.nominalCost);
      totalTax += taxableBase * irRate;
    }
    const netNominal = Math.max(0, grossNominal - totalTax);
    const effectiveIrPct =
      grossNominal > EPSILON ? round2((totalTax / grossNominal) * 100) : 0;
    return { grossNominal, netNominal, effectiveIrPct };
  };

  const buildPoint = (year: number): PensionProjectionYearPoint => {
    const { grossNominal, netNominal, effectiveIrPct } = evaluateNetAndTax();
    const realGross = grossNominal / cpiFactor;
    const realNet = netNominal / cpiFactor;
    const totalNomContrib = cumNomEmployee + cumNomEmployer;
    const totalRealContrib = cumRealEmployee + cumRealEmployer;
    const nominalInterest = grossNominal - totalNomContrib;
    const realInterest = realGross - totalRealContrib;
    const monthlyNetIncomeReal =
      (realNet * SAFE_WITHDRAWAL_ANNUAL_RATE) / 12;

    return {
      year,
      calendarYear: startYear + year,
      label: year === 0 ? "Hoje" : `${startYear + year}`,
      nominalGrossBalanceBRL: round2(grossNominal),
      realGrossBalanceBRL: round2(realGross),
      nominalNetBalanceBRL: round2(netNominal),
      realNetBalanceBRL: round2(realNet),
      nominalEmployeeContributedBRL: round2(cumNomEmployee),
      nominalEmployerContributedBRL: round2(cumNomEmployer),
      realEmployeeContributedBRL: round2(cumRealEmployee),
      realEmployerContributedBRL: round2(cumRealEmployer),
      nominalInterestBRL: round2(nominalInterest),
      realInterestBRL: round2(realInterest),
      effectiveIrRatePct: effectiveIrPct,
      estimatedMonthlyNetIncomeRealBRL: round2(monthlyNetIncomeReal),
    };
  };

  const points: PensionProjectionYearPoint[] = [buildPoint(0)];

  for (let y = 1; y <= horizonYears; y++) {
    const yearCohort: SimCohort = {
      ageMonths: 0,
      nominalValue: 0,
      nominalCost: 0,
    };
    cohorts.push(yearCohort);

    for (let m = 1; m <= 12; m++) {
      cpiFactor *= 1 + monthlyInflationRate;

      // Compound existing cohorts & increment their age
      for (const c of cohorts) {
        c.nominalValue *= 1 + monthlyNominalRate;
        if (c !== yearCohort) {
          c.ageMonths += 1;
        }
      }

      const contribMultiplier = input.adjustContributionsForInflation
        ? cpiFactor
        : 1;
      const empNom = baseEmpMonthly * contribMultiplier;
      const erNom = baseErMonthly * contribMultiplier;
      const totalNom = empNom + erNom;

      if (totalNom > EPSILON) {
        yearCohort.nominalValue += totalNom;
        yearCohort.nominalCost += totalNom;
        cumNomEmployee += empNom;
        cumNomEmployer += erNom;
        cumRealEmployee += empNom / cpiFactor;
        cumRealEmployer += erNom / cpiFactor;
      }
    }

    // Average age of contributions deposited uniformly during this year is 6 months
    yearCohort.ageMonths = 6;

    points.push(buildPoint(y));
  }

  const last = points[points.length - 1];
  const estimatedMonthlyNetIncomeNominalBRL = round2(
    (last.nominalNetBalanceBRL * SAFE_WITHDRAWAL_ANNUAL_RATE) / 12
  );

  return {
    points,
    summary: {
      horizonYears,
      finalNominalGrossBRL: last.nominalGrossBalanceBRL,
      finalRealGrossBRL: last.realGrossBalanceBRL,
      finalNominalNetBRL: last.nominalNetBalanceBRL,
      finalRealNetBRL: last.realNetBalanceBRL,
      totalEmployeeRealBRL: last.realEmployeeContributedBRL,
      totalEmployerRealBRL: last.realEmployerContributedBRL,
      totalInterestRealBRL: last.realInterestBRL,
      finalEffectiveIrRatePct: last.effectiveIrRatePct,
      estimatedMonthlyNetIncomeRealBRL: last.estimatedMonthlyNetIncomeRealBRL,
      estimatedMonthlyNetIncomeNominalBRL,
      realAnnualReturnPct,
    },
  };
}
