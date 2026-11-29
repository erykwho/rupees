import {
  type AssetClassKey,
  type AssetReviewAlertStatusKey,
  type AssetThesisStatusKey,
  isVariableIncomeClass,
} from "./types";

export type AssetReviewAlertStatus = AssetReviewAlertStatusKey;

export const ASSET_THESIS_STATUSES: AssetThesisStatusKey[] = [
  "BUY_OK",
  "HOLD_ONLY",
  "EXIT_PLANNED",
];

export const ASSET_THESIS_STATUS_LABELS: Record<AssetThesisStatusKey, string> =
  {
    BUY_OK: "Liberado",
    HOLD_ONLY: "Quarentena",
    EXIT_PLANNED: "Saída gradual",
  };

export const ASSET_THESIS_STATUS_DESCRIPTIONS: Record<
  AssetThesisStatusKey,
  string
> = {
  BUY_OK: "Elegível para novos aportes normalmente conforme a meta.",
  HOLD_ONLY:
    "Mantém a posição contando na classe/setor, mas bloqueia novas compras até nova revisão.",
  EXIT_PLANNED:
    "Bloqueia novas compras e coloca a posição no topo da fila de vendas no modo Tax-Aware.",
};

export const DEFAULT_REVIEW_INTERVAL_DAYS = 365;
export const DEFAULT_DRAWDOWN_ALERT_PCT = -25;
export const DRAWDOWN_SNOOZE_DAYS = 90;

const EPSILON = 1e-8;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface AssetReviewEvaluation {
  status: AssetReviewAlertStatus;
  needsAttention: boolean;
  daysSinceReview: number | null;
  reason: string | null;
}

function toUtcDateOnlyMs(input: Date | string): number | null {
  const iso =
    input instanceof Date ? input.toISOString().slice(0, 10) : String(input).slice(0, 10);
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

export function normalizeAssetThesisStatus(
  status?: AssetThesisStatusKey | string | null
): AssetThesisStatusKey {
  if (status === "HOLD_ONLY" || status === "EXIT_PLANNED") {
    return status;
  }
  return "BUY_OK";
}

export function isAssetBuyBlockedByThesis(asset: {
  thesisStatus?: AssetThesisStatusKey | null;
}): boolean {
  const status = normalizeAssetThesisStatus(asset.thesisStatus);
  return status === "HOLD_ONLY" || status === "EXIT_PLANNED";
}

export function formatReviewAgeLabel(daysSinceReview: number): string {
  if (daysSinceReview < 1) return "hoje";
  if (daysSinceReview === 1) return "há 1 dia";
  if (daysSinceReview < 30) return `há ${daysSinceReview} dias`;
  const months = Math.max(1, Math.round(daysSinceReview / 30));
  if (months === 1) return "há 1 mês";
  return `há ${months} meses`;
}

/**
 * Evaluates whether a Variable Income asset needs a periodic thesis review or
 * a drawdown check before receiving new contributions.
 *
 * Designed to avoid day-1 alert fatigue on existing portfolios: assets without
 * a prior review date only raise an active alert when in deep drawdown
 * (<= drawdownAlertPct); otherwise they surface a quiet UNREVIEWED state.
 */
export function evaluateAssetReviewStatus(params: {
  assetClass: AssetClassKey;
  isActive: boolean;
  quantity: number;
  profitLossPct: number;
  thesisStatus?: AssetThesisStatusKey | null;
  lastReviewedAt?: Date | string | null;
  referenceDateISO?: string;
  maxReviewIntervalDays?: number;
  drawdownAlertPct?: number;
  drawdownSnoozeDays?: number;
}): AssetReviewEvaluation {
  const {
    assetClass,
    isActive,
    quantity,
    profitLossPct,
    lastReviewedAt = null,
    referenceDateISO = new Date().toISOString().slice(0, 10),
    maxReviewIntervalDays = DEFAULT_REVIEW_INTERVAL_DAYS,
    drawdownAlertPct = DEFAULT_DRAWDOWN_ALERT_PCT,
    drawdownSnoozeDays = DRAWDOWN_SNOOZE_DAYS,
  } = params;

  const thesisStatus = normalizeAssetThesisStatus(params.thesisStatus);

  if (!isVariableIncomeClass(assetClass) || !isActive) {
    return {
      status: "OK",
      needsAttention: false,
      daysSinceReview: null,
      reason: null,
    };
  }

  let daysSinceReview: number | null = null;
  if (lastReviewedAt) {
    const refMs = toUtcDateOnlyMs(referenceDateISO);
    const revMs = toUtcDateOnlyMs(lastReviewedAt);
    if (refMs !== null && revMs !== null) {
      daysSinceReview = Math.max(0, Math.floor((refMs - revMs) / MS_PER_DAY));
    }
  }

  // Drawdown check applies to BUY_OK positions with open shares when not recently reviewed
  if (
    thesisStatus === "BUY_OK" &&
    quantity > EPSILON &&
    Number.isFinite(profitLossPct) &&
    profitLossPct <= drawdownAlertPct + EPSILON &&
    (daysSinceReview === null || daysSinceReview > drawdownSnoozeDays)
  ) {
    const dropLabel = Math.abs(profitLossPct).toLocaleString("pt-BR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    return {
      status: "DRAWDOWN_ALERT",
      needsAttention: true,
      daysSinceReview,
      reason: `Queda de ${dropLabel}% abaixo do preço médio — confirme a tese antes de aportar.`,
    };
  }

  if (daysSinceReview !== null && daysSinceReview > maxReviewIntervalDays) {
    return {
      status: "REVIEW_DUE",
      needsAttention: true,
      daysSinceReview,
      reason: `Última revisão ${formatReviewAgeLabel(daysSinceReview)} — revise se a tese segue intacta.`,
    };
  }

  if (daysSinceReview === null) {
    return {
      status: "UNREVIEWED",
      needsAttention: false,
      daysSinceReview: null,
      reason: "Sem data de revisão registrada.",
    };
  }

  return {
    status: "OK",
    needsAttention: false,
    daysSinceReview,
    reason: null,
  };
}
