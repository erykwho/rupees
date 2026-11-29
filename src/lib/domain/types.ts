import { THEME_DEFINITIONS, type ThemeId } from "@/lib/themes";

export type AssetClassKey =
  | "FIXED_INCOME"
  | "BR_STOCK"
  | "BR_FII"
  | "US_STOCK"
  | "US_REIT"
  | "EMERGENCY_RESERVE";

export type InvestmentClassKey = Exclude<AssetClassKey, "EMERGENCY_RESERVE">;
export type VariableIncomeClassKey = Exclude<
  InvestmentClassKey,
  "FIXED_INCOME"
>;

export type CurrencyCode = "BRL" | "USD";
export type PriceModeKey = "AUTO_YAHOO" | "MANUAL";
export type TransactionTypeKey = "BUY" | "SELL" | "BALANCE_ADJUSTMENT";
export type TickerValidationStatusKey = "VERIFIED" | "PENDING" | "INVALID";
export type AssetThesisStatusKey = "BUY_OK" | "HOLD_ONLY" | "EXIT_PLANNED";
export type AssetReviewAlertStatusKey =
  | "OK"
  | "UNREVIEWED"
  | "REVIEW_DUE"
  | "DRAWDOWN_ALERT";
export type ToleranceBandStatus = "OK" | "UNDER_BAND" | "OVER_BAND";

export interface ToleranceBandConfig {
  absBandPp: number;
  relBandPct: number;
}
export type FixedIncomeIndexKey =
  | "CDI_PCT"
  | "CDI_PLUS"
  | "SELIC_PCT"
  | "SELIC_PLUS"
  | "IPCA_PLUS"
  | "PREFIXED";

export const FIXED_INCOME_INDEXES: FixedIncomeIndexKey[] = [
  "CDI_PCT",
  "CDI_PLUS",
  "SELIC_PCT",
  "SELIC_PLUS",
  "IPCA_PLUS",
  "PREFIXED",
];

export const FIXED_INCOME_INDEX_LABELS: Record<FixedIncomeIndexKey, string> = {
  CDI_PCT: "% do CDI",
  CDI_PLUS: "CDI + taxa",
  SELIC_PCT: "% da Selic",
  SELIC_PLUS: "Selic + taxa",
  IPCA_PLUS: "IPCA + taxa",
  PREFIXED: "Prefixado",
};

export function isFixedIncomeClass(assetClass: AssetClassKey): boolean {
  return assetClass === "FIXED_INCOME" || assetClass === "EMERGENCY_RESERVE";
}

export const INVESTMENT_CLASSES: InvestmentClassKey[] = [
  "FIXED_INCOME",
  "BR_STOCK",
  "BR_FII",
  "US_STOCK",
  "US_REIT",
];

export const VARIABLE_INCOME_CLASSES: VariableIncomeClassKey[] = [
  "BR_STOCK",
  "BR_FII",
  "US_STOCK",
  "US_REIT",
];

export function isVariableIncomeClass(
  cls: AssetClassKey
): cls is VariableIncomeClassKey {
  return (
    cls === "BR_STOCK" ||
    cls === "BR_FII" ||
    cls === "US_STOCK" ||
    cls === "US_REIT"
  );
}

export const ALL_ASSET_CLASSES: AssetClassKey[] = [
  ...INVESTMENT_CLASSES,
  "EMERGENCY_RESERVE",
];

export const ASSET_CLASS_LABELS: Record<AssetClassKey, string> = {
  FIXED_INCOME: "Renda Fixa",
  BR_STOCK: "Ação",
  BR_FII: "FII",
  US_STOCK: "Stock",
  US_REIT: "REIT",
  EMERGENCY_RESERVE: "Reserva",
};

export const ASSET_CLASS_COLORS: Record<AssetClassKey, string> = {
  FIXED_INCOME: "#ec4899", // Rose / Magenta
  BR_STOCK: "#10b981", // Emerald
  BR_FII: "#8b5cf6", // Violet
  US_STOCK: "#0ea5e9", // Sky Blue
  US_REIT: "#f59e0b", // Amber
  EMERGENCY_RESERVE: "#64748b", // Slate
};

