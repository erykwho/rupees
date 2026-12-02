import { THEME_DEFINITIONS, type ThemeId } from "@/lib/themes";
import {
  type SavingsGoalInput,
  type SavingsMovementInput,
  roundMoney,
} from "./savings";
import { addDaysISO, addMonthsISO, toISODate } from "./evolution";

export type SavingsEvolutionRange =
  | "1M"
  | "3M"
  | "6M"
  | "YTD"
  | "1A"
  | "2A"
  | "5A"
  | "ALL";

export type SavingsEvolutionGranularity = "DAILY" | "MONTHLY";

export type SavingsEvolutionChartMode = "TOTAL" | "STACKED" | "BY_GOAL";

export interface SavingsGoalDayMetrics {
  balanceBRL: number;
  netDepositsBRL: number;
  yieldBRL: number;
}

export interface SavingsEvolutionDayPoint {
  date: string; // "YYYY-MM-DD"
  byGoal: Record<string, SavingsGoalDayMetrics>;
}

export interface AggregatedSavingsEvolutionPoint {
  date: string; // "YYYY-MM-DD"
  label: string; // Axis label ("14/03", "14/03/25", or "Mar/25")
  tooltipLabel: string; // Full label ("14/03/2025" or "Mar/2025")
  totalBalanceBRL: number;
  totalNetDepositsBRL: number;
  totalYieldBRL: number;
  /** Signed balance per goal ID on this date. */
  byGoal: Record<string, number>;
  /** Non-negative balance per goal ID for stacked area rendering. */
  byGoalStacked: Record<string, number>;
}

export interface SavingsGoalPeriodBreakdown {
  goalId: string;
  goalName: string;
  isEmergencyReserve: boolean;
  isClosed: boolean;
  targetAmount: number | null;
  currentBalanceBRL: number;
  periodStartBalanceBRL: number;
  periodDeltaBRL: number;
  periodNetDepositsBRL: number;
  periodYieldBRL: number;
  sharePct: number;
}

export interface SavingsEvolutionKpis {
  currentBalanceBRL: number;
  periodStartBalanceBRL: number;
  periodDeltaBRL: number;
  periodDeltaPct: number | null;
  periodNetDepositsBRL: number;
  periodYieldBRL: number;
  totalNetDepositsBRL: number;
  totalYieldBRL: number;
  hasYieldHistory: boolean;
  hasNegativeBalanceInRange: boolean;
  isSubPeriod: boolean;
}

export interface SavingsEvolutionResult {
  eligibleGoals: SavingsGoalInput[];
  activeGoals: SavingsGoalInput[];
  series: AggregatedSavingsEvolutionPoint[];
  kpis: SavingsEvolutionKpis;
  goalBreakdowns: SavingsGoalPeriodBreakdown[];
  firstMovementDate: string | null;
  lastDate: string | null;
}

const EPSILON = 0.005;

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

/**
 * Calm teal accent per theme for the Tomorrow (Caixinhas) pillar and Emergency Reserve.
 */
const SAVINGS_TEAL_ACCENT: Record<ThemeId, string> = {
  light: "#0d9488",
  paper: "#1f7a6c",
  dark: "#6fb3a8",
  dracula: "#8be9fd",
  nord: "#8fbcbb",
};

/**
 * Extra theme-harmonized accents appended after assetClassColors so users with
 * many savings buckets still get crisp, distinct colors in every theme.
 */
const EXTRA_GOAL_PALETTE: Record<ThemeId, readonly string[]> = {
  light: ["#f97316", "#6366f1", "#84cc16", "#e11d48", "#0284c7"],
  paper: ["#c7682e", "#5b6da8", "#6d8c37", "#a63d55", "#245d79"],
  dark: ["#d4956a", "#8d99c7", "#9fb87a", "#cc7a88", "#7da9bf"],
  dracula: ["#f1fa8c", "#ff5555", "#69ff94", "#a4ffff", "#d6acff"],
  nord: ["#d08770", "#bf616a", "#5e81ac", "#ebcb8b", "#b48ead"],
};

export function getSavingsTotalColor(theme: ThemeId): string {
  return SAVINGS_TEAL_ACCENT[theme];
}

/**
 * Returns a deterministic, theme-aware chart color for a savings bucket.
 * The Emergency Reserve always uses the theme's calm teal accent;
 * other buckets cycle through a distinct categorical palette derived from the theme.
 */
