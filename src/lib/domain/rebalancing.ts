import {
  ASSET_CLASS_LABELS,
  INVESTMENT_CLASSES,
  type AssetSummary,
  type ContributionClassImpact,
  type ContributionPlanResult,
  type ContributionSuggestion,
  type InvestmentClassKey,
  type PortfolioSummary,
  type RebalanceStrategy,
} from "./types";

const EPSILON = 1e-8;
export const US_MIN_INVEST_USD = 5;

export interface WaterFillingItem {
  id: string;
  currentValue: number;
  weight: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isFractionalAssetClass(assetClass: InvestmentClassKey): boolean {
  return (
    assetClass === "US_STOCK" ||
    assetClass === "US_REIT" ||
    assetClass === "FIXED_INCOME"
  );
}

function getMinAmountBRL(
  asset: Pick<AssetSummary, "assetClass" | "currentPriceBRL">,
  usdBrl: number
): number {
  if (asset.assetClass === "US_STOCK" || asset.assetClass === "US_REIT") {
    return US_MIN_INVEST_USD * usdBrl;
  }
  if (asset.assetClass === "FIXED_INCOME") {
    return 1;
  }
  return asset.currentPriceBRL;
}

/**
 * Exact O(m log m) proportional water-filling solver (minimizes chi-squared
 * relative deviation sum_i (1/w_i) * (v_i + x_i - L * w_i)^2 subject to
 * x_i >= 0 and sum_i x_i = budget).
 *
 * Works seamlessly even when all items are currently over-allocated or when
 * budget exceeds all deficits (surplus is distributed proportionally to weights).
 */
export function solveRelativeWaterFilling(
  items: ReadonlyArray<WaterFillingItem>,
  budget: number
): Map<string, number> {
  const result = new Map<string, number>();
  for (const item of items) {
    result.set(item.id, 0);
  }

  const valid = items.filter((item) => item.weight > EPSILON);
  if (valid.length === 0 || budget <= EPSILON) {
    return result;
  }

  const sorted = valid
    .map((item) => ({
      ...item,
      ratio: item.currentValue / item.weight,
    }))
    .sort((a, b) => {
      if (Math.abs(a.ratio - b.ratio) > EPSILON) {
        return a.ratio - b.ratio;
      }
      if (Math.abs(b.weight - a.weight) > EPSILON) {
        return b.weight - a.weight;
      }
      return a.id.localeCompare(b.id);
    });

  let cumW = 0;
  let cumV = 0;
  let waterLevel = 0;
  let activeCount = sorted.length;

  for (let k = 0; k < sorted.length; k++) {
    cumW += sorted[k].weight;
    cumV += sorted[k].currentValue;

    if (k === sorted.length - 1) {
      waterLevel = (cumV + budget) / cumW;
      activeCount = sorted.length;
      break;
    }

    const nextRatio = sorted[k + 1].ratio;
    const costToNext = nextRatio * cumW - cumV;
    if (costToNext >= budget - EPSILON) {
      waterLevel = (cumV + budget) / cumW;
      activeCount = k + 1;
      break;
    }
  }

  for (let i = 0; i < activeCount; i++) {
    const item = sorted[i];
    const alloc = Math.max(0, waterLevel * item.weight - item.currentValue);
    result.set(item.id, alloc);
  }

  return result;
}

/**
 * Exact O(m log m) absolute-deficit L2 water-filling solver.
 *
 * While budget does not exceed the sum of positive deficits d_i = w_i * futureTotal - v_i,
 * allocates x_i = max(0, d_i - lambda) so the largest BRL gaps shrink equally.
 * Any surplus beyond positive deficits (or when all eligible items are already
 * over-allocated) is distributed via proportional water-filling so excess cash
 * never creates equal-split distortions.
 */
export function solveAbsoluteWaterFilling(
  items: ReadonlyArray<WaterFillingItem>,
  budget: number,
  futureTotal: number
): Map<string, number> {
  const result = new Map<string, number>();
  for (const item of items) {
    result.set(item.id, 0);
  }

  const valid = items.filter((item) => item.weight > EPSILON);
  if (valid.length === 0 || budget <= EPSILON) {
    return result;
  }

  const withDeficit = valid.map((item) => {
    const deficit = item.weight * futureTotal - item.currentValue;
    return {
      ...item,
      deficit,
      posDeficit: Math.max(0, deficit),
    };
  });

  const totalPosDeficit = withDeficit.reduce((sum, i) => sum + i.posDeficit, 0);

  if (totalPosDeficit > EPSILON && budget <= totalPosDeficit + EPSILON) {
    const positive = withDeficit
      .filter((i) => i.posDeficit > EPSILON)
      .sort((a, b) => {
        if (Math.abs(b.posDeficit - a.posDeficit) > EPSILON) {
          return b.posDeficit - a.posDeficit;
        }
        if (Math.abs(b.weight - a.weight) > EPSILON) {
          return b.weight - a.weight;
        }
        return a.id.localeCompare(b.id);
      });

    let cumD = 0;
    let lambda = 0;
    let activeCount = positive.length;

    for (let k = 0; k < positive.length; k++) {
      cumD += positive[k].posDeficit;
      const count = k + 1;
      const nextD = k === positive.length - 1 ? 0 : positive[k + 1].posDeficit;
      const costToNext = cumD - count * nextD;

      if (k === positive.length - 1 || costToNext >= budget - EPSILON) {
        lambda = Math.max(0, (cumD - budget) / count);
        activeCount = count;
        break;
      }
    }

    for (let i = 0; i < activeCount; i++) {
      const item = positive[i];
      result.set(item.id, Math.max(0, item.posDeficit - lambda));
    }

    return result;
  }

  // Cover all positive deficits first, then distribute remaining surplus proportionally
  for (const item of withDeficit) {
    if (item.posDeficit > EPSILON) {
      result.set(item.id, item.posDeficit);
    }
  }

  const surplus = Math.max(0, budget - totalPosDeficit);
  if (surplus > EPSILON) {
    const postItems: WaterFillingItem[] = withDeficit.map((item) => ({
      id: item.id,
      currentValue: item.currentValue + (result.get(item.id) ?? 0),
      weight: item.weight,
    }));
    const extra = solveRelativeWaterFilling(postItems, surplus);
    for (const [id, add] of extra.entries()) {
      result.set(id, (result.get(id) ?? 0) + add);
    }
  }

  return result;
}

function solveWaterFilling(
  items: ReadonlyArray<WaterFillingItem>,
  budget: number,
  strategy: RebalanceStrategy,
  futureTotal: number
): Map<string, number> {
  return strategy === "ABSOLUTE"
    ? solveAbsoluteWaterFilling(items, budget, futureTotal)
    : solveRelativeWaterFilling(items, budget);
}

interface EligibleAssetEntry {
  asset: AssetSummary & { assetClass: InvestmentClassKey };
  weight: number;
  minAmountBRL: number;
  isFractional: boolean;
}

interface ClassPool {
  assetClass: InvestmentClassKey;
  currentValue: number;
  weight: number;
  assets: EligibleAssetEntry[];
  minCostBRL: number;
  viabilityFloorBRL: number;
}

function buildClassPools(
  summary: PortfolioSummary,
  eligibleAssets: EligibleAssetEntry[],
  strategy: RebalanceStrategy,
  futureTotalBRL: number
): ClassPool[] {
  const classSummaryMap = new Map(summary.classes.map((c) => [c.assetClass, c]));
  const grouped = new Map<InvestmentClassKey, EligibleAssetEntry[]>();

  for (const entry of eligibleAssets) {
    const list = grouped.get(entry.asset.assetClass);
    if (list) list.push(entry);
    else grouped.set(entry.asset.assetClass, [entry]);
  }

  const pools: ClassPool[] = [];
  for (const [assetClass, assets] of grouped.entries()) {
    const cls = classSummaryMap.get(assetClass);
    if (!cls || cls.targetPct <= EPSILON) continue;

    const sortedAssets = [...assets].sort((a, b) => {
      if (strategy === "ABSOLUTE") {
        const defA = a.weight * futureTotalBRL - a.asset.currentValueBRL;
        const defB = b.weight * futureTotalBRL - b.asset.currentValueBRL;
        if (Math.abs(defB - defA) > EPSILON) return defB - defA;
      }
      const ratioA = a.asset.currentValueBRL / a.weight;
      const ratioB = b.asset.currentValueBRL / b.weight;
      if (Math.abs(ratioA - ratioB) > EPSILON) return ratioA - ratioB;
      if (Math.abs(b.weight - a.weight) > EPSILON) return b.weight - a.weight;
      return a.asset.ticker.localeCompare(b.asset.ticker);
    });

    const minCostBRL = Math.min(...sortedAssets.map((a) => a.minAmountBRL));
    const hasFractional = sortedAssets.some((a) => a.isFractional);
    const viabilityFloorBRL = hasFractional ? minCostBRL : 0.5 * minCostBRL;

    pools.push({
      assetClass,
      currentValue: cls.currentValueBRL,
      weight: cls.targetPct / 100,
      assets: sortedAssets,
      minCostBRL,
      viabilityFloorBRL,
    });
  }

  return pools;
}

function solveStage1Classes(
  pools: ClassPool[],
  amountBRL: number,
  maxClasses: number,
  strategy: RebalanceStrategy,
  futureTotalBRL: number
): { fundedPools: ClassPool[]; classBudgets: Map<InvestmentClassKey, number> } {
  let activePools = [...pools];

  while (activePools.length > 0) {
    const items: WaterFillingItem[] = activePools.map((p) => ({
      id: p.assetClass,
      currentValue: p.currentValue,
      weight: p.weight,
    }));
    const allocMap = solveWaterFilling(items, amountBRL, strategy, futureTotalBRL);

    const funded = activePools.filter(
      (p) => (allocMap.get(p.assetClass) ?? 0) > EPSILON
    );
    if (funded.length === 0) {
      return { fundedPools: [], classBudgets: new Map() };
    }

    // Cap active classes to maxAssets so every funded class gets at least 1 asset slot
    if (funded.length > maxClasses) {
      const prioritized = [...funded].sort((a, b) => {
        const allocA = allocMap.get(a.assetClass) ?? 0;
        const allocB = allocMap.get(b.assetClass) ?? 0;
        if (strategy === "ABSOLUTE") {
          if (Math.abs(allocB - allocA) > EPSILON) return allocB - allocA;
        }
        const ratioA = a.currentValue / a.weight;
        const ratioB = b.currentValue / b.weight;
        if (Math.abs(ratioA - ratioB) > EPSILON) return ratioA - ratioB;
        if (Math.abs(allocB - allocA) > EPSILON) return allocB - allocA;
        return b.weight - a.weight;
      });
      activePools = prioritized.slice(0, maxClasses);
      continue;
    }

    // Prune any funded class whose allocation falls below its viability floor
    // when multiple classes are funded
    if (funded.length > 1) {
      const infeasible = funded.filter(
        (p) => (allocMap.get(p.assetClass) ?? 0) < p.viabilityFloorBRL - EPSILON
      );
      if (infeasible.length > 0) {
        infeasible.sort((a, b) => {
          const scoreA = (allocMap.get(a.assetClass) ?? 0) / a.minCostBRL;
          const scoreB = (allocMap.get(b.assetClass) ?? 0) / b.minCostBRL;
          return scoreA - scoreB;
        });
        const dropClass = infeasible[0].assetClass;
        activePools = funded.filter((p) => p.assetClass !== dropClass);
        continue;
      }
    }

    const classBudgets = new Map<InvestmentClassKey, number>();
    for (const p of funded) {
      classBudgets.set(p.assetClass, allocMap.get(p.assetClass) ?? 0);
    }
    return { fundedPools: funded, classBudgets };
  }

  return { fundedPools: [], classBudgets: new Map() };
}

function evaluateIntraClassError(
  pool: ClassPool,
  selectedCount: number,
  classBudget: number,
  strategy: RebalanceStrategy,
  futureTotalBRL: number
): number {
  const chosen = pool.assets.slice(0, selectedCount);
  const chosenItems: WaterFillingItem[] = chosen.map((entry) => ({
    id: entry.asset.id,
    currentValue: entry.asset.currentValueBRL,
    weight: entry.weight,
  }));
  const allocMap = solveWaterFilling(
    chosenItems,
    classBudget,
    strategy,
    futureTotalBRL
  );

  if (strategy === "ABSOLUTE") {
    return pool.assets.reduce((sum, entry) => {
      const alloc = allocMap.get(entry.asset.id) ?? 0;
      const diff =
        entry.asset.currentValueBRL + alloc - entry.weight * futureTotalBRL;
      return sum + diff * diff;
    }, 0);
  }

  // Weighted chi-squared objective against ideal class-level fill target
  const totalClassEligibleW = pool.assets.reduce((s, a) => s + a.weight, 0);
  const totalClassEligibleV = pool.assets.reduce(
    (s, a) => s + a.asset.currentValueBRL,
    0
  );
  const idealLevel =
    totalClassEligibleW > EPSILON
      ? (totalClassEligibleV + classBudget) / totalClassEligibleW
      : 0;

  return pool.assets.reduce((sum, entry) => {
    const alloc = allocMap.get(entry.asset.id) ?? 0;
    const diff = entry.asset.currentValueBRL + alloc - entry.weight * idealLevel;
    return sum + (diff * diff) / entry.weight;
  }, 0);
}

function allocateSlotsAndStage2(
  fundedPools: ClassPool[],
  classBudgets: Map<InvestmentClassKey, number>,
  maxAssets: number,
  strategy: RebalanceStrategy,
  futureTotalBRL: number
): Array<{ entry: EligibleAssetEntry; targetAllocBRL: number }> {
  const slots = new Map<InvestmentClassKey, number>();
  for (const pool of fundedPools) {
    slots.set(pool.assetClass, 1);
  }

  let usedSlots = fundedPools.length;

  // Greedily assign remaining slots to whichever class gains the largest error reduction
  while (usedSlots < maxAssets) {
    let bestClass: InvestmentClassKey | null = null;
    let bestGain = EPSILON;

    for (const pool of fundedPools) {
      const currentSlots = slots.get(pool.assetClass) ?? 0;
      if (currentSlots >= pool.assets.length) continue;

      const budget = classBudgets.get(pool.assetClass) ?? 0;
      if (budget <= EPSILON) continue;

      const errNow = evaluateIntraClassError(
        pool,
        currentSlots,
        budget,
        strategy,
        futureTotalBRL
      );
      const errNext = evaluateIntraClassError(
        pool,
        currentSlots + 1,
        budget,
        strategy,
        futureTotalBRL
      );
      const gain = errNow - errNext;

      if (gain > bestGain) {
        bestGain = gain;
        bestClass = pool.assetClass;
      }
    }

    if (!bestClass) break;
    slots.set(bestClass, (slots.get(bestClass) ?? 0) + 1);
    usedSlots += 1;
  }

  const selected: Array<{ entry: EligibleAssetEntry; targetAllocBRL: number }> =
    [];

  for (const pool of fundedPools) {
    const count = slots.get(pool.assetClass) ?? 0;
    const budget = classBudgets.get(pool.assetClass) ?? 0;
    if (count <= 0 || budget <= EPSILON) continue;

    const chosen = pool.assets.slice(0, count);
    const allocMap = solveWaterFilling(
      chosen.map((e) => ({
        id: e.asset.id,
        currentValue: e.asset.currentValueBRL,
        weight: e.weight,
      })),
      budget,
      strategy,
      futureTotalBRL
    );

    for (const entry of chosen) {
      const alloc = allocMap.get(entry.asset.id) ?? 0;
      if (alloc > EPSILON) {
        selected.push({ entry, targetAllocBRL: alloc });
      }
    }
  }

  return selected;
}

function discretizeAndSweep(
  selected: Array<{ entry: EligibleAssetEntry; targetAllocBRL: number }>,
  amountBRL: number
): Map<string, number> {
  const invested = new Map<string, number>();
  for (const item of selected) {
    invested.set(item.entry.asset.id, 0);
  }

  if (selected.length === 0 || amountBRL <= EPSILON) {
    return invested;
  }

  // Pass 1: initial floor for B3 integer shares, exact rounded target for fractional assets
  let allocated = 0;
  for (const { entry, targetAllocBRL } of selected) {
    if (entry.isFractional) {
      if (targetAllocBRL >= entry.minAmountBRL - EPSILON) {
        const val = round2(targetAllocBRL);
        invested.set(entry.asset.id, val);
        allocated = round2(allocated + val);
      }
    } else {
      const qty = Math.floor(
        (targetAllocBRL + EPSILON) / entry.asset.currentPriceBRL
      );
      const val = round2(qty * entry.asset.currentPriceBRL);
      invested.set(entry.asset.id, val);
      allocated = round2(allocated + val);
    }
  }

  // Guard against 1-2 cent rounding overflow above amountBRL
  if (allocated > amountBRL + EPSILON) {
    const overflow = round2(allocated - amountBRL);
    const adjustable = selected
      .filter(
        ({ entry }) =>
          entry.isFractional &&
          (invested.get(entry.asset.id) ?? 0) - overflow >=
            entry.minAmountBRL - EPSILON
      )
      .sort(
        (a, b) =>
          (invested.get(b.entry.asset.id) ?? 0) -
          (invested.get(a.entry.asset.id) ?? 0)
      );
    if (adjustable.length > 0) {
      const id = adjustable[0].entry.asset.id;
      invested.set(id, round2((invested.get(id) ?? 0) - overflow));
      allocated = round2(allocated - overflow);
    }
  }

  let rem = Math.max(0, round2(amountBRL - allocated));

  const b3Items = selected.filter(({ entry }) => !entry.isFractional);
  const fractionalItems = selected.filter(({ entry }) => entry.isFractional);

  // Pass 2: B3 strict-improvement rounding (buy +1 share iff residual gap > half share price)
  while (rem > EPSILON && b3Items.length > 0) {
    let bestItem: (typeof b3Items)[number] | null = null;
    let bestScore = EPSILON;

    for (const item of b3Items) {
      const price = item.entry.asset.currentPriceBRL;
      if (price > rem + EPSILON) continue;
      const curInvest = invested.get(item.entry.asset.id) ?? 0;
      const residual = item.targetAllocBRL - curInvest;
      if (residual <= 0.5 * price + EPSILON) continue;

      const score = (2 * residual - price) / item.entry.weight;
      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }

    if (!bestItem) break;
    const price = bestItem.entry.asset.currentPriceBRL;
    const id = bestItem.entry.asset.id;
    invested.set(id, round2((invested.get(id) ?? 0) + price));
    allocated = round2(allocated + price);
    rem = Math.max(0, round2(amountBRL - allocated));
  }

  // Pass 3: Fractional remainder sweep via relative water-filling (eliminates leftover cash)
  if (rem >= 0.01 - EPSILON && fractionalItems.length > 0) {
    const fundedFractional = fractionalItems.filter(
      ({ entry }) => (invested.get(entry.asset.id) ?? 0) > EPSILON
    );
    const sweepTargets =
      fundedFractional.length > 0
        ? fundedFractional
        : fractionalItems.filter(
            ({ entry }) => entry.minAmountBRL <= rem + EPSILON
          );

    if (sweepTargets.length > 0) {
      const wfItems: WaterFillingItem[] = sweepTargets.map(({ entry }) => ({
        id: entry.asset.id,
        currentValue:
          entry.asset.currentValueBRL + (invested.get(entry.asset.id) ?? 0),
        weight: entry.weight,
      }));
      const extraMap = solveRelativeWaterFilling(wfItems, rem);

      let extraSum = 0;
      const extras: Array<{ id: string; add: number }> = [];
      for (const { entry } of sweepTargets) {
        const rawAdd = extraMap.get(entry.asset.id) ?? 0;
        const prev = invested.get(entry.asset.id) ?? 0;
        if (prev <= EPSILON && rawAdd < entry.minAmountBRL - EPSILON) {
          continue;
        }
        const add = round2(rawAdd);
        if (add > 0) {
          extras.push({ id: entry.asset.id, add });
          extraSum = round2(extraSum + add);
        }
      }

      // Absorb rounding cent dust cleanly without exceeding rem
      const centDiff = round2(rem - extraSum);
      if (extras.length > 0 && Math.abs(centDiff) >= 0.01 - EPSILON) {
        if (centDiff > 0) {
          extras[0].add = round2(extras[0].add + centDiff);
        } else {
          const trimTarget = extras.find((e) => e.add + centDiff >= 0);
          if (trimTarget) {
            trimTarget.add = round2(trimTarget.add + centDiff);
          }
        }
      }

      for (const { id, add } of extras) {
        if (add > 0) {
          invested.set(id, round2((invested.get(id) ?? 0) + add));
          allocated = round2(allocated + add);
        }
      }
      rem = Math.max(0, round2(amountBRL - allocated));
    }
  }

  // Pass 4: B3-only remainder sweep when no fractional asset was funded
  const hasFundedFractional = fractionalItems.some(
    ({ entry }) => (invested.get(entry.asset.id) ?? 0) > EPSILON
  );
  if (!hasFundedFractional && rem > EPSILON && b3Items.length > 0) {
    while (rem > EPSILON) {
      let bestItem: (typeof b3Items)[number] | null = null;
      let bestPostRatio = Number.POSITIVE_INFINITY;
      let bestResidual = Number.NEGATIVE_INFINITY;

      for (const item of b3Items) {
        const price = item.entry.asset.currentPriceBRL;
        if (price > rem + EPSILON) continue;
        const curInvest = invested.get(item.entry.asset.id) ?? 0;
        const qualifies =
          allocated <= EPSILON || curInvest < item.targetAllocBRL - EPSILON;
        if (!qualifies) continue;

        const postRatio =
          (item.entry.asset.currentValueBRL + curInvest + price) /
          item.entry.weight;
        const residual = item.targetAllocBRL - curInvest;

        if (
          postRatio < bestPostRatio - EPSILON ||
          (Math.abs(postRatio - bestPostRatio) <= EPSILON &&
            residual > bestResidual)
        ) {
          bestPostRatio = postRatio;
          bestResidual = residual;
          bestItem = item;
        }
      }

      if (!bestItem) break;
      const price = bestItem.entry.asset.currentPriceBRL;
      const id = bestItem.entry.asset.id;
      invested.set(id, round2((invested.get(id) ?? 0) + price));
      allocated = round2(allocated + price);
      rem = Math.max(0, round2(amountBRL - allocated));
    }
  }

  return invested;
}

function buildClassImpacts(
  summary: PortfolioSummary,
  allocatedByClass: Map<InvestmentClassKey, number>,
  totalAllocatedBRL: number
): {
  classImpacts: ContributionClassImpact[];
  totalDriftBeforePp: number;
  totalDriftAfterPp: number;
} {
  const totalBefore = summary.totalInvestedValueBRL;
  const totalAfter = totalBefore + totalAllocatedBRL;
  const classSummaryMap = new Map(summary.classes.map((c) => [c.assetClass, c]));

  let driftBeforeAbsSum = 0;
  let driftAfterAbsSum = 0;

  const classImpacts: ContributionClassImpact[] = INVESTMENT_CLASSES.map(
    (assetClass) => {
      const cls = classSummaryMap.get(assetClass);
      const currentVal = cls?.currentValueBRL ?? 0;
      const targetPct = cls?.targetPct ?? 0;
      const allocatedBRL = round2(allocatedByClass.get(assetClass) ?? 0);

      const actualPctBefore =
        totalBefore > EPSILON ? (currentVal / totalBefore) * 100 : 0;
      const actualPctAfter =
        totalAfter > EPSILON
          ? ((currentVal + allocatedBRL) / totalAfter) * 100
          : 0;

      const diffBeforePp = actualPctBefore - targetPct;
      const diffAfterPp = actualPctAfter - targetPct;

      if (totalBefore > EPSILON) {
        driftBeforeAbsSum += Math.abs(diffBeforePp);
      }
      if (totalAfter > EPSILON) {
        driftAfterAbsSum += Math.abs(diffAfterPp);
      }

      return {
        assetClass,
        label: ASSET_CLASS_LABELS[assetClass],
        targetPct: round2(targetPct),
        actualPctBefore: round2(actualPctBefore),
        actualPctAfter: round2(actualPctAfter),
        diffBeforePp: round2(diffBeforePp),
        diffAfterPp: round2(diffAfterPp),
        allocatedBRL,
      };
    }
  );

  return {
    classImpacts,
    totalDriftBeforePp: round2(driftBeforeAbsSum / 2),
    totalDriftAfterPp: round2(driftAfterAbsSum / 2),
  };
}

export function computeContributionPlan(params: {
  summary: PortfolioSummary;
  amountBRL: number;
  maxAssets: number;
  ignoredClasses?: InvestmentClassKey[];
  ignoredTickers?: string[];
  strategy?: RebalanceStrategy;
}): ContributionPlanResult {
  const {
    summary,
    amountBRL,
    maxAssets,
    ignoredClasses = [],
    ignoredTickers = [],
    strategy = "RELATIVE",
  } = params;

  const safeAmount = Math.max(0, round2(amountBRL));
  const safeMax = Math.max(1, Math.min(20, Math.floor(maxAssets)));
  const ignoredClassSet = new Set<string>(ignoredClasses);
  const ignoredTickerSet = new Set(
    ignoredTickers.map((t) => t.trim().toUpperCase())
  );
  const futureTotalBRL = summary.totalInvestedValueBRL + safeAmount;

  if (safeAmount <= EPSILON) {
    const { classImpacts, totalDriftBeforePp, totalDriftAfterPp } =
      buildClassImpacts(summary, new Map(), 0);
    return {
      amountBRL: 0,
      totalAllocatedBRL: 0,
      remainingBRL: 0,
      usdBrl: summary.usdBrl,
      strategy,
      suggestions: [],
      classImpacts,
      totalDriftBeforePp,
      totalDriftAfterPp,
    };
  }

  // Filter active investment assets with valid target, valid price, and affordable minimum lot
  const eligibleAssets: EligibleAssetEntry[] = summary.assets
    .filter((a): a is AssetSummary & { assetClass: InvestmentClassKey } => {
      if (a.assetClass === "EMERGENCY_RESERVE") return false;
      if (!a.isActive) return false;
      if (a.globalTargetPct <= EPSILON) return false;
      if (a.currentPriceBRL <= EPSILON) return false;
      if (ignoredClassSet.has(a.assetClass)) return false;
      if (ignoredTickerSet.has(a.ticker.toUpperCase())) return false;
      return true;
    })
    .map((asset) => {
      const minAmountBRL = getMinAmountBRL(asset, summary.usdBrl);
      return {
        asset,
        weight: asset.globalTargetPct / 100,
        minAmountBRL,
        isFractional: isFractionalAssetClass(asset.assetClass),
      };
    })
    .filter((entry) => entry.minAmountBRL <= safeAmount + EPSILON);

  if (eligibleAssets.length === 0) {
    const { classImpacts, totalDriftBeforePp, totalDriftAfterPp } =
      buildClassImpacts(summary, new Map(), 0);
    return {
      amountBRL: safeAmount,
      totalAllocatedBRL: 0,
      remainingBRL: safeAmount,
      usdBrl: summary.usdBrl,
      strategy,
      suggestions: [],
      classImpacts,
      totalDriftBeforePp,
      totalDriftAfterPp,
    };
  }

  // Stage 1 + Stage 2: Hierarchical Water-Filling (Class -> Asset)
  const initialPools = buildClassPools(
    summary,
    eligibleAssets,
    strategy,
    futureTotalBRL
  );
  const { fundedPools, classBudgets } = solveStage1Classes(
    initialPools,
    safeAmount,
    safeMax,
    strategy,
    futureTotalBRL
  );
  let selected = allocateSlotsAndStage2(
    fundedPools,
    classBudgets,
    safeMax,
    strategy,
    futureTotalBRL
  );

  // Asset-level infeasibility pruning on the selected set (guaranteed <= safeMax iterations)
  while (selected.length > 1) {
    const unfundable = selected.filter(({ entry, targetAllocBRL }) => {
      const floorThreshold = entry.isFractional
        ? entry.minAmountBRL
        : 0.5 * entry.asset.currentPriceBRL;
      return targetAllocBRL < floorThreshold - EPSILON;
    });

    if (unfundable.length === 0) break;

    unfundable.sort(
      (a, b) =>
        a.targetAllocBRL / a.entry.minAmountBRL -
        b.targetAllocBRL / b.entry.minAmountBRL
    );
    const dropId = unfundable[0].entry.asset.id;
    const narrowedEntries = selected
      .filter((s) => s.entry.asset.id !== dropId)
      .map((s) => s.entry);

    const narrowedPools = buildClassPools(
      summary,
      narrowedEntries,
      strategy,
      futureTotalBRL
    );
    const reStage1 = solveStage1Classes(
      narrowedPools,
      safeAmount,
      narrowedEntries.length,
      strategy,
      futureTotalBRL
    );
    selected = allocateSlotsAndStage2(
      reStage1.fundedPools,
      reStage1.classBudgets,
      narrowedEntries.length,
      strategy,
      futureTotalBRL
    );
  }

  // Discretization + optimal B3 rounding + fractional/B3 remainder sweep
  const investedMap = discretizeAndSweep(selected, safeAmount);

  const allocatedByClass = new Map<InvestmentClassKey, number>();
  let totalAllocatedBRL = 0;

  for (const { entry } of selected) {
    const investBRL = round2(investedMap.get(entry.asset.id) ?? 0);
    if (investBRL <= EPSILON) continue;
    totalAllocatedBRL = round2(totalAllocatedBRL + investBRL);
    allocatedByClass.set(
      entry.asset.assetClass,
      round2((allocatedByClass.get(entry.asset.assetClass) ?? 0) + investBRL)
    );
  }

  const { classImpacts, totalDriftBeforePp, totalDriftAfterPp } =
    buildClassImpacts(summary, allocatedByClass, totalAllocatedBRL);
  const impactByClass = new Map(classImpacts.map((c) => [c.assetClass, c]));

  const suggestions: ContributionSuggestion[] = [];
  for (const { entry } of selected) {
    const { asset, isFractional } = entry;
    const investBRL = round2(investedMap.get(asset.id) ?? 0);
    if (investBRL <= EPSILON) continue;

    const unitPriceBRL = asset.currentPriceBRL;
    const futureAssetTarget = (asset.globalTargetPct / 100) * futureTotalBRL;
    const neededBRL = round2(futureAssetTarget - asset.currentValueBRL);

    const suggestedQty =
      unitPriceBRL > EPSILON
        ? isFractional
          ? Number((investBRL / unitPriceBRL).toFixed(6))
          : Math.round(investBRL / unitPriceBRL)
        : 0;
    const investUSD =
      summary.usdBrl > EPSILON ? round2(investBRL / summary.usdBrl) : 0;

    const currentFillPct =
      futureAssetTarget > EPSILON
        ? round2((asset.currentValueBRL / futureAssetTarget) * 100)
        : 100;
    const postFillPct =
      futureAssetTarget > EPSILON
        ? round2(((asset.currentValueBRL + investBRL) / futureAssetTarget) * 100)
        : 100;

    const classImpact = impactByClass.get(asset.assetClass);

    suggestions.push({
      assetId: asset.id,
      ticker: asset.ticker,
      assetClass: asset.assetClass,
      currency: asset.currency,
      neededBRL,
      unitPriceBRL: round2(unitPriceBRL),
      unitPriceNative: asset.currentPriceNative,
      investBRL,
      investUSD,
      suggestedQty,
      isFractional,
      currentFillPct,
      postFillPct,
      classDiffBeforePp: classImpact?.diffBeforePp ?? 0,
      classDiffAfterPp: classImpact?.diffAfterPp ?? 0,
    });
  }

  suggestions.sort((a, b) => {
    if (Math.abs(b.investBRL - a.investBRL) > EPSILON) {
      return b.investBRL - a.investBRL;
    }
    if (Math.abs(a.currentFillPct - b.currentFillPct) > EPSILON) {
      return a.currentFillPct - b.currentFillPct;
    }
    return a.ticker.localeCompare(b.ticker);
  });

  return {
    amountBRL: safeAmount,
    totalAllocatedBRL,
    remainingBRL: round2(Math.max(0, safeAmount - totalAllocatedBRL)),
    usdBrl: summary.usdBrl,
    strategy,
    suggestions,
    classImpacts,
    totalDriftBeforePp,
    totalDriftAfterPp,
  };
}

/**
 * Selects the top `limit` underweight assets for the Home dashboard widget.
 *
 * Uses iterative class-interleaved selection with virtual fill-ratio updates:
 * once an asset is picked, its balanceNeededBRL is added to its class's virtual
 * coverage so other underweight classes naturally take turns instead of being
 * starved by a single class with many tickers.
 */
export function computeNextRebalanceAssets(
  summary: PortfolioSummary,
  limit = 3
): AssetSummary[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  if (safeLimit === 0) return [];

  const classMap = new Map(summary.classes.map((c) => [c.assetClass, c]));
  const remainingByClass = new Map<
    InvestmentClassKey,
    Array<AssetSummary & { assetClass: InvestmentClassKey }>
  >();

  for (const a of summary.assets) {
    if (a.assetClass === "EMERGENCY_RESERVE") continue;
    if (!a.isActive) continue;
    if (a.globalTargetPct <= EPSILON) continue;
    if (a.balanceNeededBRL <= EPSILON) continue;

    const list = remainingByClass.get(a.assetClass);
    const typed = a as AssetSummary & { assetClass: InvestmentClassKey };
    if (list) list.push(typed);
    else remainingByClass.set(a.assetClass, [typed]);
  }

  // Sort assets inside each class by lowest fill ratio, tie-breaking by largest BRL deficit
  for (const list of remainingByClass.values()) {
    list.sort((a, b) => {
      const ratioA = a.currentValueBRL / (a.globalTargetPct / 100);
      const ratioB = b.currentValueBRL / (b.globalTargetPct / 100);
      if (Math.abs(ratioA - ratioB) > EPSILON) return ratioA - ratioB;
      if (Math.abs(b.balanceNeededBRL - a.balanceNeededBRL) > EPSILON) {
        return b.balanceNeededBRL - a.balanceNeededBRL;
      }
      return a.ticker.localeCompare(b.ticker);
    });
  }

  const virtualCoveredByClass = new Map<InvestmentClassKey, number>();
  const picked: AssetSummary[] = [];

  while (picked.length < safeLimit) {
    const activeClasses = Array.from(remainingByClass.entries())
      .filter(([, list]) => list.length > 0)
      .map(([assetClass]) => {
        const cls = classMap.get(assetClass);
        const weight = (cls?.targetPct ?? 0) / 100;
        const covered = virtualCoveredByClass.get(assetClass) ?? 0;
        const currentVal = cls?.currentValueBRL ?? 0;
        const remDeficit = (cls?.balanceNeededBRL ?? 0) - covered;
        const virtualRatio =
          weight > EPSILON
            ? (currentVal + covered) / weight
            : Number.POSITIVE_INFINITY;
        return {
          assetClass,
          remDeficit,
          virtualRatio,
          initialDeficit: cls?.balanceNeededBRL ?? 0,
        };
      });

    if (activeClasses.length === 0) break;

    activeClasses.sort((a, b) => {
      const aHasDeficit = a.remDeficit > EPSILON ? 1 : 0;
      const bHasDeficit = b.remDeficit > EPSILON ? 1 : 0;
      if (aHasDeficit !== bHasDeficit) return bHasDeficit - aHasDeficit;
      if (Math.abs(a.virtualRatio - b.virtualRatio) > EPSILON) {
        return a.virtualRatio - b.virtualRatio;
      }
      if (Math.abs(b.remDeficit - a.remDeficit) > EPSILON) {
        return b.remDeficit - a.remDeficit;
      }
      return b.initialDeficit - a.initialDeficit;
    });

    const chosenClass = activeClasses[0].assetClass;
    const queue = remainingByClass.get(chosenClass);
    const nextAsset = queue?.shift();
    if (!nextAsset) break;

    picked.push(nextAsset);
    virtualCoveredByClass.set(
      chosenClass,
      (virtualCoveredByClass.get(chosenClass) ?? 0) + nextAsset.balanceNeededBRL
    );
  }

  return picked;
}