export const ASSET_CLASS_COLORS_DARK: Record<AssetClassKey, string> = {
  FIXED_INCOME: "#c77d99", // Muted dusty rose
  BR_STOCK: "#7eb88c", // Soft olive green
  BR_FII: "#a892c9", // Muted lavender
  US_STOCK: "#7da9bf", // Soft slate blue
  US_REIT: "#d2ab67", // Warm ochre
  EMERGENCY_RESERVE: "#8c8478", // Warm stone gray
};

export function getAssetClassColor(
  assetClass: AssetClassKey,
  themeOrIsDark: ThemeId | boolean
): string {
  if (typeof themeOrIsDark === "boolean") {
    return themeOrIsDark
      ? ASSET_CLASS_COLORS_DARK[assetClass]
      : ASSET_CLASS_COLORS[assetClass];
  }
  return THEME_DEFINITIONS[themeOrIsDark].assetClassColors[assetClass];
}

export interface GoalInput {
  fixedIncomePct: number;
  variableIncomePct: number;
  brazilPct: number;
  usaPct: number;
  brStocksPct: number;
  brFiisPct: number;
  usStocksPct: number;
  usReitsPct: number;
  rebalanceAbsBandPp?: number;
  rebalanceRelBandPct?: number;
}

export interface SectorGoalInput {
  id: string;
  assetClass: VariableIncomeClassKey;
  name: string;
  targetPct: number;
}

export interface AssetInput {
  id: string;
  ticker: string;
  assetClass: AssetClassKey;
  sector: string;
  currency: CurrencyCode;
  targetPctInClass: number;
  priceMode: PriceModeKey;
  manualPrice: number | null;
  isActive: boolean;
  tickerValidationStatus?: TickerValidationStatusKey;
  thesisStatus?: AssetThesisStatusKey;
  thesisSummary?: string | null;
  lastReviewedAt?: Date | string | null;
  fixedIncomeIndex?: FixedIncomeIndexKey | null;
  fixedIncomeRate?: number | null;
  maturityDate?: Date | string | null;
  taxExempt?: boolean;
}

export interface TransactionInput {
  id: string;
  assetId: string;
  date: Date | string;
  type: TransactionTypeKey;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  fixedIncomeRate?: number | null;
  notes?: string | null;
}

export interface AssetPosition {
  quantity: number;
  avgPrice: number;
  investedCost: number;
}

export interface AssetSummary {
  id: string;
  ticker: string;
  assetClass: AssetClassKey;
  sector: string;
  currency: CurrencyCode;
  priceMode: PriceModeKey;
  manualPrice: number | null;
  isActive: boolean;
  tickerValidationStatus: TickerValidationStatusKey;
  thesisStatus: AssetThesisStatusKey;
  thesisSummary: string | null;
  lastReviewedAt: string | null;
  reviewStatus: AssetReviewAlertStatusKey;
  reviewNeedsAttention: boolean;
  daysSinceReview: number | null;
  reviewReason: string | null;
  fixedIncomeIndex: FixedIncomeIndexKey | null;
  fixedIncomeRate: number | null;
  maturityDate: string | null;
  taxExempt: boolean;
  targetPctInClass: number;
  globalTargetPct: number;
  quantity: number;
  avgPriceNative: number;
  investedCostNative: number;
  investedCostBRL: number;
  currentPriceNative: number;
  currentPriceBRL: number;
  currentValueBRL: number;
  profitLossBRL: number;
  profitLossPct: number;
  actualPct: number;
  diffPct: number;
  balanceNeededBRL: number;
  quoteUpdatedAt: string | null;
}

export interface ClassSummary {
  assetClass: InvestmentClassKey;
  label: string;
  targetPct: number;
  actualPct: number;
  currentValueBRL: number;
  investedCostBRL: number;
  diffPct: number;
  balanceNeededBRL: number;
  targetSumInClass: number;
  hasSectorGoals: boolean;
  sectorGoalSumInClass: number;
  tolerancePp: number;
  lowerBandPct: number;
  upperBandPct: number;
  bandStatus: ToleranceBandStatus;
  bandBreachPp: number;
}

export interface HierarchyRow {
  key: string;
  label: string;
  group: "MACRO" | "REGION" | "BR" | "US";
  targetPct: number;
  actualPct: number;
  diffPct: number;
  tolerancePp: number;
  lowerBandPct: number;
  upperBandPct: number;
  bandStatus: ToleranceBandStatus;
  bandBreachPp: number;
}