export function getSavingsGoalColor(
  goal: Pick<SavingsGoalInput, "isEmergencyReserve">,
  colorIndex: number,
  theme: ThemeId
): string {
  if (goal.isEmergencyReserve) {
    return SAVINGS_TEAL_ACCENT[theme];
  }

  const def = THEME_DEFINITIONS[theme];
  const palette = [
    def.assetClassColors.BR_STOCK,
    def.assetClassColors.US_STOCK,
    def.assetClassColors.BR_FII,
    def.assetClassColors.US_REIT,
    def.assetClassColors.FIXED_INCOME,
    ...EXTRA_GOAL_PALETTE[theme],
  ];
  const safeIndex =
    ((colorIndex % palette.length) + palette.length) % palette.length;
  return palette[safeIndex];
}

function formatDateAxisPTBR(iso: string, includeYear: boolean): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return includeYear ? `${d}/${m}/${y.slice(2)}` : `${d}/${m}`;
}

function formatDateFullPTBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function formatMonthAxisPTBR(ym: string): string {
  const [y, m] = ym.split("-");
  const monthIdx = Number(m) - 1;
  const name = MONTH_NAMES_SHORT[monthIdx] ?? m;
  return `${name}/${y.slice(2)}`;
}

function formatMonthFullPTBR(ym: string): string {
  const [y, m] = ym.split("-");
  const monthIdx = Number(m) - 1;
  const name = MONTH_NAMES_SHORT[monthIdx] ?? m;
  return `${name}/${y}`;
}

function getRangeStartDate(
  lastDate: string,
  range: SavingsEvolutionRange
): string | null {
  switch (range) {
    case "1M":
      return addMonthsISO(lastDate, -1);
    case "3M":
      return addMonthsISO(lastDate, -3);
    case "6M":
      return addMonthsISO(lastDate, -6);
    case "YTD":
      return `${lastDate.slice(0, 4)}-01-01`;
    case "1A":
      return addMonthsISO(lastDate, -12);
    case "2A":
      return addMonthsISO(lastDate, -24);
    case "5A":
      return addMonthsISO(lastDate, -60);
    case "ALL":
      return null;
  }
}

/**
 * Picks a sensible default granularity based on movement history span:
 * monthly snapshots when history covers >= 4 distinct calendar months,
 * daily resolution for shorter histories.
 */
export function getDefaultSavingsEvolutionGranularity(
  movements: ReadonlyArray<Pick<SavingsMovementInput, "date">>,
  referenceDate: Date = new Date()
): SavingsEvolutionGranularity {
  if (movements.length === 0) return "MONTHLY";
  let earliest = toISODate(movements[0].date);
  for (let i = 1; i < movements.length; i++) {
    const d = toISODate(movements[i].date);
    if (d < earliest) earliest = d;
  }
  const today = toISODate(referenceDate);
  const end = today > earliest ? today : earliest;

  const [sy, sm] = earliest.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  const monthSpan = (ey - sy) * 12 + (em - sm) + 1;
  return monthSpan >= 4 ? "MONTHLY" : "DAILY";
}

interface DayGoalDelta {
  netDepositsDelta: number;
  yieldDelta: number;
}

/**
 * Builds a continuous daily balance series across all savings buckets from the
 * earliest movement date through max(referenceDate, latestMovementDate).
 */
