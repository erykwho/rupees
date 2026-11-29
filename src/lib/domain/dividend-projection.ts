import { addMonthsISO } from "./evolution";

const EPSILON = 1e-8;
const MONTH_NAMES_SHORT = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

export interface DividendProjectionInput {
  initialRvValueBRL: number;
  monthlyContributionBRL: number;
  annualDividendYieldPct: number;
  annualPriceGrowthPct: number;
  annualInflationPct: number;
  horizonYears: number;
  reinvestDividends: boolean;
  adjustContributionForInflation: boolean;
  monthlyGoalBRL: number | null;
  startDateISO?: string;
}

export interface DividendProjectionPoint {
  month: number;
  year: number;
  date: string; // "YYYY-MM-DD"
  label: string;
  tooltipLabel: string;
  nominalPatrimonyBRL: number;
  realPatrimonyBRL: number;
  nominalMonthlyIncomeBRL: number;
  realMonthlyIncomeBRL: number;
  cumulativeContributedNominalBRL: number;
  cumulativeContributedRealBRL: number;
  cumulativeReinvestedNominalBRL: number;
  cumulativeReinvestedRealBRL: number;
}

export interface DividendGoalMilestone {
  pctOfGoal: 25 | 50 | 75 | 100;
  targetMonthlyBRL: number;
  reachedNow: boolean;
  month: number | null;
  year: number | null;
  calendarYear: number | null;
  dateLabel: string | null;
}

