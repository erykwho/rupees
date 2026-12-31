import type {
  AssetClassKey,
  CurrencyCode,
  FixedIncomeIndexKey,
  TransactionTypeKey,
} from "./types";

export type PendingLaunchPillar = "LONG_TERM" | "SAVINGS";

export type PendingLaunchSourceKey =
  | "MANUAL"
  | "CONTRIBUTION_PLAN"
  | "TAX_AWARE";

export type PendingSavingsModeKey =
  | "DEPOSIT"
  | "WITHDRAWAL"
  | "TRANSFER"
  | "YIELD_ADJUSTMENT";

export type UnitPriceRecalcLockMode = "KEEP_QUANTITY" | "KEEP_TOTAL";

export const PENDING_LAUNCH_SOURCE_LABELS: Record<
  PendingLaunchSourceKey,
  string
> = {
  MANUAL: "Manual",
  CONTRIBUTION_PLAN: "Plano de Aporte",
  TAX_AWARE: "Rebalanceamento IR",
};

export const PENDING_SAVINGS_MODE_LABELS: Record<
  PendingSavingsModeKey,
  string
> = {
  DEPOSIT: "Aporte",
  WITHDRAWAL: "Resgate",
  TRANSFER: "Transferência",
  YIELD_ADJUSTMENT: "Rendimento",
};

export interface PendingTransactionAssetMeta {
  id: string;
  ticker: string;
  assetClass: AssetClassKey;
  currency: CurrencyCode;
  sector: string;
  fixedIncomeIndex: FixedIncomeIndexKey | null;
  fixedIncomeRate: number | null;
}

export interface PendingTransactionDTO {
  id: string;
  pillar: "LONG_TERM";
  assetId: string;
  type: TransactionTypeKey;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  fixedIncomeRate: number | null;
  scheduledDate: string | null; // ISO "YYYY-MM-DD" or null
  source: PendingLaunchSourceKey;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  asset: PendingTransactionAssetMeta;
  /** Latest cached quote price in native asset currency (no network fetch). */
  liveQuotePrice: number | null;
  liveQuoteUpdatedAt: string | null;
}

export interface PendingSavingsMovementDTO {
  id: string;
  pillar: "SAVINGS";
  mode: PendingSavingsModeKey;
  goalId: string;
  goalName: string;
  vehicleId: string;
  vehicleName: string;
  destGoalId: string | null;
  destGoalName: string | null;
  destVehicleId: string | null;
  destVehicleName: string | null;
  /** Positive for DEPOSIT/WITHDRAWAL/TRANSFER; signed (+/-) for YIELD_ADJUSTMENT. */
  amount: number;
  scheduledDate: string | null; // ISO "YYYY-MM-DD" or null
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PendingLaunchesCounts {
  total: number;
  longTerm: number;
  savings: number;
}

export interface PendingLaunchAssetOption {
  id: string;
  ticker: string;
  assetClass: AssetClassKey;
  currency: CurrencyCode;
  fixedIncomeIndex: FixedIncomeIndexKey | null;
  fixedIncomeRate: number | null;
}

export interface PendingLaunchSavingsGoalOption {
  id: string;
  name: string;
  isEmergencyReserve: boolean;
  isClosed: boolean;
  lastVehicleId: string | null;
}

export interface PendingLaunchSavingsVehicleOption {
  id: string;
  name: string;
  institution: string | null;
  isArchived: boolean;
}

export interface PendingLaunchesPageData {
  counts: PendingLaunchesCounts;
  longTermItems: PendingTransactionDTO[];
  savingsItems: PendingSavingsMovementDTO[];
  assets: PendingLaunchAssetOption[];
  savingsGoals: PendingLaunchSavingsGoalOption[];
  savingsVehicles: PendingLaunchSavingsVehicleOption[];
}

export interface UnitPriceDelta {
  diffAbs: number;
  diffPct: number | null;
  changed: boolean;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Returns true for asset classes that natively trade in fractional shares (US market).
 */
export function supportsFractionalShareRecalc(
  assetClass: AssetClassKey
): boolean {
  return assetClass === "US_STOCK" || assetClass === "US_REIT";
}

/**
 * Normalizes long-term transaction amounts consistently with POST /api/transactions:
 * - BALANCE_ADJUSTMENT preserves positive/negative sign and forces unitPrice = 1.
 * - BUY / SELL enforce positive quantity and totalAmount, deriving missing unitPrice or totalAmount.
 */
export function normalizeLongTermPendingAmounts(input: {
  type: TransactionTypeKey;
  quantity: number;
  unitPrice?: number;
  totalAmount?: number;
}): {
  quantity: number;
  unitPrice: number;
  totalAmount: number;
} {
  const isAdjustment = input.type === "BALANCE_ADJUSTMENT";
  const quantity = isAdjustment ? input.quantity : Math.abs(input.quantity);

  let totalAmount =
    input.totalAmount !== undefined
      ? isAdjustment
        ? input.totalAmount
        : Math.abs(input.totalAmount)
      : 0;
  let unitPrice = input.unitPrice ?? 0;

  if (isAdjustment) {
    const resolvedTotal = totalAmount !== 0 ? totalAmount : quantity;
    return {
      quantity,
      unitPrice: 1,
      totalAmount: roundTo(resolvedTotal, 4),
    };
  }

  if (totalAmount === 0 && unitPrice > 0) {
    totalAmount = quantity * unitPrice;
  } else if (unitPrice === 0 && Math.abs(quantity) > 0) {
    unitPrice = Math.abs(totalAmount / quantity);
  }

  return {
    quantity: roundTo(quantity, 8),
    unitPrice: roundTo(unitPrice, 6),
    totalAmount: roundTo(totalAmount, 4),
  };
}

/**
 * Recomputes dependent fields when the user edits unitPrice during confirmation.
 * - KEEP_QUANTITY (default): updates totalAmount = quantity * unitPrice.
 * - KEEP_TOTAL (fractional US buys by fixed USD amount): updates quantity = totalAmount / unitPrice.
 */
export function recomputeOnUnitPriceChange(input: {
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  lockMode: UnitPriceRecalcLockMode;
}): {
  quantity: number;
  unitPrice: number;
  totalAmount: number;
} {
  const { quantity, unitPrice, totalAmount, lockMode } = input;
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return { quantity, unitPrice, totalAmount };
  }