export function buildSavingsEvolutionDays(input: {
  goals: ReadonlyArray<SavingsGoalInput>;
  movements: ReadonlyArray<SavingsMovementInput>;
  referenceDate?: Date;
}): SavingsEvolutionDayPoint[] {
  const { goals, movements, referenceDate = new Date() } = input;
  if (movements.length === 0) return [];

  const deltasByDate = new Map<string, Map<string, DayGoalDelta>>();
  const allGoalIds = new Set<string>(goals.map((g) => g.id));
  let firstDate: string | null = null;
  let latestMovementDate: string | null = null;

  for (const m of movements) {
    const isoDate = toISODate(m.date);
    if (!firstDate || isoDate < firstDate) firstDate = isoDate;
    if (!latestMovementDate || isoDate > latestMovementDate) {
      latestMovementDate = isoDate;
    }
    allGoalIds.add(m.goalId);

    let perGoal = deltasByDate.get(isoDate);
    if (!perGoal) {
      perGoal = new Map<string, DayGoalDelta>();
      deltasByDate.set(isoDate, perGoal);
    }
    const current = perGoal.get(m.goalId) ?? {
      netDepositsDelta: 0,
      yieldDelta: 0,
    };
    if (m.type === "YIELD_ADJUSTMENT") {
      current.yieldDelta = roundMoney(current.yieldDelta + m.signedAmount);
    } else {
      current.netDepositsDelta = roundMoney(
        current.netDepositsDelta + m.signedAmount
      );
    }
    perGoal.set(m.goalId, current);
  }

  if (!firstDate || !latestMovementDate) return [];

  const todayIso = toISODate(referenceDate);
  const endDate = todayIso > latestMovementDate ? todayIso : latestMovementDate;

  const running = new Map<string, SavingsGoalDayMetrics>();
  for (const goalId of allGoalIds) {
    running.set(goalId, { balanceBRL: 0, netDepositsBRL: 0, yieldBRL: 0 });
  }

  const points: SavingsEvolutionDayPoint[] = [];
  let cursor = firstDate;

  // Hard safety cap (~40 years) to prevent runaway loops on corrupted dates
  const MAX_DAYS = 15_000;
  let step = 0;

  while (cursor <= endDate && step < MAX_DAYS) {
    const dayDeltas = deltasByDate.get(cursor);
    if (dayDeltas) {
      for (const [goalId, delta] of dayDeltas.entries()) {
        const prev = running.get(goalId) ?? {
          balanceBRL: 0,
          netDepositsBRL: 0,
          yieldBRL: 0,
        };
        const netDepositsBRL = roundMoney(
          prev.netDepositsBRL + delta.netDepositsDelta
        );
        const yieldBRL = roundMoney(prev.yieldBRL + delta.yieldDelta);
        const balanceBRL = roundMoney(netDepositsBRL + yieldBRL);
        running.set(goalId, { balanceBRL, netDepositsBRL, yieldBRL });
      }
    }

    const snapshot: Record<string, SavingsGoalDayMetrics> = {};
    for (const [goalId, metrics] of running.entries()) {
      snapshot[goalId] = { ...metrics };
    }

    points.push({ date: cursor, byGoal: snapshot });
    cursor = addDaysISO(cursor, 1);
    step += 1;
  }

  return points;
}

function getGoalMetrics(
  point: SavingsEvolutionDayPoint | null,
  goalId: string
): SavingsGoalDayMetrics {
  return (
    point?.byGoal[goalId] ?? { balanceBRL: 0, netDepositsBRL: 0, yieldBRL: 0 }
  );
}

/**
 * Computes the complete chart series, period KPIs, and per-bucket breakdown
 * for the Savings Evolution view.
 */