export type SectorCoverageStatus =
  | "UNCOVERED"
  | "UNDER"
  | "EXACT"
  | "OVER"
  | "UNTRACKED";

export interface SectorSummary {
  id: string | null;
  assetClass: AssetClassKey;
  sector: string;
  currentValueBRL: number;
  goalTargetPct: number | null;
  targetPctInClass: number;
  actualPctInClass: number;
  activeAssetCount: number;
  totalAssetCount: number;
  assetTickers: string[];
  diffFromGoalPct: number | null;
  status: SectorCoverageStatus;
}

export interface PortfolioSummary {
  usdBrl: number;
  usdBrlUpdatedAt: string | null;
  totalInvestedValueBRL: number;
  totalCostBasisBRL: number;
  totalProfitLossBRL: number;
  totalProfitLossPct: number;
  emergencyReserveBRL: number;
  grandTotalBRL: number;
  bandConfig: ToleranceBandConfig;
  classes: ClassSummary[];
  hierarchy: HierarchyRow[];
  assets: AssetSummary[];
  sectors: SectorSummary[];
}

export type RebalanceStrategy = "RELATIVE" | "ABSOLUTE";

export interface ContributionSuggestion {
  assetId: string;
  ticker: string;
  assetClass: InvestmentClassKey;
  sector: string;
  currency: CurrencyCode;
  neededBRL: number;
  unitPriceBRL: number;
  unitPriceNative: number;
  investBRL: number;
  investUSD: number;
  suggestedQty: number;
  isFractional: boolean;
  currentFillPct: number;
  postFillPct: number;
  classDiffBeforePp: number;
  classDiffAfterPp: number;
}

export interface ContributionClassImpact {
  assetClass: InvestmentClassKey;
  label: string;
  targetPct: number;
  actualPctBefore: number;
  actualPctAfter: number;
  diffBeforePp: number;
  diffAfterPp: number;
  allocatedBRL: number;
  lowerBandPct: number;
  upperBandPct: number;
  bandStatusBefore: ToleranceBandStatus;
  bandStatusAfter: ToleranceBandStatus;
}

export interface ContributionSectorImpact {
  assetClass: VariableIncomeClassKey;
  sector: string;
  goalTargetPctInClass: number;
  actualPctBeforeInClass: number;
  actualPctAfterInClass: number;
  diffBeforePp: number;
  diffAfterPp: number;
  allocatedBRL: number;
}

export type ContributionSectorWarningReason =
  | "UNCOVERED_UNDERWEIGHT"
  | "ALL_BLOCKED_UNDERWEIGHT"
  | "PRICE_EXCEEDS_BUDGET";

export interface ContributionSectorWarning {
  assetClass: VariableIncomeClassKey;
  sector: string;
  goalTargetPctInClass: number;
  actualPctInClass: number;
  reason: ContributionSectorWarningReason;
  message: string;
}

export interface ContributionPlanResult {
  amountBRL: number;
  totalAllocatedBRL: number;
  remainingBRL: number;
  usdBrl: number;
  strategy: RebalanceStrategy;
  respectSectorGoals: boolean;
  suggestions: ContributionSuggestion[];
  classImpacts: ContributionClassImpact[];
  sectorImpacts: ContributionSectorImpact[];
  sectorWarnings: ContributionSectorWarning[];
  thesisBlockedTickers: string[];
  totalDriftBeforePp: number;
  totalDriftAfterPp: number;
}

export function getYahooSymbol(ticker: string, assetClass: AssetClassKey): string | null {
  if (assetClass === "FIXED_INCOME" || assetClass === "EMERGENCY_RESERVE") {
    return null;
  }
  const clean = ticker.trim().toUpperCase();
  if (assetClass === "BR_STOCK" || assetClass === "BR_FII") {
    return clean.endsWith(".SA") ? clean : `${clean}.SA`;
  }
  return clean;
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatUSD(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatCurrency(value: number, currency: CurrencyCode): string {
  return currency === "USD" ? formatUSD(value) : formatBRL(value);
}

export function formatPct(value: number, digits = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toLocaleString("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`;
}

export function formatQty(value: number, assetClass?: AssetClassKey): string {
  const safe = Number.isFinite(value) ? value : 0;
  const isFractional =
    assetClass === "US_STOCK" ||
    assetClass === "US_REIT" ||
    !Number.isInteger(safe);
  return safe.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: isFractional ? 5 : 0,
  });
}