  if (lockMode === "KEEP_TOTAL") {
    if (Number.isFinite(totalAmount) && totalAmount > 0) {
      return {
        quantity: roundTo(totalAmount / unitPrice, 6),
        unitPrice,
        totalAmount,
      };
    }
    return { quantity, unitPrice, totalAmount };
  }

  if (Number.isFinite(quantity) && quantity !== 0) {
    return {
      quantity,
      unitPrice,
      totalAmount: roundTo(quantity * unitPrice, 2),
    };
  }

  return { quantity, unitPrice, totalAmount };
}

/**
 * Recomputes totalAmount when quantity changes and unitPrice is valid.
 */
export function recomputeOnQuantityChange(input: {
  quantity: number;
  unitPrice: number;
  totalAmount: number;
}): {
  quantity: number;
  unitPrice: number;
  totalAmount: number;
} {
  const { quantity, unitPrice, totalAmount } = input;
  if (
    Number.isFinite(quantity) &&
    Number.isFinite(unitPrice) &&
    quantity !== 0 &&
    unitPrice > 0
  ) {
    return {
      quantity,
      unitPrice,
      totalAmount: roundTo(quantity * unitPrice, 2),
    };
  }
  return { quantity, unitPrice, totalAmount };
}

/**
 * Recomputes unitPrice when totalAmount changes and quantity is non-zero.
 */
export function recomputeOnTotalChange(input: {
  quantity: number;
  unitPrice: number;
  totalAmount: number;
}): {
  quantity: number;
  unitPrice: number;
  totalAmount: number;
} {
  const { quantity, unitPrice, totalAmount } = input;
  if (
    Number.isFinite(quantity) &&
    Number.isFinite(totalAmount) &&
    quantity !== 0 &&
    totalAmount > 0
  ) {
    return {
      quantity,
      unitPrice: roundTo(Math.abs(totalAmount / quantity), 6),
      totalAmount,
    };
  }
  return { quantity, unitPrice, totalAmount };
}

/**
 * Computes absolute and percentage delta between scheduled and confirmed unit price.
 */
export function computeUnitPriceDelta(
  scheduledUnitPrice: number,
  confirmedUnitPrice: number
): UnitPriceDelta {
  if (
    !Number.isFinite(scheduledUnitPrice) ||
    !Number.isFinite(confirmedUnitPrice)
  ) {
    return { diffAbs: 0, diffPct: null, changed: false };
  }

  const diffAbs = roundTo(confirmedUnitPrice - scheduledUnitPrice, 6);
  const changed = Math.abs(diffAbs) >= 1e-6;
  const diffPct =
    scheduledUnitPrice > 0
      ? roundTo((diffAbs / scheduledUnitPrice) * 100, 2)
      : null;

  return { diffAbs, diffPct, changed };
}

/**
 * Converts a YYYY-MM-DD string (or empty/null) into a UTC noon Date or null.
 */
export function parseOptionalScheduledDate(
  raw: string | null | undefined
): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const iso = trimmed.includes("T") ? trimmed : `${trimmed}T12:00:00.000Z`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