export function aggregateSavingsEvolution(input: {
  goals: ReadonlyArray<SavingsGoalInput>;
  movements: ReadonlyArray<SavingsMovementInput>;
  selectedGoalIds?: ReadonlyArray<string>;
  includeClosedGoals?: boolean;
  range: SavingsEvolutionRange;
  granularity: SavingsEvolutionGranularity;
  referenceDate?: Date;
}): SavingsEvolutionResult {
  const {
    goals,
    movements,
    selectedGoalIds = [],
    includeClosedGoals = false,
    range,
    granularity,
    referenceDate = new Date(),
  } = input;

  // Preserve canonical goal ordering (active first by sortOrder, then closed)
  const orderedGoals = [...goals].sort((a, b) => {
    if (a.isClosed !== b.isClosed) return a.isClosed ? 1 : -1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    if (a.isEmergencyReserve !== b.isEmergencyReserve) {
      return a.isEmergencyReserve ? -1 : 1;
    }
    return a.name.localeCompare(b.name, "pt-BR");
  });

  const hasActiveGoals = orderedGoals.some((g) => !g.isClosed);
  const effectiveIncludeClosed = includeClosedGoals || !hasActiveGoals;

  const eligibleGoals = effectiveIncludeClosed
    ? orderedGoals
    : orderedGoals.filter((g) => !g.isClosed);

  const eligibleSet = new Set(eligibleGoals.map((g) => g.id));
  const validSelection = selectedGoalIds.filter((id) => eligibleSet.has(id));
  const isAllSelected = validSelection.length === 0;
  const candidateGoals = isAllSelected
    ? eligibleGoals
    : eligibleGoals.filter((g) => validSelection.includes(g.id));

  const candidateIds = new Set(candidateGoals.map((g) => g.id));

  // Track which candidate goals actually have any movement history
  const goalsWithMovements = new Set<string>();
  let hasYieldHistory = false;
  for (const m of movements) {
    if (candidateIds.has(m.goalId)) {
      goalsWithMovements.add(m.goalId);
      if (
        m.type === "YIELD_ADJUSTMENT" &&
        Math.abs(m.signedAmount) >= EPSILON
      ) {
        hasYieldHistory = true;
      }
    }
  }

  // When viewing "Todas", omit brand-new empty goals with zero movement history
  // from chart series so the legend and lines stay clean. When explicitly selected,
  // keep the selected goal so the user gets clear context.
  const activeGoals = isAllSelected
    ? candidateGoals.filter((g) => goalsWithMovements.has(g.id))
    : candidateGoals;

  const relevantMovements = movements.filter((m) => candidateIds.has(m.goalId));

  if (relevantMovements.length === 0 || activeGoals.length === 0) {
    return {
      eligibleGoals,
      activeGoals,
      series: [],
      kpis: {
        currentBalanceBRL: 0,
        periodStartBalanceBRL: 0,
        periodDeltaBRL: 0,
        periodDeltaPct: null,
        periodNetDepositsBRL: 0,
        periodYieldBRL: 0,
        totalNetDepositsBRL: 0,
        totalYieldBRL: 0,
        hasYieldHistory: false,
        hasNegativeBalanceInRange: false,
        isSubPeriod: false,
      },
      goalBreakdowns: activeGoals.map((g) => ({
        goalId: g.id,
        goalName: g.name,
        isEmergencyReserve: g.isEmergencyReserve,
        isClosed: g.isClosed,
        targetAmount: g.targetAmount,
        currentBalanceBRL: 0,
        periodStartBalanceBRL: 0,
        periodDeltaBRL: 0,
        periodNetDepositsBRL: 0,
        periodYieldBRL: 0,
        sharePct: 0,
      })),
      firstMovementDate: null,
      lastDate: null,
    };
  }

  const dailyPoints = buildSavingsEvolutionDays({
    goals: activeGoals,
    movements: relevantMovements,
    referenceDate,
  });

  if (dailyPoints.length === 0) {
    return {
      eligibleGoals,
      activeGoals,
      series: [],
      kpis: {
        currentBalanceBRL: 0,
        periodStartBalanceBRL: 0,
        periodDeltaBRL: 0,
        periodDeltaPct: null,
        periodNetDepositsBRL: 0,
        periodYieldBRL: 0,
        totalNetDepositsBRL: 0,
        totalYieldBRL: 0,
        hasYieldHistory: false,
        hasNegativeBalanceInRange: false,
        isSubPeriod: false,
      },
      goalBreakdowns: [],
      firstMovementDate: null,
      lastDate: null,
    };
  }

  const firstMovementDate = dailyPoints[0].date;
  const lastDate = dailyPoints[dailyPoints.length - 1].date;
  const rangeStart = getRangeStartDate(lastDate, range);

  let baselinePoint: SavingsEvolutionDayPoint | null = null;
  const windowPoints: SavingsEvolutionDayPoint[] = [];

  for (const pt of dailyPoints) {
    if (rangeStart && pt.date < rangeStart) {
      baselinePoint = pt;
    } else {
      windowPoints.push(pt);
    }
  }

  const effectivePoints = windowPoints.length > 0 ? windowPoints : dailyPoints;
  const isSubPeriod = Boolean(
    rangeStart && rangeStart > firstMovementDate && baselinePoint
  );
  const spansMultipleYears =
    effectivePoints[0].date.slice(0, 4) !==
    effectivePoints[effectivePoints.length - 1].date.slice(0, 4);

  let hasNegativeBalanceInRange = false;

  const buildAggregatedPoint = (
    pt: SavingsEvolutionDayPoint,
    label: string,
    tooltipLabel: string
  ): AggregatedSavingsEvolutionPoint => {
    let totalBalanceBRL = 0;
    let totalNetDepositsBRL = 0;
    let totalYieldBRL = 0;
    const byGoal: Record<string, number> = {};
    const byGoalStacked: Record<string, number> = {};

    for (const g of activeGoals) {
      const m = getGoalMetrics(pt, g.id);
      totalBalanceBRL += m.balanceBRL;
      totalNetDepositsBRL += m.netDepositsBRL;
      totalYieldBRL += m.yieldBRL;
      byGoal[g.id] = m.balanceBRL;
      byGoalStacked[g.id] = m.balanceBRL > 0 ? m.balanceBRL : 0;
      if (m.balanceBRL < -EPSILON) {
        hasNegativeBalanceInRange = true;
      }
    }

    return {
      date: pt.date,
      label,
      tooltipLabel,
      totalBalanceBRL: roundMoney(totalBalanceBRL),
      totalNetDepositsBRL: roundMoney(totalNetDepositsBRL),
      totalYieldBRL: roundMoney(totalYieldBRL),
      byGoal,
      byGoalStacked,
    };
  };

  const series: AggregatedSavingsEvolutionPoint[] = [];
  if (granularity === "DAILY") {
    for (const pt of effectivePoints) {
      series.push(
        buildAggregatedPoint(
          pt,
          formatDateAxisPTBR(pt.date, spansMultipleYears),
          formatDateFullPTBR(pt.date)
        )
      );
    }
  } else {
    // Group by YYYY-MM, taking the last day of each month (and today for current month)
    const lastByMonth = new Map<string, SavingsEvolutionDayPoint>();
    for (const pt of effectivePoints) {
      lastByMonth.set(pt.date.slice(0, 7), pt);
    }
    for (const [ym, pt] of lastByMonth.entries()) {
      series.push(
        buildAggregatedPoint(pt, formatMonthAxisPTBR(ym), formatMonthFullPTBR(ym))
      );
    }
  }

  const endDay = effectivePoints[effectivePoints.length - 1];
  const baseDay = isSubPeriod ? baselinePoint : null;

  let currentBalanceBRL = 0;
  let periodStartBalanceBRL = 0;
  let totalNetDepositsBRL = 0;
  let totalYieldBRL = 0;
  let baseNetDepositsBRL = 0;
  let baseYieldBRL = 0;
  let positiveTotalForShares = 0;

  const rawBreakdowns = activeGoals.map((goal) => {
    const endM = getGoalMetrics(endDay, goal.id);
    const startM = getGoalMetrics(baseDay, goal.id);

    currentBalanceBRL += endM.balanceBRL;
    periodStartBalanceBRL += startM.balanceBRL;
    totalNetDepositsBRL += endM.netDepositsBRL;
    totalYieldBRL += endM.yieldBRL;
    baseNetDepositsBRL += startM.netDepositsBRL;
    baseYieldBRL += startM.yieldBRL;
    if (endM.balanceBRL > 0) {
      positiveTotalForShares += endM.balanceBRL;
    }

    return {
      goalId: goal.id,
      goalName: goal.name,
      isEmergencyReserve: goal.isEmergencyReserve,
      isClosed: goal.isClosed,
      targetAmount: goal.targetAmount,
      currentBalanceBRL: endM.balanceBRL,
      periodStartBalanceBRL: startM.balanceBRL,
      periodDeltaBRL: roundMoney(endM.balanceBRL - startM.balanceBRL),
      periodNetDepositsBRL: roundMoney(
        endM.netDepositsBRL - startM.netDepositsBRL
      ),
      periodYieldBRL: roundMoney(endM.yieldBRL - startM.yieldBRL),
    };
  });

  currentBalanceBRL = roundMoney(currentBalanceBRL);
  periodStartBalanceBRL = roundMoney(periodStartBalanceBRL);
  totalNetDepositsBRL = roundMoney(totalNetDepositsBRL);
  totalYieldBRL = roundMoney(totalYieldBRL);

  const periodDeltaBRL = roundMoney(currentBalanceBRL - periodStartBalanceBRL);
  const periodNetDepositsBRL = roundMoney(
    totalNetDepositsBRL - baseNetDepositsBRL
  );
  const periodYieldBRL = roundMoney(totalYieldBRL - baseYieldBRL);
  const periodDeltaPct =
    isSubPeriod && periodStartBalanceBRL > EPSILON
      ? roundMoney((periodDeltaBRL / periodStartBalanceBRL) * 100)
      : null;

  const goalBreakdowns: SavingsGoalPeriodBreakdown[] = rawBreakdowns.map(
    (item) => ({
      ...item,
      sharePct:
        positiveTotalForShares > EPSILON && item.currentBalanceBRL > 0
          ? roundMoney((item.currentBalanceBRL / positiveTotalForShares) * 100)
          : 0,
    })
  );

  return {
    eligibleGoals,
    activeGoals,
    series,
    kpis: {
      currentBalanceBRL,
      periodStartBalanceBRL,
      periodDeltaBRL,
      periodDeltaPct,
      periodNetDepositsBRL,
      periodYieldBRL,
      totalNetDepositsBRL,
      totalYieldBRL,
      hasYieldHistory,
      hasNegativeBalanceInRange,
      isSubPeriod,
    },
    goalBreakdowns,
    firstMovementDate,
    lastDate,
  };
}