export interface DividendProjectionResult {
  points: DividendProjectionPoint[];
  yearlyPoints: DividendProjectionPoint[];
  milestonesReal: DividendGoalMilestone[];
  milestonesNominal: DividendGoalMilestone[];
  requiredPatrimonyForGoalBRL: number | null;
  currentMonthlyIncomeBRL: number;
  currentProgressPct: number | null;
  finalMonthlyIncomeRealBRL: number;
  finalMonthlyIncomeNominalBRL: number;
  finalPatrimonyRealBRL: number;
  finalPatrimonyNominalBRL: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function formatMonthYear(iso: string): string {
  const [y, m] = iso.split("-");
  const idx = Math.max(0, Math.min(11, Number(m) - 1));
  return `${MONTH_NAMES_SHORT[idx] ?? m}/${y}`;
}

/**
 * Pure passive-income ("live off dividends") simulator projecting monthly income
 * with optional dividend reinvestment (snowball effect), share-price appreciation,
 * inflation-adjusted contributions, and 25%/50%/75%/100% goal milestones.
 */
export function computeDividendProjection(
  input: DividendProjectionInput
): DividendProjectionResult {
  const initialPatrimony = Math.max(0, Number.isFinite(input.initialRvValueBRL) ? input.initialRvValueBRL : 0);
  const baseContribution = Math.max(0, Number.isFinite(input.monthlyContributionBRL) ? input.monthlyContributionBRL : 0);
  const annualYieldPct = clamp(input.annualDividendYieldPct, 0, 50);
  const annualPriceGrowthPct = clamp(input.annualPriceGrowthPct, -20, 40);
  const annualInflationPct = clamp(input.annualInflationPct, 0, 30);
  const horizonYears = Math.round(clamp(input.horizonYears, 1, 50));
  const monthlyGoal =
    input.monthlyGoalBRL !== null &&
    Number.isFinite(input.monthlyGoalBRL) &&
    input.monthlyGoalBRL > 0
      ? input.monthlyGoalBRL
      : null;

  const startDate =
    input.startDateISO && /^\d{4}-\d{2}-\d{2}$/.test(input.startDateISO)
      ? input.startDateISO
      : new Date().toISOString().slice(0, 10);

  const monthlyYieldRate = annualYieldPct / 100 / 12;
  const monthlyPriceRate =
    Math.pow(1 + annualPriceGrowthPct / 100, 1 / 12) - 1;
  const monthlyInflationRate =
    Math.pow(1 + annualInflationPct / 100, 1 / 12) - 1;

  const totalMonths = horizonYears * 12;

  let patrimony = initialPatrimony;
  let cpi = 1;
  let cumContributedNominal = initialPatrimony;
  let cumContributedReal = initialPatrimony;
  let cumReinvestedNominal = 0;
  let cumReinvestedReal = 0;

  const initialIncome = initialPatrimony * monthlyYieldRate;

  const points: DividendProjectionPoint[] = [
    {
      month: 0,
      year: 0,
      date: startDate,
      label: "Hoje",
      tooltipLabel: `Hoje (${formatMonthYear(startDate)})`,
      nominalPatrimonyBRL: round2(initialPatrimony),
      realPatrimonyBRL: round2(initialPatrimony),
      nominalMonthlyIncomeBRL: round2(initialIncome),
      realMonthlyIncomeBRL: round2(initialIncome),
      cumulativeContributedNominalBRL: round2(initialPatrimony),
      cumulativeContributedRealBRL: round2(initialPatrimony),
      cumulativeReinvestedNominalBRL: 0,
      cumulativeReinvestedRealBRL: 0,
    },
  ];

  const goalSteps: ReadonlyArray<25 | 50 | 75 | 100> = [25, 50, 75, 100];
  const reachedReal = new Map<number, { month: number; date: string }>();
  const reachedNominal = new Map<number, { month: number; date: string }>();

  if (monthlyGoal !== null) {
    for (const pct of goalSteps) {
      const threshold = (monthlyGoal * pct) / 100;
      if (initialIncome + EPSILON >= threshold) {
        reachedReal.set(pct, { month: 0, date: startDate });
        reachedNominal.set(pct, { month: 0, date: startDate });
      }
    }
  }

  for (let m = 1; m <= totalMonths; m++) {
    cpi *= 1 + monthlyInflationRate;
    const contributionNominal = input.adjustContributionForInflation
      ? baseContribution * cpi
      : baseContribution;

    const monthlyDividendNominal = patrimony * monthlyYieldRate;
    const reinvestedNominal = input.reinvestDividends
      ? monthlyDividendNominal
      : 0;

    patrimony =
      patrimony * (1 + monthlyPriceRate) +
      contributionNominal +
      reinvestedNominal;

    cumContributedNominal += contributionNominal;
    cumContributedReal += contributionNominal / cpi;
    cumReinvestedNominal += reinvestedNominal;
    cumReinvestedReal += reinvestedNominal / cpi;

    const nextIncomeNominal = patrimony * monthlyYieldRate;
    const nextIncomeReal = nextIncomeNominal / cpi;
    const dateISO = addMonthsISO(startDate, m);
    const yearNum = m / 12;

    if (monthlyGoal !== null) {
      for (const pct of goalSteps) {
        const threshold = (monthlyGoal * pct) / 100;
        if (!reachedReal.has(pct) && nextIncomeReal + EPSILON >= threshold) {
          reachedReal.set(pct, { month: m, date: dateISO });
        }
        if (
          !reachedNominal.has(pct) &&
          nextIncomeNominal + EPSILON >= threshold
        ) {
          reachedNominal.set(pct, { month: m, date: dateISO });
        }
      }
    }

    const isYearMark = m % 12 === 0;
    const calYear = dateISO.slice(0, 4);
    points.push({
      month: m,
      year: isYearMark ? m / 12 : Number(yearNum.toFixed(2)),
      date: dateISO,
      label: isYearMark ? calYear : formatMonthYear(dateISO),
      tooltipLabel: isYearMark
        ? `Ano ${m / 12} (${formatMonthYear(dateISO)})`
        : formatMonthYear(dateISO),
      nominalPatrimonyBRL: round2(patrimony),
      realPatrimonyBRL: round2(patrimony / cpi),
      nominalMonthlyIncomeBRL: round2(nextIncomeNominal),
      realMonthlyIncomeBRL: round2(nextIncomeReal),
      cumulativeContributedNominalBRL: round2(cumContributedNominal),
      cumulativeContributedRealBRL: round2(cumContributedReal),
      cumulativeReinvestedNominalBRL: round2(cumReinvestedNominal),
      cumulativeReinvestedRealBRL: round2(cumReinvestedReal),
    });
  }

  const yearlyPoints = points.filter((p) => p.month % 12 === 0);
  const last = points[points.length - 1];

  const buildMilestones = (
    map: Map<number, { month: number; date: string }>
  ): DividendGoalMilestone[] => {
    if (monthlyGoal === null) return [];
    return goalSteps.map((pct) => {
      const hit = map.get(pct);
      return {
        pctOfGoal: pct,
        targetMonthlyBRL: round2((monthlyGoal * pct) / 100),
        reachedNow: hit?.month === 0,
        month: hit ? hit.month : null,
        year: hit ? round2(hit.month / 12) : null,
        calendarYear: hit ? Number(hit.date.slice(0, 4)) : null,
        dateLabel: hit ? formatMonthYear(hit.date) : null,
      };
    });
  };

  const requiredPatrimonyForGoalBRL =
    monthlyGoal !== null && annualYieldPct > EPSILON
      ? round2((monthlyGoal * 12) / (annualYieldPct / 100))
      : null;

  const currentProgressPct =
    monthlyGoal !== null
      ? round2(Math.min(999.9, (initialIncome / monthlyGoal) * 100))
      : null;

  return {
    points,
    yearlyPoints,
    milestonesReal: buildMilestones(reachedReal),
    milestonesNominal: buildMilestones(reachedNominal),
    requiredPatrimonyForGoalBRL,
    currentMonthlyIncomeBRL: round2(initialIncome),
    currentProgressPct,
    finalMonthlyIncomeRealBRL: last.realMonthlyIncomeBRL,
    finalMonthlyIncomeNominalBRL: last.nominalMonthlyIncomeBRL,
    finalPatrimonyRealBRL: last.realPatrimonyBRL,
    finalPatrimonyNominalBRL: last.nominalPatrimonyBRL,
  };
}
