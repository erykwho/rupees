import {
  ASSET_CLASS_LABELS,
  type AssetClassKey,
  type AssetThesisStatusKey,
  type CurrencyCode,
  FIXED_INCOME_INDEX_LABELS,
  type FixedIncomeIndexKey,
  type PriceModeKey,
  type TransactionTypeKey,
  type VariableIncomeClassKey,
  formatCurrency,
  formatPct,
  formatQty,
} from "./types";
import { ASSET_THESIS_STATUS_LABELS } from "./asset-thesis";
import {
  SAVINGS_MOVEMENT_TYPE_LABELS,
  type SavingsMovementTypeKey,
} from "./savings";
import {
  PENSION_MOVEMENT_TYPE_LABELS,
  PENSION_PLAN_TYPE_LABELS,
  PENSION_PRICE_MODE_LABELS,
  PENSION_RECURRENCE_MODE_LABELS,
  PENSION_TAX_REGIME_SHORT_LABELS,
  type PensionMovementTypeKey,
  type PensionPlanTypeKey,
  type PensionPriceModeKey,
  type PensionRecurrenceModeKey,
  type PensionSharesSourceKey,
  type PensionTaxRegimeKey,
  formatCnpj,
} from "./pension";
import { formatMonthShortPtBR } from "./monthly-budget";
import { MASKED_BRL, MASKED_QTY, MASKED_USD } from "../privacy";

export type AuditEntityTypeKey =
  | "ASSET"
  | "TRANSACTION"
  | "GOAL"
  | "SECTOR_GOAL"
  | "SAVINGS_GOAL"
  | "SAVINGS_MOVEMENT"
  | "PENSION_PLAN"
  | "PENSION_MOVEMENT"
  | "MONTHLY_BUDGET";

export type AuditPillarFilter = "ALL" | "LONG_TERM" | "SAVINGS" | "MONTHLY";

export const LONG_TERM_AUDIT_ENTITY_TYPES: AuditEntityTypeKey[] = [
  "ASSET",
  "TRANSACTION",
  "GOAL",
  "SECTOR_GOAL",
  "PENSION_PLAN",
  "PENSION_MOVEMENT",
];

export const SAVINGS_AUDIT_ENTITY_TYPES: AuditEntityTypeKey[] = [
  "SAVINGS_GOAL",
  "SAVINGS_MOVEMENT",
];

export const MONTHLY_AUDIT_ENTITY_TYPES: AuditEntityTypeKey[] = [
  "MONTHLY_BUDGET",
];

export type AuditActionKey = "CREATE" | "UPDATE" | "DELETE" | "REVERT";

export const AUDIT_ENTITY_LABELS: Record<AuditEntityTypeKey, string> = {
  ASSET: "Carteira",
  TRANSACTION: "Lançamentos",
  GOAL: "Alocação",
  SECTOR_GOAL: "Setores",
  SAVINGS_GOAL: "Caixinhas",
  SAVINGS_MOVEMENT: "Mov. Caixinhas",
  PENSION_PLAN: "Previdência",
  PENSION_MOVEMENT: "Mov. Previdência",
  MONTHLY_BUDGET: "Caixa do Mês",
};

export const AUDIT_ACTION_LABELS: Record<AuditActionKey, string> = {
  CREATE: "Criação",
  UPDATE: "Edição",
  DELETE: "Exclusão",
  REVERT: "Reversão",
};

export const TRANSACTION_TYPE_LABELS: Record<TransactionTypeKey, string> = {
  BUY: "Compra",
  SELL: "Venda",
  BALANCE_ADJUSTMENT: "Ajuste de saldo",
};

export const PRICE_MODE_LABELS: Record<PriceModeKey, string> = {
  AUTO_YAHOO: "Automático (Yahoo)",
  MANUAL: "Manual",
};

export interface TransactionSnapshot {
  id: string;
  assetId: string;
  assetTicker: string;
  assetClass: AssetClassKey;
  currency: CurrencyCode;
  date: string;
  type: TransactionTypeKey;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  fixedIncomeRate?: number | null;
  notes: string | null;
}

export interface AssetSnapshot {
  id: string;
  ticker: string;
  assetClass: AssetClassKey;
  sector: string;
  currency: CurrencyCode;
  targetPctInClass: number;
  priceMode: PriceModeKey;
  manualPrice: number | null;
  isActive: boolean;
  thesisStatus?: AssetThesisStatusKey;
  thesisSummary?: string | null;
  lastReviewedAt?: string | null;
  fixedIncomeIndex?: FixedIncomeIndexKey | null;
  fixedIncomeRate?: number | null;
  maturityDate?: string | null;
  taxExempt?: boolean;
  cascadeTransactions?: TransactionSnapshot[];
}

export interface GoalSnapshot {
  id: string;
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

export interface SectorGoalSnapshot {
  id: string;
  assetClass: VariableIncomeClassKey;
  name: string;
  targetPct: number;
}

export interface SavingsGoalSnapshot {
  id: string;
  name: string;
  targetAmount: number | null;
  targetDate: string | null;
  isEmergencyReserve: boolean;
  isClosed: boolean;
  sortOrder: number;
}

export interface SavingsMovementLegSnapshot {
  id: string;
  goalId: string;
  goalName: string;
  vehicleId: string;
  vehicleName: string;
  date: string;
  type: SavingsMovementTypeKey;
  signedAmount: number;
  transferGroupId: string | null;
  notes: string | null;
}

export interface SavingsMovementSnapshot extends SavingsMovementLegSnapshot {
  counterpart?: SavingsMovementLegSnapshot | null;
}

export interface PensionPlanSnapshot {
  id: string;
  name: string;
  institution: string | null;
  planType: PensionPlanTypeKey;
  taxRegime: PensionTaxRegimeKey;
  isCorporate: boolean;
  employerName: string | null;
  vestingPct: number | null;
  fundCnpj: string | null;
  fundSubClassId: string;
  fundName: string | null;
  priceMode: PensionPriceModeKey;
  manualQuotaPrice: number | null;
  autoContributionEnabled: boolean;
  recurrenceMode: PensionRecurrenceModeKey;
  autoContributionDay: number | null;
  autoEmployeeAmountBRL: number | null;
  autoEmployerAmountBRL: number | null;
  autoContributionStartDate: string | null;
  isArchived: boolean;
  notes: string | null;
}

export interface PensionMovementSnapshot {
  id: string;
  planId: string;
  planName: string;
  date: string;
  taxDate: string | null;
  type: PensionMovementTypeKey;
  amountBRL: number;
  employeeCostBRL: number | null;
  employerCostBRL: number | null;
  shares: number | null;
  quotaPrice: number | null;
  sharesSource: PensionSharesSourceKey;
  recurringPeriodKey: string | null;
  notes: string | null;
}

export interface MonthlyBudgetSnapshot {
  id: string;
  year: number;
  month: number;
  checkingBalance: number;
  reportDate: string;
  notes: string | null;
}

export type AuditSnapshot =
  | AssetSnapshot
  | TransactionSnapshot
  | GoalSnapshot
  | SectorGoalSnapshot
  | SavingsGoalSnapshot
  | SavingsMovementSnapshot
  | PensionPlanSnapshot
  | PensionMovementSnapshot
  | MonthlyBudgetSnapshot;

export interface AuditDiffField {
  key: string;
  label: string;
  before: string | null;
  after: string | null;
  sensitive: boolean;
}

export interface AuditEventDTO {
  id: string;
  entityType: AuditEntityTypeKey;
  entityId: string;
  entityLabel: string;
  action: AuditActionKey;
  beforeState: AuditSnapshot | null;
  afterState: AuditSnapshot | null;
  revertsEventId: string | null;
  isReverted: boolean;
  canRevert: boolean;
  cannotRevertReason: string | null;
  createdAt: string;
}

export interface UndoRedoWatermark {
  id: string | null;
  createdAt: string;
}

export interface UndoRedoEntryDTO {
  id: string;
  entityType: AuditEntityTypeKey;
  entityId: string;
  entityLabel: string;
  action: AuditActionKey;
  beforeState: AuditSnapshot | null;
  afterState: AuditSnapshot | null;
  revertsEventId: string | null;
  canRevert: boolean;
  cannotRevertReason: string | null;
  createdAt: string;
}

export interface UndoRedoStackResponse {
  watermark: UndoRedoWatermark;
  undoStack: UndoRedoEntryDTO[];
  redoStack: UndoRedoEntryDTO[];
}

export interface EntityRevertibleTips {
  undoTipId: string | null;
  redoTipId: string | null;
}

export interface RevertEligibility {
  canRevert: boolean;
  reason: string | null;
}

export interface RevertEligibilityInput {
  entityType: AuditEntityTypeKey;
  action: AuditActionKey;
  beforeState: AuditSnapshot | null;
  afterState: AuditSnapshot | null;
  isLatestForEntity: boolean;
  isReverted: boolean;
  currentEntityExists: boolean;
  parentAssetExists?: boolean;
  tickerConflictExists?: boolean;
  currentAssetTransactionIds?: string[];
  sectorNameConflictExists?: boolean;
  sectorHasLinkedAssets?: boolean;
  savingsGoalNameConflictExists?: boolean;
  savingsGoalHasMovements?: boolean;
  savingsParentsExist?: boolean;
  pensionPlanNameConflictExists?: boolean;
  pensionPlanHasMovements?: boolean;
  pensionParentPlanExists?: boolean;
}

function formatMaskedCurrency(
  value: number | null | undefined,
  currency: CurrencyCode,
  isPrivate: boolean
): string | null {
  if (value === null || value === undefined) return null;
  if (isPrivate) {
    return currency === "USD" ? MASKED_USD : MASKED_BRL;
  }
  return formatCurrency(value, currency);
}

function formatMaskedQty(
  value: number | null | undefined,
  assetClass: AssetClassKey | undefined,
  isPrivate: boolean
): string | null {
  if (value === null || value === undefined) return null;
  if (isPrivate) return MASKED_QTY;
  return formatQty(value, assetClass);
}

function formatDatePtBR(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null;
  const datePart = isoDate.slice(0, 10);
  const [y, m, d] = datePart.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

function numbersEqual(a: number | null | undefined, b: number | null | undefined): boolean {
  if (a === null || a === undefined) return b === null || b === undefined;
  if (b === null || b === undefined) return false;
  return Math.abs(a - b) < 1e-8;
}

export function computeAuditDiffs(
  entityType: AuditEntityTypeKey,
  beforeState: AuditSnapshot | null,
  afterState: AuditSnapshot | null,
  options?: { isPrivate?: boolean }
): AuditDiffField[] {
  const isPrivate = options?.isPrivate ?? false;

  if (entityType === "ASSET") {
    const before = beforeState as AssetSnapshot | null;
    const after = afterState as AssetSnapshot | null;
    const currency = after?.currency ?? before?.currency ?? "BRL";
    const diffs: AuditDiffField[] = [];

    const pushIfChanged = (
      key: string,
      label: string,
      rawEqual: boolean,
      beforeStr: string | null,
      afterStr: string | null,
      sensitive = false
    ) => {
      if (before && after && rawEqual) return;
      if (beforeStr === null && afterStr === null) return;
      diffs.push({ key, label, before: beforeStr, after: afterStr, sensitive });
    };

    pushIfChanged(
      "ticker",
      "Ticker",
      before?.ticker === after?.ticker,
      before?.ticker ?? null,
      after?.ticker ?? null
    );
    pushIfChanged(
      "assetClass",
      "Classe",
      before?.assetClass === after?.assetClass,
      before ? ASSET_CLASS_LABELS[before.assetClass] : null,
      after ? ASSET_CLASS_LABELS[after.assetClass] : null
    );
    pushIfChanged(
      "sector",
      "Setor",
      before?.sector === after?.sector,
      before?.sector ?? null,
      after?.sector ?? null
    );
    pushIfChanged(
      "targetPctInClass",
      "Meta na classe",
      numbersEqual(before?.targetPctInClass, after?.targetPctInClass),
      before ? formatPct(before.targetPctInClass, 1) : null,
      after ? formatPct(after.targetPctInClass, 1) : null
    );
    pushIfChanged(
      "priceMode",
      "Modo de preço",
      before?.priceMode === after?.priceMode,
      before ? PRICE_MODE_LABELS[before.priceMode] : null,
      after ? PRICE_MODE_LABELS[after.priceMode] : null
    );
    pushIfChanged(
      "manualPrice",
      "Preço manual",
      numbersEqual(before?.manualPrice, after?.manualPrice),
      formatMaskedCurrency(before?.manualPrice, currency, isPrivate),
      formatMaskedCurrency(after?.manualPrice, currency, isPrivate),
      true
    );
    pushIfChanged(
      "isActive",
      "Status",
      before?.isActive === after?.isActive,
      before ? (before.isActive ? "Ativo" : "Inativo") : null,
      after ? (after.isActive ? "Ativo" : "Inativo") : null
    );
    pushIfChanged(
      "thesisStatus",
      "Status da tese",
      (before?.thesisStatus ?? "BUY_OK") === (after?.thesisStatus ?? "BUY_OK"),
      before?.thesisStatus
        ? ASSET_THESIS_STATUS_LABELS[before.thesisStatus]
        : null,
      after?.thesisStatus
        ? ASSET_THESIS_STATUS_LABELS[after.thesisStatus]
        : null
    );
    pushIfChanged(
      "thesisSummary",
      "Resumo da tese",
      (before?.thesisSummary ?? null) === (after?.thesisSummary ?? null),
      before?.thesisSummary ?? null,
      after?.thesisSummary ?? null
    );
    pushIfChanged(
      "lastReviewedAt",
      "Última revisão",
      (before?.lastReviewedAt ?? null) === (after?.lastReviewedAt ?? null),
      before?.lastReviewedAt ?? null,
      after?.lastReviewedAt ?? null
    );
    pushIfChanged(
      "fixedIncomeIndex",
      "Indexador",
      (before?.fixedIncomeIndex ?? null) === (after?.fixedIncomeIndex ?? null),
      before?.fixedIncomeIndex
        ? FIXED_INCOME_INDEX_LABELS[before.fixedIncomeIndex]
        : null,
      after?.fixedIncomeIndex
        ? FIXED_INCOME_INDEX_LABELS[after.fixedIncomeIndex]
        : null
    );
    pushIfChanged(
      "fixedIncomeRate",
      "Taxa padrão",
      numbersEqual(before?.fixedIncomeRate ?? null, after?.fixedIncomeRate ?? null),
      before?.fixedIncomeRate != null ? formatPct(before.fixedIncomeRate, 2) : null,
      after?.fixedIncomeRate != null ? formatPct(after.fixedIncomeRate, 2) : null
    );
    pushIfChanged(
      "maturityDate",
      "Vencimento",
      (before?.maturityDate ?? null) === (after?.maturityDate ?? null),
      before?.maturityDate ?? null,
      after?.maturityDate ?? null
    );
    pushIfChanged(
      "taxExempt",
      "Isento de IR",
      Boolean(before?.taxExempt) === Boolean(after?.taxExempt),
      before ? (before.taxExempt ? "Sim" : "Não") : null,
      after ? (after.taxExempt ? "Sim" : "Não") : null
    );

    const beforeCascade = before?.cascadeTransactions?.length ?? 0;
    const afterCascade = after?.cascadeTransactions?.length ?? 0;
    if (beforeCascade > 0 || afterCascade > 0) {
      diffs.push({
        key: "cascadeTransactions",
        label: "Lançamentos vinculados",
        before:
          beforeCascade > 0
            ? `${beforeCascade} lançamento${beforeCascade === 1 ? "" : "s"}`
            : null,
        after:
          afterCascade > 0
            ? `${afterCascade} lançamento${afterCascade === 1 ? "" : "s"}`
            : null,
        sensitive: false,
      });
    }

    return diffs;
  }

  if (entityType === "TRANSACTION") {
    const before = beforeState as TransactionSnapshot | null;
    const after = afterState as TransactionSnapshot | null;
    const currency = after?.currency ?? before?.currency ?? "BRL";
    const assetClass = after?.assetClass ?? before?.assetClass;
    const diffs: AuditDiffField[] = [];

    const pushIfChanged = (
      key: string,
      label: string,
      rawEqual: boolean,
      beforeStr: string | null,
      afterStr: string | null,
      sensitive = false
    ) => {
      if (before && after && rawEqual) return;
      if (beforeStr === null && afterStr === null) return;
      diffs.push({ key, label, before: beforeStr, after: afterStr, sensitive });
    };

    pushIfChanged(
      "assetTicker",
      "Ativo",
      before?.assetId === after?.assetId && before?.assetTicker === after?.assetTicker,
      before?.assetTicker ?? null,
      after?.assetTicker ?? null
    );
    pushIfChanged(
      "type",
      "Tipo",
      before?.type === after?.type,
      before ? TRANSACTION_TYPE_LABELS[before.type] : null,
      after ? TRANSACTION_TYPE_LABELS[after.type] : null
    );
    pushIfChanged(
      "date",
      "Data",
      before?.date?.slice(0, 10) === after?.date?.slice(0, 10),
      formatDatePtBR(before?.date),
      formatDatePtBR(after?.date)
    );
    pushIfChanged(
      "quantity",
      "Quantidade",
      numbersEqual(before?.quantity, after?.quantity),
      formatMaskedQty(before?.quantity, before?.assetClass ?? assetClass, isPrivate),
      formatMaskedQty(after?.quantity, after?.assetClass ?? assetClass, isPrivate),
      true
    );
    pushIfChanged(
      "unitPrice",
      "Preço unitário",
      numbersEqual(before?.unitPrice, after?.unitPrice),
      formatMaskedCurrency(before?.unitPrice, before?.currency ?? currency, isPrivate),
      formatMaskedCurrency(after?.unitPrice, after?.currency ?? currency, isPrivate),
      true
    );
    pushIfChanged(
      "totalAmount",
      "Valor total",
      numbersEqual(before?.totalAmount, after?.totalAmount),
      formatMaskedCurrency(before?.totalAmount, before?.currency ?? currency, isPrivate),
      formatMaskedCurrency(after?.totalAmount, after?.currency ?? currency, isPrivate),
      true
    );
    pushIfChanged(
      "notes",
      "Observações",
      (before?.notes ?? "") === (after?.notes ?? ""),
      before?.notes ?? null,
      after?.notes ?? null
    );

    return diffs;
  }

  if (entityType === "SECTOR_GOAL") {
    const before = beforeState as SectorGoalSnapshot | null;
    const after = afterState as SectorGoalSnapshot | null;
    const diffs: AuditDiffField[] = [];

    const pushIfChanged = (
      key: string,
      label: string,
      rawEqual: boolean,
      beforeStr: string | null,
      afterStr: string | null
    ) => {
      if (before && after && rawEqual) return;
      if (beforeStr === null && afterStr === null) return;
      diffs.push({
        key,
        label,
        before: beforeStr,
        after: afterStr,
        sensitive: false,
      });
    };

    pushIfChanged(
      "assetClass",
      "Classe",
      before?.assetClass === after?.assetClass,
      before ? ASSET_CLASS_LABELS[before.assetClass] : null,
      after ? ASSET_CLASS_LABELS[after.assetClass] : null
    );
    pushIfChanged(
      "name",
      "Setor",
      before?.name === after?.name,
      before?.name ?? null,
      after?.name ?? null
    );
    pushIfChanged(
      "targetPct",
      "Meta na classe",
      numbersEqual(before?.targetPct, after?.targetPct),
      before ? formatPct(before.targetPct, 1) : null,
      after ? formatPct(after.targetPct, 1) : null
    );

    return diffs;
  }

  if (entityType === "SAVINGS_GOAL") {
    const before = beforeState as SavingsGoalSnapshot | null;
    const after = afterState as SavingsGoalSnapshot | null;
    const diffs: AuditDiffField[] = [];

    const pushIfChanged = (
      key: string,
      label: string,
      rawEqual: boolean,
      beforeStr: string | null,
      afterStr: string | null,
      sensitive = false
    ) => {
      if (before && after && rawEqual) return;
      if (beforeStr === null && afterStr === null) return;
      diffs.push({ key, label, before: beforeStr, after: afterStr, sensitive });
    };

    pushIfChanged(
      "name",
      "Caixinha",
      before?.name === after?.name,
      before?.name ?? null,
      after?.name ?? null
    );
    pushIfChanged(
      "targetAmount",
      "Valor-alvo",
      numbersEqual(before?.targetAmount, after?.targetAmount),
      before?.targetAmount != null
        ? formatMaskedCurrency(before.targetAmount, "BRL", isPrivate)
        : before
          ? "Sem meta"
          : null,
      after?.targetAmount != null
        ? formatMaskedCurrency(after.targetAmount, "BRL", isPrivate)
        : after
          ? "Sem meta"
          : null,
      true
    );
    pushIfChanged(
      "targetDate",
      "Prazo",
      (before?.targetDate ?? null) === (after?.targetDate ?? null),
      before ? (formatDatePtBR(before.targetDate) ?? "Sem prazo") : null,
      after ? (formatDatePtBR(after.targetDate) ?? "Sem prazo") : null
    );
    pushIfChanged(
      "isEmergencyReserve",
      "Reserva de emergência",
      Boolean(before?.isEmergencyReserve) === Boolean(after?.isEmergencyReserve),
      before ? (before.isEmergencyReserve ? "Sim" : "Não") : null,
      after ? (after.isEmergencyReserve ? "Sim" : "Não") : null
    );
    pushIfChanged(
      "isClosed",
      "Status",
      Boolean(before?.isClosed) === Boolean(after?.isClosed),
      before ? (before.isClosed ? "Encerrada" : "Ativa") : null,
      after ? (after.isClosed ? "Encerrada" : "Ativa") : null
    );

    return diffs;
  }

  if (entityType === "SAVINGS_MOVEMENT") {
    const before = beforeState as SavingsMovementSnapshot | null;
    const after = afterState as SavingsMovementSnapshot | null;
    const diffs: AuditDiffField[] = [];

    const pushIfChanged = (
      key: string,
      label: string,
      rawEqual: boolean,
      beforeStr: string | null,
      afterStr: string | null,
      sensitive = false
    ) => {
      if (before && after && rawEqual) return;
      if (beforeStr === null && afterStr === null) return;
      diffs.push({ key, label, before: beforeStr, after: afterStr, sensitive });
    };

    const isTransfer = Boolean(
      before?.counterpart ||
        after?.counterpart ||
        before?.type === "TRANSFER_OUT" ||
        after?.type === "TRANSFER_OUT"
    );

    pushIfChanged(
      "type",
      "Tipo",
      before?.type === after?.type && Boolean(before?.counterpart) === Boolean(after?.counterpart),
      before
        ? before.counterpart
          ? "Transferência"
          : SAVINGS_MOVEMENT_TYPE_LABELS[before.type]
        : null,
      after
        ? after.counterpart
          ? "Transferência"
          : SAVINGS_MOVEMENT_TYPE_LABELS[after.type]
        : null
    );

    pushIfChanged(
      "goalName",
      isTransfer ? "Origem (caixinha)" : "Caixinha",
      before?.goalId === after?.goalId && before?.goalName === after?.goalName,
      before?.goalName ?? null,
      after?.goalName ?? null
    );
    pushIfChanged(
      "vehicleName",
      isTransfer ? "Origem (produto)" : "Produto",
      before?.vehicleId === after?.vehicleId &&
        before?.vehicleName === after?.vehicleName,
      before?.vehicleName ?? null,
      after?.vehicleName ?? null
    );

    if (isTransfer) {
      pushIfChanged(
        "destGoalName",
        "Destino (caixinha)",
        before?.counterpart?.goalId === after?.counterpart?.goalId &&
          before?.counterpart?.goalName === after?.counterpart?.goalName,
        before?.counterpart?.goalName ?? null,
        after?.counterpart?.goalName ?? null
      );
      pushIfChanged(
        "destVehicleName",
        "Destino (produto)",
        before?.counterpart?.vehicleId === after?.counterpart?.vehicleId &&
          before?.counterpart?.vehicleName === after?.counterpart?.vehicleName,
        before?.counterpart?.vehicleName ?? null,
        after?.counterpart?.vehicleName ?? null
      );
    }

    pushIfChanged(
      "date",
      "Data",
      before?.date?.slice(0, 10) === after?.date?.slice(0, 10),
      formatDatePtBR(before?.date),
      formatDatePtBR(after?.date)
    );
    pushIfChanged(
      "signedAmount",
      "Valor",
      numbersEqual(before?.signedAmount, after?.signedAmount),
      before
        ? formatMaskedCurrency(
            isTransfer ? Math.abs(before.signedAmount) : before.signedAmount,
            "BRL",
            isPrivate
          )
        : null,
      after
        ? formatMaskedCurrency(
            isTransfer ? Math.abs(after.signedAmount) : after.signedAmount,
            "BRL",
            isPrivate
          )
        : null,
      true
    );
    pushIfChanged(
      "notes",
      "Observações",
      (before?.notes ?? "") === (after?.notes ?? ""),
      before?.notes ?? null,
      after?.notes ?? null
    );

    return diffs;
  }

  if (entityType === "PENSION_PLAN") {
    const before = beforeState as PensionPlanSnapshot | null;
    const after = afterState as PensionPlanSnapshot | null;
    const diffs: AuditDiffField[] = [];

    const pushIfChanged = (
      key: string,
      label: string,
      same: boolean,
      beforeStr: string | null,
      afterStr: string | null,
      sensitive = false
    ) => {
      if (before && after && same) return;
      if (!before && afterStr === null) return;
      if (!after && beforeStr === null) return;
      diffs.push({ key, label, before: beforeStr, after: afterStr, sensitive });
    };

    pushIfChanged("name", "Nome", before?.name === after?.name, before?.name ?? null, after?.name ?? null);
    pushIfChanged(
      "institution",
      "Instituição",
      (before?.institution ?? "") === (after?.institution ?? ""),
      before?.institution ?? null,
      after?.institution ?? null
    );
    pushIfChanged(
      "planType",
      "Modalidade",
      before?.planType === after?.planType,
      before ? PENSION_PLAN_TYPE_LABELS[before.planType] : null,
      after ? PENSION_PLAN_TYPE_LABELS[after.planType] : null
    );
    pushIfChanged(
      "taxRegime",
      "Tributação",
      before?.taxRegime === after?.taxRegime,
      before ? PENSION_TAX_REGIME_SHORT_LABELS[before.taxRegime] : null,
      after ? PENSION_TAX_REGIME_SHORT_LABELS[after.taxRegime] : null
    );
    pushIfChanged(
      "fundCnpj",
      "CNPJ do Fundo",
      (before?.fundCnpj ?? "") === (after?.fundCnpj ?? ""),
      before?.fundCnpj ? formatCnpj(before.fundCnpj) : null,
      after?.fundCnpj ? formatCnpj(after.fundCnpj) : null
    );
    pushIfChanged(
      "priceMode",
      "Cotação",
      before?.priceMode === after?.priceMode,
      before ? PENSION_PRICE_MODE_LABELS[before.priceMode] : null,
      after ? PENSION_PRICE_MODE_LABELS[after.priceMode] : null
    );
    pushIfChanged(
      "autoContributionEnabled",
      "Aporte automático",
      before?.autoContributionEnabled === after?.autoContributionEnabled,
      before ? (before.autoContributionEnabled ? "Ativo" : "Desativado") : null,
      after ? (after.autoContributionEnabled ? "Ativo" : "Desativado") : null
    );
    pushIfChanged(
      "recurrenceMode",
      "Modo recorrência",
      before?.recurrenceMode === after?.recurrenceMode,
      before?.autoContributionEnabled
        ? PENSION_RECURRENCE_MODE_LABELS[before.recurrenceMode]
        : null,
      after?.autoContributionEnabled
        ? PENSION_RECURRENCE_MODE_LABELS[after.recurrenceMode]
        : null
    );
    pushIfChanged(
      "autoContributionDay",
      "Dia do aporte",
      before?.autoContributionDay === after?.autoContributionDay,
      before?.autoContributionDay ? `Dia ${before.autoContributionDay}` : null,
      after?.autoContributionDay ? `Dia ${after.autoContributionDay}` : null
    );
    pushIfChanged(
      "autoEmployeeAmountBRL",
      "Aporte mensal (você)",
      numbersEqual(before?.autoEmployeeAmountBRL, after?.autoEmployeeAmountBRL),
      before?.autoEmployeeAmountBRL != null
        ? formatMaskedCurrency(before.autoEmployeeAmountBRL, "BRL", isPrivate)
        : null,
      after?.autoEmployeeAmountBRL != null
        ? formatMaskedCurrency(after.autoEmployeeAmountBRL, "BRL", isPrivate)
        : null,
      true
    );
    pushIfChanged(
      "autoEmployerAmountBRL",
      "Match empresa (mês)",
      numbersEqual(before?.autoEmployerAmountBRL, after?.autoEmployerAmountBRL),
      before?.autoEmployerAmountBRL != null
        ? formatMaskedCurrency(before.autoEmployerAmountBRL, "BRL", isPrivate)
        : null,
      after?.autoEmployerAmountBRL != null
        ? formatMaskedCurrency(after.autoEmployerAmountBRL, "BRL", isPrivate)
        : null,
      true
    );
    pushIfChanged(
      "vestingPct",
      "Vesting",
      numbersEqual(before?.vestingPct, after?.vestingPct),
      before?.vestingPct != null ? formatPct(before.vestingPct, 0) : null,
      after?.vestingPct != null ? formatPct(after.vestingPct, 0) : null
    );
    pushIfChanged(
      "isArchived",
      "Status",
      before?.isArchived === after?.isArchived,
      before ? (before.isArchived ? "Arquivado" : "Ativo") : null,
      after ? (after.isArchived ? "Arquivado" : "Ativo") : null
    );

    return diffs;
  }

  if (entityType === "PENSION_MOVEMENT") {
    const before = beforeState as PensionMovementSnapshot | null;
    const after = afterState as PensionMovementSnapshot | null;
    const diffs: AuditDiffField[] = [];

    const pushIfChanged = (
      key: string,
      label: string,
      same: boolean,
      beforeStr: string | null,
      afterStr: string | null,
      sensitive = false
    ) => {
      if (before && after && same) return;
      if (!before && afterStr === null) return;
      if (!after && beforeStr === null) return;
      diffs.push({ key, label, before: beforeStr, after: afterStr, sensitive });
    };

    pushIfChanged(
      "planName",
      "Fundo",
      before?.planName === after?.planName,
      before?.planName ?? null,
      after?.planName ?? null
    );
    pushIfChanged(
      "type",
      "Tipo",
      before?.type === after?.type,
      before ? PENSION_MOVEMENT_TYPE_LABELS[before.type] : null,
      after ? PENSION_MOVEMENT_TYPE_LABELS[after.type] : null
    );
    pushIfChanged(
      "date",
      "Data",
      before?.date?.slice(0, 10) === after?.date?.slice(0, 10),
      before ? formatDatePtBR(before.date) : null,
      after ? formatDatePtBR(after.date) : null
    );
    pushIfChanged(
      "amountBRL",
      "Valor",
      numbersEqual(before?.amountBRL, after?.amountBRL),
      before ? formatMaskedCurrency(before.amountBRL, "BRL", isPrivate) : null,
      after ? formatMaskedCurrency(after.amountBRL, "BRL", isPrivate) : null,
      true
    );
    pushIfChanged(
      "shares",
      "Cotas",
      numbersEqual(before?.shares, after?.shares),
      before?.shares != null
        ? isPrivate
          ? MASKED_QTY
          : before.shares.toLocaleString("pt-BR", { maximumFractionDigits: 6 })
        : null,
      after?.shares != null
        ? isPrivate
          ? MASKED_QTY
          : after.shares.toLocaleString("pt-BR", { maximumFractionDigits: 6 })
        : null,
      true
    );
    pushIfChanged(
      "notes",
      "Observações",
      (before?.notes ?? "") === (after?.notes ?? ""),
      before?.notes ?? null,
      after?.notes ?? null
    );

    return diffs;
  }

  if (entityType === "MONTHLY_BUDGET") {
    const before = beforeState as MonthlyBudgetSnapshot | null;
    const after = afterState as MonthlyBudgetSnapshot | null;
    const diffs: AuditDiffField[] = [];

    const pushIfChanged = (
      key: string,
      label: string,
      same: boolean,
      beforeStr: string | null,
      afterStr: string | null,
      sensitive = false
    ) => {
      if (before && after && same) return;
      if (beforeStr === null && afterStr === null) return;
      diffs.push({ key, label, before: beforeStr, after: afterStr, sensitive });
    };

    pushIfChanged(
      "checkingBalance",
      "Dinheiro atual",
      numbersEqual(before?.checkingBalance, after?.checkingBalance),
      before
        ? formatMaskedCurrency(before.checkingBalance, "BRL", isPrivate)
        : null,
      after
        ? formatMaskedCurrency(after.checkingBalance, "BRL", isPrivate)
        : null,
      true
    );
    pushIfChanged(
      "reportDate",
      "Data do saldo",
      before?.reportDate?.slice(0, 10) === after?.reportDate?.slice(0, 10),
      formatDatePtBR(before?.reportDate),
      formatDatePtBR(after?.reportDate)
    );
    pushIfChanged(
      "notes",
      "Observações",
      (before?.notes ?? "") === (after?.notes ?? ""),
      before?.notes ?? null,
      after?.notes ?? null
    );

    return diffs;
  }

  // GOAL
  const before = beforeState as GoalSnapshot | null;
  const after = afterState as GoalSnapshot | null;
  const goalFields: Array<{
    key: keyof Omit<GoalSnapshot, "id">;
    label: string;
    optional?: boolean;
    formatValue?: (v: number) => string;
  }> = [
    { key: "fixedIncomePct", label: "Renda Fixa" },
    { key: "variableIncomePct", label: "Renda Variável" },
    { key: "brazilPct", label: "Brasil (RV)" },
    { key: "usaPct", label: "EUA (RV)" },
    { key: "brStocksPct", label: "Ações (BR)" },
    { key: "brFiisPct", label: "FIIs (BR)" },
    { key: "usStocksPct", label: "Stocks (EUA)" },
    { key: "usReitsPct", label: "REITs (EUA)" },
    {
      key: "rebalanceAbsBandPp",
      label: "Banda absoluta",
      optional: true,
      formatValue: (v) =>
        `±${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} pp`,
    },
    {
      key: "rebalanceRelBandPct",
      label: "Banda relativa",
      optional: true,
      formatValue: (v) => `±${formatPct(v, 0)}`,
    },
  ];

  const diffs: AuditDiffField[] = [];
  for (const field of goalFields) {
    const bRaw = before ? before[field.key] : undefined;
    const aRaw = after ? after[field.key] : undefined;
    const bVal = bRaw !== undefined ? bRaw : null;
    const aVal = aRaw !== undefined ? aRaw : null;
    if (field.optional && bVal === null && aVal === null) continue;
    if (before && after && numbersEqual(bVal, aVal)) continue;
    const fmt = field.formatValue ?? ((v: number) => formatPct(v, 1));
    diffs.push({
      key: field.key,
      label: field.label,
      before: bVal !== null ? fmt(bVal) : null,
      after: aVal !== null ? fmt(aVal) : null,
      sensitive: false,
    });
  }
  return diffs;
}

export function buildEventSummary(
  entityType: AuditEntityTypeKey,
  action: AuditActionKey,
  entityLabel: string,
  beforeState: AuditSnapshot | null,
  afterState: AuditSnapshot | null,
  isPrivate = false
): string {
  if (entityType === "ASSET") {
    const before = beforeState as AssetSnapshot | null;
    const after = afterState as AssetSnapshot | null;
    if (!before && after) {
      const prefix = action === "REVERT" ? "Ativo restaurado" : "Novo ativo";
      const cascadeCount = after.cascadeTransactions?.length ?? 0;
      const cascadeNote =
        cascadeCount > 0
          ? ` (+${cascadeCount} lançamento${cascadeCount === 1 ? "" : "s"})`
          : "";
      return `${prefix}: ${after.ticker} (${ASSET_CLASS_LABELS[after.assetClass]} · Meta ${formatPct(after.targetPctInClass, 1)})${cascadeNote}`;
    }
    if (before && !after) {
      const prefix = action === "REVERT" ? "Criação desfeita" : "Ativo excluído";
      const cascadeCount = before.cascadeTransactions?.length ?? 0;
      const cascadeNote =
        cascadeCount > 0
          ? ` (${cascadeCount} lançamento${cascadeCount === 1 ? "" : "s"} removido${cascadeCount === 1 ? "" : "s"})`
          : "";
      return `${prefix}: ${before.ticker}${cascadeNote}`;
    }
    const diffs = computeAuditDiffs(entityType, beforeState, afterState, { isPrivate });
    if (diffs.length === 0) return `${entityLabel} atualizado`;
    const preview = diffs
      .slice(0, 2)
      .map((d) => `${d.label}: ${d.before ?? "—"} → ${d.after ?? "—"}`)
      .join(" · ");
    return `${after?.ticker ?? entityLabel} · ${preview}${diffs.length > 2 ? ` (+${diffs.length - 2})` : ""}`;
  }

  if (entityType === "TRANSACTION") {
    const before = beforeState as TransactionSnapshot | null;
    const after = afterState as TransactionSnapshot | null;
    if (!before && after) {
      const typeLabel = TRANSACTION_TYPE_LABELS[after.type];
      const total = formatMaskedCurrency(after.totalAmount, after.currency, isPrivate);
      const qty = formatMaskedQty(after.quantity, after.assetClass, isPrivate);
      const verb = action === "REVERT" ? "Lançamento restaurado" : typeLabel;
      return `${verb} de ${qty} ${after.assetTicker} (${total})`;
    }
    if (before && !after) {
      const typeLabel = TRANSACTION_TYPE_LABELS[before.type];
      const total = formatMaskedCurrency(before.totalAmount, before.currency, isPrivate);
      const verb = action === "REVERT" ? "Lançamento desfeito" : `${typeLabel} excluída`;
      return `${verb}: ${before.assetTicker} (${total})`;
    }
    const diffs = computeAuditDiffs(entityType, beforeState, afterState, { isPrivate });
    if (diffs.length === 0) return `Lançamento ${entityLabel} atualizado`;
    const preview = diffs
      .slice(0, 2)
      .map((d) => `${d.label}: ${d.before ?? "—"} → ${d.after ?? "—"}`)
      .join(" · ");
    return `${after?.assetTicker ?? entityLabel} · ${preview}${diffs.length > 2 ? ` (+${diffs.length - 2})` : ""}`;
  }

  if (entityType === "SECTOR_GOAL") {
    const before = beforeState as SectorGoalSnapshot | null;
    const after = afterState as SectorGoalSnapshot | null;
    if (!before && after) {
      const prefix = action === "REVERT" ? "Setor restaurado" : "Novo setor";
      return `${prefix}: ${after.name} (${ASSET_CLASS_LABELS[after.assetClass]} · Meta ${formatPct(after.targetPct, 1)})`;
    }
    if (before && !after) {
      const prefix = action === "REVERT" ? "Criação desfeita" : "Setor excluído";
      return `${prefix}: ${before.name} (${ASSET_CLASS_LABELS[before.assetClass]})`;
    }
    const diffs = computeAuditDiffs(entityType, beforeState, afterState, { isPrivate });
    if (diffs.length === 0) return `${entityLabel} atualizado`;
    const preview = diffs
      .slice(0, 2)
      .map((d) => `${d.label}: ${d.before ?? "—"} → ${d.after ?? "—"}`)
      .join(" · ");
    return `${after?.name ?? entityLabel} · ${preview}${diffs.length > 2 ? ` (+${diffs.length - 2})` : ""}`;
  }

  if (entityType === "SAVINGS_GOAL") {
    const before = beforeState as SavingsGoalSnapshot | null;
    const after = afterState as SavingsGoalSnapshot | null;
    if (!before && after) {
      const prefix = action === "REVERT" ? "Caixinha restaurada" : "Nova caixinha";
      const meta =
        after.targetAmount != null
          ? ` · Meta ${formatMaskedCurrency(after.targetAmount, "BRL", isPrivate)}`
          : "";
      return `${prefix}: ${after.name}${meta}`;
    }
    if (before && !after) {
      const prefix = action === "REVERT" ? "Criação desfeita" : "Caixinha excluída";
      return `${prefix}: ${before.name}`;
    }
    const diffs = computeAuditDiffs(entityType, beforeState, afterState, { isPrivate });
    if (diffs.length === 0) return `${entityLabel} atualizada`;
    const preview = diffs
      .slice(0, 2)
      .map((d) => `${d.label}: ${d.before ?? "—"} → ${d.after ?? "—"}`)
      .join(" · ");
    return `${after?.name ?? entityLabel} · ${preview}${diffs.length > 2 ? ` (+${diffs.length - 2})` : ""}`;
  }

  if (entityType === "SAVINGS_MOVEMENT") {
    const before = beforeState as SavingsMovementSnapshot | null;
    const after = afterState as SavingsMovementSnapshot | null;
    if (!before && after) {
      if (after.counterpart) {
        const amt = formatMaskedCurrency(Math.abs(after.signedAmount), "BRL", isPrivate);
        const verb = action === "REVERT" ? "Transferência restaurada" : "Transferência";
        return `${verb}: ${after.goalName} → ${after.counterpart.goalName} (${amt})`;
      }
      const label = SAVINGS_MOVEMENT_TYPE_LABELS[after.type];
      const amt = formatMaskedCurrency(after.signedAmount, "BRL", isPrivate);
      const verb = action === "REVERT" ? "Movimentação restaurada" : label;
      return `${verb} em ${after.goalName} (${amt} · ${after.vehicleName})`;
    }
    if (before && !after) {
      if (before.counterpart) {
        const amt = formatMaskedCurrency(Math.abs(before.signedAmount), "BRL", isPrivate);
        const verb = action === "REVERT" ? "Transferência desfeita" : "Transferência excluída";
        return `${verb}: ${before.goalName} → ${before.counterpart.goalName} (${amt})`;
      }
      const label = SAVINGS_MOVEMENT_TYPE_LABELS[before.type];
      const amt = formatMaskedCurrency(before.signedAmount, "BRL", isPrivate);
      const verb = action === "REVERT" ? "Movimentação desfeita" : `${label} excluído`;
      return `${verb}: ${before.goalName} (${amt})`;
    }
    const diffs = computeAuditDiffs(entityType, beforeState, afterState, { isPrivate });
    if (diffs.length === 0) return `Movimentação ${entityLabel} atualizada`;
    const preview = diffs
      .slice(0, 2)
      .map((d) => `${d.label}: ${d.before ?? "—"} → ${d.after ?? "—"}`)
      .join(" · ");
    return `${after?.goalName ?? entityLabel} · ${preview}${diffs.length > 2 ? ` (+${diffs.length - 2})` : ""}`;
  }

  if (entityType === "PENSION_PLAN") {
    const before = beforeState as PensionPlanSnapshot | null;
    const after = afterState as PensionPlanSnapshot | null;
    if (!before && after) {
      const prefix = action === "REVERT" ? "Plano restaurado" : "Novo fundo de previdência";
      const typeLabel = PENSION_PLAN_TYPE_LABELS[after.planType];
      return `${prefix}: ${after.name} (${typeLabel}${after.institution ? ` · ${after.institution}` : ""})`;
    }
    if (before && !after) {
      const prefix = action === "REVERT" ? "Criação desfeita" : "Fundo excluído";
      return `${prefix}: ${before.name}`;
    }
    const diffs = computeAuditDiffs(entityType, beforeState, afterState, { isPrivate });
    if (diffs.length === 0) return `${entityLabel} atualizado`;
    const preview = diffs
      .slice(0, 2)
      .map((d) => `${d.label}: ${d.before ?? "—"} → ${d.after ?? "—"}`)
      .join(" · ");
    return `${after?.name ?? entityLabel} · ${preview}${diffs.length > 2 ? ` (+${diffs.length - 2})` : ""}`;
  }

  if (entityType === "PENSION_MOVEMENT") {
    const before = beforeState as PensionMovementSnapshot | null;
    const after = afterState as PensionMovementSnapshot | null;
    if (!before && after) {
      const label = PENSION_MOVEMENT_TYPE_LABELS[after.type];
      const amt = formatMaskedCurrency(after.amountBRL, "BRL", isPrivate);
      const verb = action === "REVERT" ? "Lançamento restaurado" : label;
      return `${verb} em ${after.planName} (${amt})`;
    }
    if (before && !after) {
      const label = PENSION_MOVEMENT_TYPE_LABELS[before.type];
      const amt = formatMaskedCurrency(before.amountBRL, "BRL", isPrivate);
      const verb = action === "REVERT" ? "Lançamento desfeito" : `${label} excluído`;
      return `${verb}: ${before.planName} (${amt})`;
    }
    const diffs = computeAuditDiffs(entityType, beforeState, afterState, { isPrivate });
    if (diffs.length === 0) return `Lançamento ${entityLabel} atualizado`;
    const preview = diffs
      .slice(0, 2)
      .map((d) => `${d.label}: ${d.before ?? "—"} → ${d.after ?? "—"}`)
      .join(" · ");
    return `${after?.planName ?? entityLabel} · ${preview}${diffs.length > 2 ? ` (+${diffs.length - 2})` : ""}`;
  }

  if (entityType === "MONTHLY_BUDGET") {
    const before = beforeState as MonthlyBudgetSnapshot | null;
    const after = afterState as MonthlyBudgetSnapshot | null;
    const monthLabel = after
      ? `Caixa · ${formatMonthShortPtBR(after.year, after.month)}`
      : before
        ? `Caixa · ${formatMonthShortPtBR(before.year, before.month)}`
        : entityLabel;
    const diffs = computeAuditDiffs(entityType, beforeState, afterState, {
      isPrivate,
    });
    if (diffs.length === 0) return `${monthLabel} atualizado`;
    const preview = diffs
      .slice(0, 2)
      .map((d) => `${d.label}: ${d.before ?? "—"} → ${d.after ?? "—"}`)
      .join(" · ");
    return `${monthLabel} · ${preview}${diffs.length > 2 ? ` (+${diffs.length - 2})` : ""}`;
  }

  // GOAL
  if (!beforeState && afterState) {
    const goal = afterState as GoalSnapshot;
    return `Alocação inicial: RF ${formatPct(goal.fixedIncomePct, 0)} / RV ${formatPct(goal.variableIncomePct, 0)}`;
  }
  const diffs = computeAuditDiffs(entityType, beforeState, afterState, { isPrivate });
  if (diffs.length === 0) return "Metas de alocação atualizadas";
  const preview = diffs
    .slice(0, 2)
    .map((d) => `${d.label}: ${d.before ?? "—"} → ${d.after ?? "—"}`)
    .join(" · ");
  return `${preview}${diffs.length > 2 ? ` (+${diffs.length - 2})` : ""}`;
}

export function buildRevertDescription(
  entityType: AuditEntityTypeKey,
  beforeState: AuditSnapshot | null,
  afterState: AuditSnapshot | null
): string {
  if (entityType === "ASSET") {
    const before = beforeState as AssetSnapshot | null;
    const after = afterState as AssetSnapshot | null;
    if (!before && after) {
      const cascadeCount = after.cascadeTransactions?.length ?? 0;
      if (cascadeCount > 0) {
        return `Remover o ativo ${after.ticker} e os ${cascadeCount} lançamento${cascadeCount === 1 ? "" : "s"} restaurado${cascadeCount === 1 ? "" : "s"} com ele.`;
      }
      return `Remover o ativo ${after.ticker} da carteira.`;
    }
    if (before && !after) {
      const cascadeCount = before.cascadeTransactions?.length ?? 0;
      if (cascadeCount > 0) {
        return `Restaurar o ativo ${before.ticker} e seus ${cascadeCount} lançamento${cascadeCount === 1 ? "" : "s"} vinculados.`;
      }
      return `Restaurar o ativo ${before.ticker} na carteira.`;
    }
    return `Restaurar as configurações anteriores do ativo ${before?.ticker ?? ""}.`;
  }

  if (entityType === "TRANSACTION") {
    const before = beforeState as TransactionSnapshot | null;
    const after = afterState as TransactionSnapshot | null;
    if (!before && after) {
      return `Remover o lançamento de ${TRANSACTION_TYPE_LABELS[after.type].toLowerCase()} de ${after.assetTicker}.`;
    }
    if (before && !after) {
      return `Restaurar o lançamento de ${TRANSACTION_TYPE_LABELS[before.type].toLowerCase()} de ${before.assetTicker}.`;
    }
    return `Restaurar os dados anteriores do lançamento de ${before?.assetTicker ?? ""}.`;
  }

  if (entityType === "SECTOR_GOAL") {
    const before = beforeState as SectorGoalSnapshot | null;
    const after = afterState as SectorGoalSnapshot | null;
    if (!before && after) {
      return `Remover o objetivo do setor ${after.name} (${ASSET_CLASS_LABELS[after.assetClass]}).`;
    }
    if (before && !after) {
      return `Restaurar o objetivo do setor ${before.name} (${ASSET_CLASS_LABELS[before.assetClass]}).`;
    }
    return `Restaurar os dados anteriores do setor ${before?.name ?? ""}.`;
  }

  if (entityType === "SAVINGS_GOAL") {
    const before = beforeState as SavingsGoalSnapshot | null;
    const after = afterState as SavingsGoalSnapshot | null;
    if (!before && after) {
      return `Remover a caixinha "${after.name}".`;
    }
    if (before && !after) {
      return `Restaurar a caixinha "${before.name}".`;
    }
    return `Restaurar os dados anteriores da caixinha "${before?.name ?? ""}".`;
  }

  if (entityType === "SAVINGS_MOVEMENT") {
    const before = beforeState as SavingsMovementSnapshot | null;
    const after = afterState as SavingsMovementSnapshot | null;
    if (!before && after) {
      if (after.counterpart) {
        return `Remover a transferência entre "${after.goalName}" e "${after.counterpart.goalName}".`;
      }
      return `Remover a movimentação em "${after.goalName}".`;
    }
    if (before && !after) {
      if (before.counterpart) {
        return `Restaurar a transferência entre "${before.goalName}" e "${before.counterpart.goalName}".`;
      }
      return `Restaurar a movimentação em "${before.goalName}".`;
    }
    return `Restaurar os dados anteriores da movimentação em "${before?.goalName ?? ""}".`;
  }

  if (entityType === "PENSION_PLAN") {
    const before = beforeState as PensionPlanSnapshot | null;
    const after = afterState as PensionPlanSnapshot | null;
    if (!before && after) {
      return `Remover o fundo de previdência "${after.name}".`;
    }
    if (before && !after) {
      return `Restaurar o fundo de previdência "${before.name}".`;
    }
    return `Restaurar as configurações anteriores de "${before?.name ?? ""}".`;
  }

  if (entityType === "PENSION_MOVEMENT") {
    const before = beforeState as PensionMovementSnapshot | null;
    const after = afterState as PensionMovementSnapshot | null;
    if (!before && after) {
      return `Remover o lançamento de ${PENSION_MOVEMENT_TYPE_LABELS[after.type].toLowerCase()} em "${after.planName}".`;
    }
    if (before && !after) {
      return `Restaurar o lançamento de ${PENSION_MOVEMENT_TYPE_LABELS[before.type].toLowerCase()} em "${before.planName}".`;
    }
    return `Restaurar os dados anteriores do lançamento em "${before?.planName ?? ""}".`;
  }

  if (entityType === "MONTHLY_BUDGET") {
    const before = beforeState as MonthlyBudgetSnapshot | null;
    const monthLabel = before
      ? formatMonthShortPtBR(before.year, before.month)
      : "mês";
    return `Restaurar o saldo anterior do caixa de ${monthLabel}.`;
  }

  return "Restaurar os percentuais anteriores da alocação.";
}

export function evaluateRevertEligibility(
  input: RevertEligibilityInput
): RevertEligibility {
  if (input.isReverted) {
    return {
      canRevert: false,
      reason: "Este evento já foi revertido.",
    };
  }

  if (!input.isLatestForEntity) {
    return {
      canRevert: false,
      reason:
        "Existe uma alteração mais recente neste item. Reverta a mais recente primeiro.",
    };
  }

  // GOAL initial creation cannot be deleted
  if (input.entityType === "GOAL" && !input.beforeState) {
    return {
      canRevert: false,
      reason:
        "O objetivo inicial não pode ser excluído; edite os percentuais se desejar alterá-lo.",
    };
  }

  // MONTHLY_BUDGET only supports restoring balance updates (never deleting/recreating full months via audit)
  if (
    input.entityType === "MONTHLY_BUDGET" &&
    (!input.beforeState || !input.afterState)
  ) {
    return {
      canRevert: false,
      reason:
        "Apenas alterações do saldo do caixa mensal podem ser revertidas por aqui.",
    };
  }

  // Undoing a creation or restoration (beforeState === null && afterState !== null) -> deletes current entity
  if (!input.beforeState && input.afterState) {
    if (!input.currentEntityExists) {
      return {
        canRevert: false,
        reason: "Este item não existe mais no banco de dados.",
      };
    }

    if (input.entityType === "ASSET") {
      const afterAsset = input.afterState as AssetSnapshot;
      const currentTxIds = input.currentAssetTransactionIds ?? [];
      if (currentTxIds.length > 0) {
        const restoredIds = new Set(
          (afterAsset.cascadeTransactions ?? []).map((t) => t.id)
        );
        const hasExtraTx = currentTxIds.some((id) => !restoredIds.has(id));
        if (input.action === "CREATE" || hasExtraTx) {
          return {
            canRevert: false,
            reason:
              "Este ativo possui lançamentos vinculados. Remova ou reverta os lançamentos antes de desfazer este evento.",
          };
        }
      }
    }

    if (input.entityType === "SECTOR_GOAL" && input.sectorHasLinkedAssets) {
      return {
        canRevert: false,
        reason:
          "Este setor possui ativos vinculados na carteira. Reatribua os ativos antes de desfazer este evento.",
      };
    }

    if (input.entityType === "SAVINGS_GOAL" && input.savingsGoalHasMovements) {
      return {
        canRevert: false,
        reason:
          "Esta caixinha possui movimentações vinculadas. Remova ou reverta as movimentações antes de desfazer este evento.",
      };
    }

    if (input.entityType === "PENSION_PLAN" && input.pensionPlanHasMovements) {
      return {
        canRevert: false,
        reason:
          "Este fundo de previdência possui lançamentos vinculados. Remova ou reverta os lançamentos antes de desfazer este evento.",
      };
    }

    return { canRevert: true, reason: null };
  }

  // Undoing a deletion (beforeState !== null && afterState === null) -> recreates entity
  if (input.beforeState && !input.afterState) {
    if (input.currentEntityExists) {
      return {
        canRevert: false,
        reason: "Este item já existe novamente.",
      };
    }

    if (input.entityType === "ASSET") {
      const beforeAsset = input.beforeState as AssetSnapshot;
      if (input.tickerConflictExists) {
        return {
          canRevert: false,
          reason: `Já existe outro ativo com o ticker ${beforeAsset.ticker} na sua carteira.`,
        };
      }
    }

    if (input.entityType === "SECTOR_GOAL") {
      const beforeSector = input.beforeState as SectorGoalSnapshot;
      if (input.sectorNameConflictExists) {
        return {
          canRevert: false,
          reason: `Já existe outro setor chamado "${beforeSector.name}" nesta classe.`,
        };
      }
    }

    if (input.entityType === "TRANSACTION") {
      const beforeTx = input.beforeState as TransactionSnapshot;
      if (!input.parentAssetExists) {
        return {
          canRevert: false,
          reason: `O ativo ${beforeTx.assetTicker} não existe mais. Reverta a exclusão do ativo primeiro.`,
        };
      }
    }

    if (input.entityType === "SAVINGS_GOAL") {
      const beforeGoal = input.beforeState as SavingsGoalSnapshot;
      if (input.savingsGoalNameConflictExists) {
        return {
          canRevert: false,
          reason: `Já existe outra caixinha chamada "${beforeGoal.name}".`,
        };
      }
    }

    if (input.entityType === "SAVINGS_MOVEMENT" && !input.savingsParentsExist) {
      return {
        canRevert: false,
        reason:
          "A caixinha ou o produto vinculados a esta movimentação não existem mais.",
      };
    }

    if (input.entityType === "PENSION_PLAN") {
      const beforePlan = input.beforeState as PensionPlanSnapshot;
      if (input.pensionPlanNameConflictExists) {
        return {
          canRevert: false,
          reason: `Já existe outro fundo de previdência chamado "${beforePlan.name}".`,
        };
      }
    }

    if (
      input.entityType === "PENSION_MOVEMENT" &&
      !input.pensionParentPlanExists
    ) {
      const beforeMov = input.beforeState as PensionMovementSnapshot;
      return {
        canRevert: false,
        reason: `O fundo "${beforeMov.planName}" não existe mais. Reverta a exclusão do fundo primeiro.`,
      };
    }

    return { canRevert: true, reason: null };
  }

  // Undoing an update (beforeState !== null && afterState !== null) -> restores beforeState
  if (input.beforeState && input.afterState) {
    if (!input.currentEntityExists) {
      return {
        canRevert: false,
        reason: "Este item não existe mais para ser restaurado.",
      };
    }

    if (input.entityType === "ASSET" && input.tickerConflictExists) {
      const beforeAsset = input.beforeState as AssetSnapshot;
      return {
        canRevert: false,
        reason: `Já existe outro ativo com o ticker ${beforeAsset.ticker} na sua carteira.`,
      };
    }

    if (input.entityType === "SECTOR_GOAL" && input.sectorNameConflictExists) {
      const beforeSector = input.beforeState as SectorGoalSnapshot;
      return {
        canRevert: false,
        reason: `Já existe outro setor chamado "${beforeSector.name}" nesta classe.`,
      };
    }

    if (input.entityType === "TRANSACTION" && !input.parentAssetExists) {
      const beforeTx = input.beforeState as TransactionSnapshot;
      return {
        canRevert: false,
        reason: `O ativo ${beforeTx.assetTicker} não existe mais na carteira.`,
      };
    }

    if (
      input.entityType === "SAVINGS_GOAL" &&
      input.savingsGoalNameConflictExists
    ) {
      const beforeGoal = input.beforeState as SavingsGoalSnapshot;
      return {
        canRevert: false,
        reason: `Já existe outra caixinha chamada "${beforeGoal.name}".`,
      };
    }

    if (input.entityType === "SAVINGS_MOVEMENT" && !input.savingsParentsExist) {
      return {
        canRevert: false,
        reason:
          "A caixinha ou o produto anteriores não existem mais para restaurar esta movimentação.",
      };
    }

    if (
      input.entityType === "PENSION_PLAN" &&
      input.pensionPlanNameConflictExists
    ) {
      const beforePlan = input.beforeState as PensionPlanSnapshot;
      return {
        canRevert: false,
        reason: `Já existe outro fundo de previdência chamado "${beforePlan.name}".`,
      };
    }

    if (
      input.entityType === "PENSION_MOVEMENT" &&
      !input.pensionParentPlanExists
    ) {
      return {
        canRevert: false,
        reason:
          "O fundo de previdência anterior não existe mais para restaurar este lançamento.",
      };
    }

    return { canRevert: true, reason: null };
  }

  return {
    canRevert: false,
    reason: "Evento sem dados suficientes para reversão.",
  };
}

/**
 * Replays a single entity's chronological AuditEvent sequence (createdAt ASC, id ASC)
 * into undo/redo stacks to identify the two valid revertible tips:
 * - undoTipId: latest live applied state transition (eligible for Undo)
 * - redoTipId: latest undone REVERT transition (eligible for Redo)
 */
export function resolveEntityRevertibleTips(
  chronologicalEvents: ReadonlyArray<{
    id: string;
    action: AuditActionKey;
    revertsEventId: string | null;
  }>
): EntityRevertibleTips {
  const undoStack: string[] = [];
  const redoStack: string[] = [];

  for (const ev of chronologicalEvents) {
    if (ev.action !== "REVERT") {
      undoStack.push(ev.id);
      redoStack.length = 0;
      continue;
    }

    if (
      ev.revertsEventId &&
      undoStack.length > 0 &&
      undoStack[undoStack.length - 1] === ev.revertsEventId
    ) {
      undoStack.pop();
      redoStack.push(ev.id);
    } else if (
      ev.revertsEventId &&
      redoStack.length > 0 &&
      redoStack[redoStack.length - 1] === ev.revertsEventId
    ) {
      redoStack.pop();
      undoStack.push(ev.id);
    } else {
      // Fallback for non-sequential or legacy reverts without a matching top
      redoStack.length = 0;
      if (ev.revertsEventId) {
        const idx = undoStack.lastIndexOf(ev.revertsEventId);
        if (idx !== -1) {
          undoStack.splice(idx, 1);
        }
      }
      undoStack.push(ev.id);
    }
  }

  return {
    undoTipId: undoStack.length > 0 ? undoStack[undoStack.length - 1] : null,
    redoTipId: redoStack.length > 0 ? redoStack[redoStack.length - 1] : null,
  };
}

/**
 * Replays chronological session AuditEvents across all entities into global
 * session Undo and Redo stacks.
 * - Normal mutations push onto undoStack and clear redoStack.
 * - Initial GOAL bootstrap creation is skipped because it can never be reverted.
 * - Sequential REVERTs pop undoStack -> push redoStack (Undo) or pop redoStack -> push undoStack (Redo).
 * - Out-of-order manual reverts (e.g., from /eventos) remove the target from undoStack,
 *   clear redoStack, and push the manual REVERT onto undoStack so it remains undoable.
 */
export function computeGlobalUndoRedoStacks<
  T extends {
    id: string;
    entityType: AuditEntityTypeKey;
    action: AuditActionKey;
    beforeState: AuditSnapshot | null;
    revertsEventId: string | null;
  },
>(sessionEvents: ReadonlyArray<T>): { undoStack: T[]; redoStack: T[] } {
  const undoStack: T[] = [];
  const redoStack: T[] = [];

  for (const ev of sessionEvents) {
    if (ev.action !== "REVERT") {
      if (ev.entityType === "GOAL" && !ev.beforeState) {
        continue;
      }
      undoStack.push(ev);
      redoStack.length = 0;
      continue;
    }

    if (
      ev.revertsEventId &&
      undoStack.length > 0 &&
      undoStack[undoStack.length - 1].id === ev.revertsEventId
    ) {
      undoStack.pop();
      redoStack.push(ev);
    } else if (
      ev.revertsEventId &&
      redoStack.length > 0 &&
      redoStack[redoStack.length - 1].id === ev.revertsEventId
    ) {
      redoStack.pop();
      undoStack.push(ev);
    } else {
      if (ev.revertsEventId) {
        const undoIdx = undoStack.findIndex(
          (item) => item.id === ev.revertsEventId
        );
        if (undoIdx !== -1) {
          undoStack.splice(undoIdx, 1);
        }
      }
      redoStack.length = 0;
      undoStack.push(ev);
    }
  }

  return { undoStack, redoStack };
}

function inferForwardAction(
  beforeState: AuditSnapshot | null,
  afterState: AuditSnapshot | null
): Exclude<AuditActionKey, "REVERT"> {
  if (!beforeState && afterState) return "CREATE";
  if (beforeState && !afterState) return "DELETE";
  return "UPDATE";
}

/**
 * Formats a clean, privacy-aware human-readable summary for Undo/Redo tooltips
 * and toast notifications. For redo entries (which are stored as REVERT rows
 * with inverted before/after states), states are normalized back to the
 * forward mutation direction so the message describes the action clearly.
 */
export function buildUndoRedoEntrySummary(
  direction: "undo" | "redo",
  entry: Pick<
    UndoRedoEntryDTO,
    "entityType" | "entityLabel" | "action" | "beforeState" | "afterState"
  >,
  isPrivate = false
): string {
  const before = direction === "redo" ? entry.afterState : entry.beforeState;
  const after = direction === "redo" ? entry.beforeState : entry.afterState;
  const effectiveAction =
    entry.action === "REVERT"
      ? inferForwardAction(before, after)
      : entry.action;

  return buildEventSummary(
    entry.entityType,
    effectiveAction,
    entry.entityLabel,
    before,
    after,
    isPrivate
  );
}
