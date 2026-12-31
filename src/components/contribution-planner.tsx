"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Info,
  Layers,
  PauseCircle,
  PlusCircle,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  TrendingDown,
  X,
} from "lucide-react";
import {
  type PortfolioTaxContext,
  type TaxAwareRebalanceResult,
  type TaxAwareSellSuggestion,
  type TaxAwareTargetMode,
  type TaxReasonCode,
  computeContributionPlan,
  computeTaxAwareRebalancePlan,
  normalizePortfolioTaxContext,
} from "@/lib/domain/calculations";
import {
  ASSET_CLASS_LABELS,
  INVESTMENT_CLASSES,
  type AssetSummary,
  type AssetThesisStatusKey,
  type ContributionPlanResult,
  type ContributionSuggestion,
  type InvestmentClassKey,
  type PortfolioSummary,
  type RebalanceStrategy,
  type ToleranceBandStatus,
  formatBRL,
  formatPct,
  getAssetClassColor,
} from "@/lib/domain/types";
import { getTodayLocalDateISO } from "@/lib/formatters";
import { useNetworkStatus } from "@/components/network-status-provider";
import { CopyableValue } from "@/components/copyable-value";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import { useToast } from "@/components/ui/toast-provider";
import {
  isNetworkUnavailableError,
  resilientFetch,
} from "@/lib/offline/resilient-fetch";
import { maskBRL, maskQty, maskUSD } from "@/lib/privacy";
import {
  emitAuditHistoryChanged,
  subscribeAuditHistoryApplied,
} from "@/lib/undo-history-bus";
import { cn } from "@/lib/utils";

type PlannerMode = "BUY_ONLY" | "TAX_AWARE";

interface ContributionPlannerProps {
  initialSummary: PortfolioSummary;
  initialTaxContext?: Partial<PortfolioTaxContext> | null;
  initialAmountBRL?: number;
  initialMode?: PlannerMode;
  initialPendingLongTermCount?: number;
}

function formatPpNumber(value: number): string {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function formatSignedPp(value: number): string {
  const sign = value > 0.05 ? "+" : "";
  return `${sign}${formatPpNumber(value)}`;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function bandStatusLabel(status: ToleranceBandStatus): string {
  if (status === "OVER_BAND") return "Acima da banda";
  if (status === "UNDER_BAND") return "Abaixo da banda";
  return "Na banda";
}

function renderTaxReasonBadge(
  s: TaxAwareSellSuggestion,
  isPrivate: boolean
): { label: string; className: string } {
  const map: Record<TaxReasonCode, { label: string; className: string }> = {
    LOSS_HARVEST: {
      label: "Prejuízo · IR R$ 0",
      className:
        "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    },
    BREAK_EVEN: {
      label: "Sem ganho · IR R$ 0",
      className:
        "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    },
    EXEMPT_BR_STOCK_20K: {
      label: "Isento (≤ R$ 20k)",
      className:
        "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    },
    TAX_EXEMPT_FI: {
      label: "RF Isenta · IR R$ 0",
      className:
        "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    },
    TAXABLE_BR_STOCK: {
      label: `IR est. ${maskBRL(s.estimatedTaxBRL, isPrivate)} (${formatPct(s.effectiveTaxRatePct, 1)})`,
      className:
        "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    },
    TAXABLE_BR_FII: {
      label: `IR 20% · ${maskBRL(s.estimatedTaxBRL, isPrivate)}`,
      className:
        "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    },
    TAXABLE_US: {
      label: `IR 15% EUA · ${maskBRL(s.estimatedTaxBRL, isPrivate)}`,
      className:
        "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    },
    TAXABLE_FI_REGRESSIVE: {
      label: `IR RF · ${maskBRL(s.estimatedTaxBRL, isPrivate)}`,
      className:
        "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    },
  };
  return map[s.taxReason];
}

export function ContributionPlanner({
  initialSummary,
  initialTaxContext,
  initialAmountBRL,
  initialMode = "BUY_ONLY",
  initialPendingLongTermCount = 0,
}: ContributionPlannerProps) {
  const router = useRouter();
  const { isPrivate } = usePrivacy();
  const { theme } = useTheme();
  const { isOffline, enqueueOfflineMutation } = useNetworkStatus();
  const { showToast } = useToast();

  const summary = initialSummary;

  const normalizedInitialTaxContext = useMemo(
    () => normalizePortfolioTaxContext(initialTaxContext),
    [initialTaxContext]
  );
  const taxContext = normalizedInitialTaxContext;
  const [mode, setMode] = useState<PlannerMode>(initialMode);

  const [amountInput, setAmountInput] = useState(() => {
    if (initialAmountBRL !== undefined) return String(initialAmountBRL);
    return initialMode === "TAX_AWARE" ? "0" : "1000";
  });
  const [maxAssets, setMaxAssets] = useState(3);
  const [strategy, setStrategy] = useState<RebalanceStrategy>("RELATIVE");
  const [respectSectorGoals, setRespectSectorGoals] = useState(true);
  const [ignoredClasses, setIgnoredClasses] = useState<InvestmentClassKey[]>(
    []
  );
  const [ignoredTickers, setIgnoredTickers] = useState<string[]>([]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [impactOpen, setImpactOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Tax-Aware specific controls
  const [targetMode, setTargetMode] = useState<TaxAwareTargetMode>("BAND_EDGE");
  const [zeroTaxOnly, setZeroTaxOnly] = useState(false);
  const [respectBr20kExemption, setRespectBr20kExemption] = useState(true);
  const [includeExitPlannedSells, setIncludeExitPlannedSells] = useState(true);
  const [includeFixedIncomeSells, setIncludeFixedIncomeSells] = useState(false);
  const [reserveTaxFromProceeds, setReserveTaxFromProceeds] = useState(true);
  const [maxSellAssets, setMaxSellAssets] = useState(5);

  // Freeze plan snapshot once the user begins recording or scheduling in a session
  const [sessionBuyPlan, setSessionBuyPlan] =
    useState<ContributionPlanResult | null>(null);
  const [sessionTaxPlan, setSessionTaxPlan] =
    useState<TaxAwareRebalanceResult | null>(null);
  const [recordingKey, setRecordingKey] = useState<string | null>(null);
  const [schedulingBatch, setSchedulingBatch] = useState<
    "BUY" | "SELL" | null
  >(null);
  const [confirmingSellId, setConfirmingSellId] = useState<string | null>(null);
  const [recordedBuyIds, setRecordedBuyIds] = useState<string[]>([]);
  const [recordedSellIds, setRecordedSellIds] = useState<string[]>([]);
  const [scheduledBuyIds, setScheduledBuyIds] = useState<string[]>([]);
  const [scheduledSellIds, setScheduledSellIds] = useState<string[]>([]);
  const [updatingThesisId, setUpdatingThesisId] = useState<string | null>(null);

  const amountBRL = Math.max(0, Number(amountInput.replace(",", ".")) || 0);

  const hasAnySectorGoals = useMemo(
    () => summary.classes.some((c) => c.hasSectorGoals),
    [summary.classes]
  );

  const overBandClassCount = useMemo(
    () => summary.classes.filter((c) => c.bandStatus === "OVER_BAND").length,
    [summary.classes]
  );

  const exitPlannedCount = useMemo(
    () =>
      summary.assets.filter(
        (a) =>
          a.assetClass !== "EMERGENCY_RESERVE" &&
          a.thesisStatus === "EXIT_PLANNED" &&
          a.quantity > 1e-8
      ).length,
    [summary.assets]
  );

  const assetById = useMemo(
    () => new Map(summary.assets.map((a) => [a.id, a])),
    [summary.assets]
  );

  const liveBuyPlan = useMemo(() => {
    if (mode !== "BUY_ONLY") return null;
    return computeContributionPlan({
      summary,
      amountBRL,
      maxAssets,
      ignoredClasses,
      ignoredTickers,
      strategy,
      respectSectorGoals,
    });
  }, [
    summary,
    amountBRL,
    maxAssets,
    ignoredClasses,
    ignoredTickers,
    mode,
    strategy,
    respectSectorGoals,
  ]);

  const liveTaxPlan = useMemo(() => {
    if (mode !== "TAX_AWARE") return null;
    return computeTaxAwareRebalancePlan({
      summary,
      taxContext,
      newCashBRL: amountBRL,
      targetMode,
      zeroTaxOnly,
      respectBr20kExemption,
      includeExitPlannedSells,
      includeFixedIncomeSells,
      reserveTaxFromProceeds,
      respectSectorGoals,
      maxSellAssets,
      maxBuyAssets: maxAssets,
      buyStrategy: strategy,
      ignoredSellClasses: ignoredClasses,
      ignoredSellTickers: ignoredTickers,
      ignoredBuyClasses: ignoredClasses,
      ignoredBuyTickers: ignoredTickers,
    });
  }, [
    summary,
    taxContext,
    amountBRL,
    targetMode,
    zeroTaxOnly,
    respectBr20kExemption,
    includeExitPlannedSells,
    includeFixedIncomeSells,
    reserveTaxFromProceeds,
    respectSectorGoals,
    maxSellAssets,
    maxAssets,
    strategy,
    mode,
    ignoredClasses,
    ignoredTickers,
  ]);

  const buyPlan = sessionBuyPlan ?? liveBuyPlan;
  const taxPlan = sessionTaxPlan ?? liveTaxPlan;

  const eligibleFilterAssets = useMemo(() => {
    const ignoredClassSet = new Set<string>(ignoredClasses);
    return summary.assets
      .filter(
        (a) =>
          a.assetClass !== "EMERGENCY_RESERVE" &&
          (a.isActive || (mode === "TAX_AWARE" && a.quantity > 1e-8)) &&
          !ignoredClassSet.has(a.assetClass)
      )
      .sort((a, b) => a.ticker.localeCompare(b.ticker));
  }, [summary.assets, ignoredClasses, mode]);

  const hasCustomOptions =
    maxAssets !== 3 ||
    strategy !== "RELATIVE" ||
    !respectSectorGoals ||
    ignoredClasses.length > 0 ||
    ignoredTickers.length > 0 ||
    (mode === "TAX_AWARE" &&
      (targetMode !== "BAND_EDGE" ||
        zeroTaxOnly ||
        !respectBr20kExemption ||
        !includeExitPlannedSells ||
        includeFixedIncomeSells ||
        !reserveTaxFromProceeds ||
        maxSellAssets !== 5));

  const handledBuyIds = useMemo(
    () => Array.from(new Set([...recordedBuyIds, ...scheduledBuyIds])),
    [recordedBuyIds, scheduledBuyIds]
  );

  const recordedBuyTotalBRL = useMemo(() => {
    const activeSuggestions =
      mode === "TAX_AWARE"
        ? (sessionTaxPlan?.buySuggestions ?? [])
        : (sessionBuyPlan?.suggestions ?? []);
    if (handledBuyIds.length === 0) return 0;
    return round2(
      activeSuggestions
        .filter((s) => handledBuyIds.includes(s.assetId))
        .reduce((sum, s) => sum + s.investBRL, 0)
    );
  }, [mode, sessionBuyPlan, sessionTaxPlan, handledBuyIds]);

  const remainingSessionBudgetBRL = useMemo(() => {
    if (mode !== "BUY_ONLY" || !sessionBuyPlan) return 0;
    return Math.max(0, round2(sessionBuyPlan.amountBRL - recordedBuyTotalBRL));
  }, [mode, sessionBuyPlan, recordedBuyTotalBRL]);

  const activePlan = mode === "TAX_AWARE" ? taxPlan : buyPlan;
  const activeDriftBefore = activePlan?.totalDriftBeforePp ?? 0;
  const activeDriftAfter = activePlan?.totalDriftAfterPp ?? 0;
  const driftImproved = activeDriftAfter < activeDriftBefore - 0.05;

  const remainingOverBandAfterBuyOnly = useMemo(
    () =>
      mode === "BUY_ONLY" && buyPlan
        ? buyPlan.classImpacts.filter((c) => c.bandStatusAfter === "OVER_BAND")
        : [],
    [mode, buyPlan]
  );

  const activeSectorImpacts = activePlan?.sectorImpacts ?? [];
  const activeSectorWarnings = activePlan?.sectorWarnings ?? [];
  const activeThesisBlockedTickers = activePlan?.thesisBlockedTickers ?? [];

  function resetSession() {
    setSessionBuyPlan(null);
    setSessionTaxPlan(null);
    setRecordedBuyIds([]);
    setRecordedSellIds([]);
    setScheduledBuyIds([]);
    setScheduledSellIds([]);
    setConfirmingSellId(null);
  }

  function switchMode(nextMode: PlannerMode) {
    if (nextMode === mode) return;
    resetSession();
    setMode(nextMode);
  }

  function toggleIgnoreClass(cls: InvestmentClassKey) {
    resetSession();
    setIgnoredClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  }

  function toggleIgnoreTicker(ticker: string) {
    resetSession();
    const upper = ticker.toUpperCase();
    setIgnoredTickers((prev) =>
      prev.includes(upper) ? prev.filter((t) => t !== upper) : [...prev, upper]
    );
  }

  function handleRecalculateRemaining() {
    setAmountInput(String(remainingSessionBudgetBRL));
    resetSession();
  }

  useEffect(() => {
    return subscribeAuditHistoryApplied((detail) => {
      if (
        detail.entityType === "TRANSACTION" ||
        detail.entityType === "ASSET" ||
        detail.entityType === "GOAL" ||
        detail.entityType === "SECTOR_GOAL"
      ) {
        setSessionBuyPlan(null);
        setSessionTaxPlan(null);
        setRecordedBuyIds([]);
        setRecordedSellIds([]);
        setScheduledBuyIds([]);
        setScheduledSellIds([]);
        setConfirmingSellId(null);
      }
    });
  }, []);

  // A single router.refresh() re-renders the server snapshot; prop-synced
  // overrides are discarded automatically when initialSummary changes.
  function refreshPortfolioState(withAudit = true) {
    if (withAudit) {
      emitAuditHistoryChanged();
    }
    router.refresh();
  }

  async function handleQuickThesisAction(
    asset: AssetSummary,
    patch: { thesisStatus?: AssetThesisStatusKey; markReviewedNow?: boolean }
  ) {
    setUpdatingThesisId(asset.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/assets/${asset.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? "Erro ao atualizar tese do ativo.");
        return;
      }
      if (patch.thesisStatus && patch.thesisStatus !== "BUY_OK") {
        resetSession();
      }
      refreshPortfolioState();
    } catch {
      setActionError("Erro de conexão ao atualizar tese do ativo.");
    } finally {
      setUpdatingThesisId(null);
    }
  }

  async function handleRecordBuy(s: ContributionSuggestion) {
    if (s.suggestedQty <= 0 || s.investBRL <= 0) return;
    setRecordingKey(`BUY:${s.assetId}`);
    setActionError(null);

    const snapshotBuy = sessionBuyPlan ?? liveBuyPlan;
    const snapshotTax = sessionTaxPlan ?? liveTaxPlan;

    const totalInCurrency =
      s.currency === "USD" ? s.investUSD : s.investBRL;
    const unitInCurrency = s.unitPriceNative;
    const dateStr = getTodayLocalDateISO();
    const payload = {
      assetId: s.assetId,
      date: dateStr,
      type: "BUY",
      quantity: s.suggestedQty,
      unitPrice: unitInCurrency,
      totalAmount: totalInCurrency,
      notes:
        mode === "TAX_AWARE"
          ? "Recompra via Rebalanceamento Tax-Aware"
          : "Aporte via Plano de Aporte",
    };

    const queueBuyOffline = async () => {
      await enqueueOfflineMutation({
        pillar: "LONG_TERM",
        kind: "TRANSACTION_CREATE",
        endpoint: "/api/transactions",
        method: "POST",
        payload,
        displayMeta: {
          actionLabel: "Compra (Plano de Aporte)",
          entityLabel: s.ticker,
          ...(s.currency === "USD"
            ? { amountUSD: s.investUSD }
            : { amountBRL: s.investBRL }),
          contextLabel: dateStr,
        },
      });
      if (mode === "TAX_AWARE") {
        setSessionTaxPlan(snapshotTax);
      } else {
        setSessionBuyPlan(snapshotBuy);
      }
      setRecordedBuyIds((prev) =>
        prev.includes(s.assetId) ? prev : [...prev, s.assetId]
      );
    };

    try {
      if (isOffline) {
        await queueBuyOffline();
        return;
      }

      const res = await resilientFetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? "Erro ao registrar compra.");
        return;
      }

      if (mode === "TAX_AWARE") {
        setSessionTaxPlan(snapshotTax);
      } else {
        setSessionBuyPlan(snapshotBuy);
      }
      setRecordedBuyIds((prev) =>
        prev.includes(s.assetId) ? prev : [...prev, s.assetId]
      );
      refreshPortfolioState();
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        await queueBuyOffline();
      } else {
        setActionError("Erro ao registrar compra. Tente novamente.");
      }
    } finally {
      setRecordingKey(null);
    }
  }

  async function handleScheduleBuy(s: ContributionSuggestion) {
    if (s.suggestedQty <= 0 || s.investBRL <= 0) return;
    setRecordingKey(`SCHED_BUY:${s.assetId}`);
    setActionError(null);

    const snapshotBuy = sessionBuyPlan ?? liveBuyPlan;
    const snapshotTax = sessionTaxPlan ?? liveTaxPlan;

    const totalInCurrency =
      s.currency === "USD" ? s.investUSD : s.investBRL;
    const payload = {
      pillar: "LONG_TERM" as const,
      assetId: s.assetId,
      type: "BUY" as const,
      quantity: s.suggestedQty,
      unitPrice: s.unitPriceNative,
      totalAmount: totalInCurrency,
      source:
        mode === "TAX_AWARE"
          ? ("TAX_AWARE" as const)
          : ("CONTRIBUTION_PLAN" as const),
      notes:
        mode === "TAX_AWARE"
          ? "Recompra agendada via Rebalanceamento Tax-Aware"
          : "Aporte agendado via Plano de Aporte",
    };

    const queueScheduleOffline = async () => {
      await enqueueOfflineMutation({
        pillar: "LONG_TERM",
        kind: "PENDING_LAUNCH_CREATE",
        endpoint: "/api/pending-launches",
        method: "POST",
        payload,
        displayMeta: {
          actionLabel: "Agendar compra (Aporte)",
          entityLabel: s.ticker,
          ...(s.currency === "USD"
            ? { amountUSD: s.investUSD }
            : { amountBRL: s.investBRL }),
        },
      });
      if (mode === "TAX_AWARE") {
        setSessionTaxPlan(snapshotTax);
      } else {
        setSessionBuyPlan(snapshotBuy);
      }
      setScheduledBuyIds((prev) =>
        prev.includes(s.assetId) ? prev : [...prev, s.assetId]
      );
      showToast({
        channel: "mutation",
        kind: "info",
        title: `Agendado na fila offline · ${s.ticker}`,
      });
    };

    try {
      if (isOffline) {
        await queueScheduleOffline();
        return;
      }

      const res = await resilientFetch("/api/pending-launches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? "Erro ao agendar compra.");
        return;
      }

      if (mode === "TAX_AWARE") {
        setSessionTaxPlan(snapshotTax);
      } else {
        setSessionBuyPlan(snapshotBuy);
      }
      setScheduledBuyIds((prev) =>
        prev.includes(s.assetId) ? prev : [...prev, s.assetId]
      );
      showToast({
        channel: "mutation",
        kind: "success",
        title: `Compra agendada · ${s.ticker}`,
        detail: "Confirme o preço real em Pendentes quando executar.",
      });
      refreshPortfolioState(false);
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        await queueScheduleOffline();
      } else {
        setActionError("Erro ao agendar compra. Tente novamente.");
      }
    } finally {
      setRecordingKey(null);
    }
  }

  async function handleScheduleAllBuys() {
    const activeList =
      mode === "TAX_AWARE"
        ? (taxPlan?.buySuggestions ?? [])
        : (buyPlan?.suggestions ?? []);
    const remaining = activeList.filter(
      (s) =>
        s.suggestedQty > 0 &&
        s.investBRL > 0 &&
        !recordedBuyIds.includes(s.assetId) &&
        !scheduledBuyIds.includes(s.assetId)
    );
    if (remaining.length === 0) return;

    const snapshotBuy = sessionBuyPlan ?? liveBuyPlan;
    const snapshotTax = sessionTaxPlan ?? liveTaxPlan;
    const items = remaining.map((s) => ({
      assetId: s.assetId,
      type: "BUY" as const,
      quantity: s.suggestedQty,
      unitPrice: s.unitPriceNative,
      totalAmount: s.currency === "USD" ? s.investUSD : s.investBRL,
      source:
        mode === "TAX_AWARE"
          ? ("TAX_AWARE" as const)
          : ("CONTRIBUTION_PLAN" as const),
      notes:
        mode === "TAX_AWARE"
          ? "Recompra agendada via Rebalanceamento Tax-Aware"
          : "Aporte agendado via Plano de Aporte",
    }));

    if (isOffline) {
      for (const s of remaining) {
        await handleScheduleBuy(s);
      }
      return;
    }

    setSchedulingBatch("BUY");
    setActionError(null);
    try {
      const res = await resilientFetch("/api/pending-launches/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? "Erro ao agendar plano de compras.");
        return;
      }

      if (mode === "TAX_AWARE") {
        setSessionTaxPlan(snapshotTax);
      } else {
        setSessionBuyPlan(snapshotBuy);
      }
      const newlyScheduled = remaining.map((s) => s.assetId);
      setScheduledBuyIds((prev) =>
        Array.from(new Set([...prev, ...newlyScheduled]))
      );
      showToast({
        channel: "mutation",
        kind: "success",
        title: `${remaining.length} ${
          remaining.length === 1 ? "compra agendada" : "compras agendadas"
        }`,
        detail: "Disponíveis para confirmação em Pendentes.",
      });
      refreshPortfolioState(false);
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        for (const s of remaining) {
          await handleScheduleBuy(s);
        }
      } else {
        setActionError("Erro ao agendar compras. Tente novamente.");
      }
    } finally {
      setSchedulingBatch(null);
    }
  }

  async function handleRecordSell(s: TaxAwareSellSuggestion) {
    if (s.sellQty <= 0 || s.grossSellBRL <= 0) return;
    setRecordingKey(`SELL:${s.assetId}`);
    setActionError(null);

    const snapshotTax = sessionTaxPlan ?? liveTaxPlan;
    const totalInCurrency =
      s.currency === "USD" ? s.grossSellUSD : s.grossSellBRL;
    const unitInCurrency = s.unitPriceNative;
    const dateStr = getTodayLocalDateISO();
    const payload = {
      assetId: s.assetId,
      date: dateStr,
      type: "SELL",
      quantity: s.sellQty,
      unitPrice: unitInCurrency,
      totalAmount: totalInCurrency,
      notes: "Venda via Rebalanceamento Tax-Aware",
    };

    const queueSellOffline = async () => {
      await enqueueOfflineMutation({
        pillar: "LONG_TERM",
        kind: "TRANSACTION_CREATE",
        endpoint: "/api/transactions",
        method: "POST",
        payload,
        displayMeta: {
          actionLabel: "Venda (Rebalanceamento IR)",
          entityLabel: s.ticker,
          ...(s.currency === "USD"
            ? { amountUSD: s.grossSellUSD }
            : { amountBRL: s.grossSellBRL }),
          contextLabel: dateStr,
        },
      });
      setSessionTaxPlan(snapshotTax);
      setRecordedSellIds((prev) =>
        prev.includes(s.assetId) ? prev : [...prev, s.assetId]
      );
      setConfirmingSellId(null);
    };

    try {
      if (isOffline) {
        await queueSellOffline();
        return;
      }

      const res = await resilientFetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? "Erro ao registrar venda.");
        return;
      }

      setSessionTaxPlan(snapshotTax);
      setRecordedSellIds((prev) =>
        prev.includes(s.assetId) ? prev : [...prev, s.assetId]
      );
      setConfirmingSellId(null);
      refreshPortfolioState();
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        await queueSellOffline();
      } else {
        setActionError("Erro ao registrar venda. Tente novamente.");
      }
    } finally {
      setRecordingKey(null);
    }
  }

  async function handleScheduleSell(s: TaxAwareSellSuggestion) {
    if (s.sellQty <= 0 || s.grossSellBRL <= 0) return;
    setRecordingKey(`SCHED_SELL:${s.assetId}`);
    setActionError(null);

    const snapshotTax = sessionTaxPlan ?? liveTaxPlan;
    const totalInCurrency =
      s.currency === "USD" ? s.grossSellUSD : s.grossSellBRL;
    const payload = {
      pillar: "LONG_TERM" as const,
      assetId: s.assetId,
      type: "SELL" as const,
      quantity: s.sellQty,
      unitPrice: s.unitPriceNative,
      totalAmount: totalInCurrency,
      source: "TAX_AWARE" as const,
      notes: "Venda agendada via Rebalanceamento Tax-Aware",
    };

    const queueScheduleSellOffline = async () => {
      await enqueueOfflineMutation({
        pillar: "LONG_TERM",
        kind: "PENDING_LAUNCH_CREATE",
        endpoint: "/api/pending-launches",
        method: "POST",
        payload,
        displayMeta: {
          actionLabel: "Agendar venda (Rebalanceamento IR)",
          entityLabel: s.ticker,
          ...(s.currency === "USD"
            ? { amountUSD: s.grossSellUSD }
            : { amountBRL: s.grossSellBRL }),
        },
      });
      setSessionTaxPlan(snapshotTax);
      setScheduledSellIds((prev) =>
        prev.includes(s.assetId) ? prev : [...prev, s.assetId]
      );
      setConfirmingSellId(null);
      showToast({
        channel: "mutation",
        kind: "info",
        title: `Venda agendada na fila offline · ${s.ticker}`,
      });
    };

    try {
      if (isOffline) {
        await queueScheduleSellOffline();
        return;
      }

      const res = await resilientFetch("/api/pending-launches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? "Erro ao agendar venda.");
        return;
      }

      setSessionTaxPlan(snapshotTax);
      setScheduledSellIds((prev) =>
        prev.includes(s.assetId) ? prev : [...prev, s.assetId]
      );
      setConfirmingSellId(null);
      showToast({
        channel: "mutation",
        kind: "success",
        title: `Venda agendada · ${s.ticker}`,
        detail: "Confirme o preço real em Pendentes quando executar.",
      });
      refreshPortfolioState(false);
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        await queueScheduleSellOffline();
      } else {
        setActionError("Erro ao agendar venda. Tente novamente.");
      }
    } finally {
      setRecordingKey(null);
    }
  }

  async function handleScheduleAllSells() {
    const activeList = taxPlan?.sellSuggestions ?? [];
    const remaining = activeList.filter(
      (s) =>
        s.sellQty > 0 &&
        s.grossSellBRL > 0 &&
        !recordedSellIds.includes(s.assetId) &&
        !scheduledSellIds.includes(s.assetId)
    );
    if (remaining.length === 0) return;

    const snapshotTax = sessionTaxPlan ?? liveTaxPlan;
    const items = remaining.map((s) => ({
      assetId: s.assetId,
      type: "SELL" as const,
      quantity: s.sellQty,
      unitPrice: s.unitPriceNative,
      totalAmount: s.currency === "USD" ? s.grossSellUSD : s.grossSellBRL,
      source: "TAX_AWARE" as const,
      notes: "Venda agendada via Rebalanceamento Tax-Aware",
    }));

    if (isOffline) {
      for (const s of remaining) {
        await handleScheduleSell(s);
      }
      return;
    }

    setSchedulingBatch("SELL");
    setActionError(null);
    try {
      const res = await resilientFetch("/api/pending-launches/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? "Erro ao agendar vendas.");
        return;
      }

      setSessionTaxPlan(snapshotTax);
      const newlyScheduled = remaining.map((s) => s.assetId);
      setScheduledSellIds((prev) =>
        Array.from(new Set([...prev, ...newlyScheduled]))
      );
      showToast({
        channel: "mutation",
        kind: "success",
        title: `${remaining.length} ${
          remaining.length === 1 ? "venda agendada" : "vendas agendadas"
        }`,
        detail: "Disponíveis para confirmação em Pendentes.",
      });
      refreshPortfolioState(false);
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        for (const s of remaining) {
          await handleScheduleSell(s);
        }
      } else {
        setActionError("Erro ao agendar vendas. Tente novamente.");
      }
    } finally {
      setSchedulingBatch(null);
    }
  }

  function renderBuySuggestionRow(s: ContributionSuggestion) {
    const isRecorded = recordedBuyIds.includes(s.assetId);
    const isScheduled = scheduledBuyIds.includes(s.assetId);
    const isRecording = recordingKey === `BUY:${s.assetId}`;
    const isScheduling =
      recordingKey === `SCHED_BUY:${s.assetId}` || schedulingBatch === "BUY";
    const assetMeta = assetById.get(s.assetId);
    const showThesisBar = Boolean(
      assetMeta && (assetMeta.reviewNeedsAttention || assetMeta.thesisSummary)
    );

    return (
      <div key={s.assetId} className="px-4 py-3.5">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                {s.ticker}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: getAssetClassColor(s.assetClass, theme),
                  }}
                />
                {ASSET_CLASS_LABELS[s.assetClass]}
              </span>
              {s.sector && s.assetClass !== "FIXED_INCOME" && (
                <span className="truncate text-[10px] font-medium text-slate-400 dark:text-slate-500">
                  {s.sector}
                </span>
              )}
            </div>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              {maskQty(s.suggestedQty, isPrivate, s.assetClass)}{" "}
              {s.assetClass === "FIXED_INCOME" ? "reais" : "unid."}
              {s.assetClass !== "FIXED_INCOME" &&
                ` · ${formatBRL(s.unitPriceBRL)}`}
              {s.currency === "USD" && (
                <span className="ml-1 text-slate-400 dark:text-slate-500">
                  ({maskUSD(s.investUSD, isPrivate)})
                </span>
              )}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
              Meta: {Math.round(s.currentFillPct)}% →{" "}
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                {Math.round(s.postFillPct)}%
              </span>
              {" · "}Classe {formatSignedPp(s.classDiffBeforePp)} →{" "}
              {formatSignedPp(s.classDiffAfterPp)} pp
            </p>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
            <CopyableValue
              value={s.investBRL}
              display={maskBRL(s.investBRL, isPrivate)}
              isPrivate={isPrivate}
              label={`Aporte ${s.ticker}`}
              className="font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400"
            />
            {isRecorded ? (
              <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                OK
              </span>
            ) : isScheduled ? (
              <Link
                href="/pendentes"
                className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-950"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                Agendado
              </Link>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isRecording || isScheduling}
                  onClick={() => handleScheduleBuy(s)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <CalendarClock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  {isScheduling ? "..." : "Agendar"}
                </button>
                <button
                  type="button"
                  disabled={isRecording || isScheduling}
                  onClick={() => handleRecordBuy(s)}
                  className="inline-flex items-center gap-1 rounded-xl bg-brand-600 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-60"
                >
                  {isRecording ? (
                    "..."
                  ) : (
                    <>
                      <PlusCircle className="h-3.5 w-3.5" />
                      Registrar
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Inline Thesis Check Strip */}
        {showThesisBar && assetMeta && (
          <div
            className={cn(
              "mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px]",
              assetMeta.reviewNeedsAttention
                ? "border border-amber-200/80 bg-amber-50/70 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                : "border border-slate-200/70 bg-slate-50/80 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300"
            )}
          >
            <div className="min-w-0 flex-1 space-y-0.5">
              {assetMeta.reviewNeedsAttention && assetMeta.reviewReason && (
                <p className="font-semibold">{assetMeta.reviewReason}</p>
              )}
              {assetMeta.thesisSummary && (
                <p className="truncate opacity-85" title={assetMeta.thesisSummary}>
                  Tese: {assetMeta.thesisSummary}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {assetMeta.reviewNeedsAttention && (
                <button
                  type="button"
                  disabled={updatingThesisId === assetMeta.id}
                  onClick={() =>
                    handleQuickThesisAction(assetMeta, {
                      markReviewedNow: true,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3 w-3" />
                  Tese OK hoje
                </button>
              )}
              <button
                type="button"
                disabled={updatingThesisId === assetMeta.id}
                onClick={() =>
                  handleQuickThesisAction(assetMeta, {
                    thesisStatus: "HOLD_ONLY",
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <PauseCircle className="h-3 w-3" />
                Quarentena
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header + Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
          Plano de Aporte
        </h1>

        <div className="grid w-full grid-cols-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:inline-flex sm:w-auto dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => switchMode("BUY_ONLY")}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition",
              mode === "BUY_ONLY"
                ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            )}
          >
            <Compass className="h-3.5 w-3.5 shrink-0" />
            Só Aporte
          </button>
          <button
            type="button"
            onClick={() => switchMode("TAX_AWARE")}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition",
              mode === "TAX_AWARE"
                ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            )}
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            Aporte + Vendas (IR)
            {(overBandClassCount > 0 || exitPlannedCount > 0) && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-rose-500"
                title="Há classes acima da banda ou ativos em saída gradual"
              />
            )}
          </button>
        </div>
      </div>

      {initialPendingLongTermCount > 0 && (
        <div className="flex items-center justify-between gap-2.5 rounded-xl border border-amber-200/90 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200">
          <div className="flex min-w-0 items-center gap-2">
            <CalendarClock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="min-w-0">
              Você tem{" "}
              <strong>
                {initialPendingLongTermCount}{" "}
                {initialPendingLongTermCount === 1
                  ? "lançamento pendente"
                  : "lançamentos pendentes"}
              </strong>{" "}
              de Longo Prazo{" "}
              <span className="hidden sm:inline text-amber-800/80 dark:text-amber-300/80">
                (não entram no cálculo até confirmar)
              </span>
              .
            </span>
          </div>
          <Link
            href="/pendentes"
            className="inline-flex shrink-0 items-center gap-1 font-semibold text-amber-800 hover:underline dark:text-amber-300"
          >
            Ver pendentes
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Fechar aviso de erro"
            className="rounded-lg p-0.5 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/50"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Prominent Amount Input + Collapsible Options */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-end gap-2.5">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="contribution-amount"
              className="mb-1 block text-xs font-semibold text-slate-500 dark:text-slate-400"
            >
              {mode === "TAX_AWARE"
                ? "Aporte novo adicional (R$, pode ser 0)"
                : "Valor do aporte (R$)"}
            </label>
            <input
              id="contribution-amount"
              type="number"
              min="0"
              step="50"
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                resetSession();
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 font-mono text-lg font-bold text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900"
            />
          </div>

          <button
            type="button"
            onClick={() => setOptionsOpen((prev) => !prev)}
            aria-expanded={optionsOpen}
            className={cn(
              "inline-flex h-[46px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors",
              optionsOpen || hasCustomOptions
                ? "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-900/60 dark:bg-brand-950/60 dark:text-brand-300"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Opções</span>
            {hasCustomOptions && (
              <span className="h-1.5 w-1.5 rounded-full bg-brand-600 dark:bg-brand-400" />
            )}
          </button>
        </div>

        {/* Collapsible Options Panel */}
        {optionsOpen && (
          <div className="mt-4 space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            {/* Tax-Aware Specific Controls */}
            {mode === "TAX_AWARE" && taxPlan && (
              <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Alvo das vendas
                  </p>
                  <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-800/60">
                    <button
                      type="button"
                      onClick={() => {
                        setTargetMode("BAND_EDGE");
                        resetSession();
                      }}
                      className={cn(
                        "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                        targetMode === "BAND_EDGE"
                          ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                      )}
                    >
                      Borda da banda
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTargetMode("EXACT_TARGET");
                        resetSession();
                      }}
                      className={cn(
                        "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                        targetMode === "EXACT_TARGET"
                          ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                      )}
                    >
                      Meta exata
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {targetMode === "BAND_EDGE"
                      ? "Vende apenas o excesso acima do teto da banda 5/25 (menor giro e menor IR)."
                      : "Traz classes acima da meta de volta ao percentual exato."}
                  </p>
                </div>

                <div className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
                  <label className="flex cursor-pointer items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={zeroTaxOnly}
                      onChange={(e) => {
                        setZeroTaxOnly(e.target.checked);
                        resetSession();
                      }}
                      className="rounded border-slate-300 accent-brand-600"
                    />
                    Apenas vendas sem IR (Modo Zero-IR)
                  </label>

                  <label className="flex cursor-pointer items-start gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={respectBr20kExemption}
                      onChange={(e) => {
                        setRespectBr20kExemption(e.target.checked);
                        resetSession();
                      }}
                      className="mt-0.5 rounded border-slate-300 accent-brand-600"
                    />
                    <span>
                      Respeitar isenção R$ 20k/mês (Ações BR)
                      <span className="block font-mono text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        Usado no mês:{" "}
                        {maskBRL(taxContext.brStockMonthlySoldBRL, isPrivate)} ·
                        Disponível:{" "}
                        {maskBRL(
                          taxContext.brStockExemptionRemainingBRL,
                          isPrivate
                        )}
                      </span>
                    </span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={includeExitPlannedSells}
                      onChange={(e) => {
                        setIncludeExitPlannedSells(e.target.checked);
                        resetSession();
                      }}
                      className="rounded border-slate-300 accent-brand-600"
                    />
                    Incluir ativos em Saída gradual ({exitPlannedCount})
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={includeFixedIncomeSells}
                      onChange={(e) => {
                        setIncludeFixedIncomeSells(e.target.checked);
                        resetSession();
                      }}
                      className="rounded border-slate-300 accent-brand-600"
                    />
                    Incluir Renda Fixa nas vendas
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={reserveTaxFromProceeds}
                      onChange={(e) => {
                        setReserveTaxFromProceeds(e.target.checked);
                        resetSession();
                      }}
                      className="rounded border-slate-300 accent-brand-600"
                    />
                    Descontar IR estimado do valor de recompra
                  </label>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">
                      Máximo de vendas
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {maxSellAssets}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={maxSellAssets}
                    onChange={(e) => {
                      setMaxSellAssets(Number(e.target.value));
                      resetSession();
                    }}
                    aria-label="Quantidade máxima de vendas"
                    className="h-2 w-full cursor-pointer accent-brand-600"
                  />
                </div>
              </div>
            )}

            {/* Sector-Aware Toggle */}
            {hasAnySectorGoals && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={respectSectorGoals}
                  onChange={(e) => {
                    setRespectSectorGoals(e.target.checked);
                    resetSession();
                  }}
                  className="mt-0.5 rounded border-slate-300 accent-brand-600"
                />
                <span>
                  <span className="font-semibold">
                    Respeitar metas setoriais (Classe → Setor → Ativo)
                  </span>
                  <span className="mt-0.5 block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                    Nivela setores da Renda Variável antes de escolher ativos,
                    evitando inflar setores já acima da meta.
                  </span>
                </span>
              </label>
            )}

            {/* Strategy Selector */}
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                Critério de balanceamento (compras)
              </p>
              <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-800/60">
                <button
                  type="button"
                  onClick={() => {
                    setStrategy("RELATIVE");
                    resetSession();
                  }}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    strategy === "RELATIVE"
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  Proporcional
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStrategy("ABSOLUTE");
                    resetSession();
                  }}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    strategy === "ABSOLUTE"
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  Déficit R$
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                {strategy === "RELATIVE"
                  ? "Nivela classes, setores e ativos pelo % de preenchimento da meta (evita viés de tamanho)."
                  : "Prioriza os maiores déficits absolutos em reais (R$) antes de ratear excedentes."}
              </p>
            </div>

            {/* Max Buy Assets Slider */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {mode === "TAX_AWARE"
                    ? "Máximo de compras"
                    : "Máximo de ativos"}
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {maxAssets}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={maxAssets}
                onChange={(e) => {
                  setMaxAssets(Number(e.target.value));
                  resetSession();
                }}
                aria-label="Quantidade máxima de ativos"
                className="h-2 w-full cursor-pointer accent-brand-600"
              />
            </div>

            {/* Ignored Classes */}
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                Ignorar classes
              </p>
              <div className="flex flex-wrap gap-1.5">
                {INVESTMENT_CLASSES.map((cls) => {
                  const ignored = ignoredClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => toggleIgnoreClass(cls)}
                      className={cn(
                        "rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors",
                        ignored
                          ? "border-rose-200 bg-rose-50 text-rose-700 line-through dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      )}
                    >
                      {ASSET_CLASS_LABELS[cls]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Ignored Tickers */}
            {eligibleFilterAssets.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Ignorar ativos
                    {ignoredTickers.length > 0 && (
                      <span className="ml-1.5 font-mono text-[11px] text-rose-600 dark:text-rose-400">
                        ({ignoredTickers.length})
                      </span>
                    )}
                  </p>
                  {ignoredTickers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setIgnoredTickers([]);
                        resetSession();
                      }}
                      className="text-[11px] font-semibold text-brand-600 hover:underline dark:text-brand-400"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pr-0.5">
                  {eligibleFilterAssets.map((asset) => {
                    const upper = asset.ticker.toUpperCase();
                    const ignored = ignoredTickers.includes(upper);
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => toggleIgnoreTicker(upper)}
                        className={cn(
                          "rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold transition-colors",
                          ignored
                            ? "border-rose-200 bg-rose-50 text-rose-700 line-through dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        )}
                      >
                        {asset.ticker}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Contextual Banner in BUY_ONLY when a class stays OVER_BAND even after the contribution */}
      {mode === "BUY_ONLY" && remainingOverBandAfterBuyOnly.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <span className="flex items-center gap-2 font-medium">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              {remainingOverBandAfterBuyOnly.length === 1
                ? `${remainingOverBandAfterBuyOnly[0].label} segue acima da banda mesmo após o aporte.`
                : `${remainingOverBandAfterBuyOnly.length} classes seguem acima da banda mesmo após o aporte.`}
            </span>
          </span>
          <button
            type="button"
            onClick={() => switchMode("TAX_AWARE")}
            className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-700 shadow-2xs ring-1 ring-amber-200 hover:bg-amber-50 dark:bg-slate-900 dark:text-brand-300 dark:ring-amber-800"
          >
            Simular Tax-Aware →
          </button>
        </div>
      )}

      {/* Thesis-blocked & Sector Warnings Strip */}
      {(activeThesisBlockedTickers.length > 0 ||
        activeSectorWarnings.length > 0) && (
        <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
          {activeThesisBlockedTickers.length > 0 && (
            <p className="flex items-center gap-1.5">
              <PauseCircle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong>Bloqueados por tese</strong> (Quarentena/Saída):{" "}
                <span className="font-mono">
                  {activeThesisBlockedTickers.join(", ")}
                </span>
              </span>
            </p>
          )}
          {activeSectorWarnings.map((w) => (
            <p
              key={`${w.assetClass}::${w.sector}`}
              className="flex items-center gap-1.5"
            >
              <Layers className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" />
              <span>{w.message}</span>
            </p>
          ))}
        </div>
      )}

      {/* Summary KPI Strip */}
      {mode === "BUY_ONLY" && buyPlan ? (
        <div className="grid grid-cols-3 divide-x divide-slate-200/70 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0 px-3 py-2.5 sm:px-4">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Alocado
            </p>
            <CopyableValue
              value={buyPlan.totalAllocatedBRL}
              display={maskBRL(buyPlan.totalAllocatedBRL, isPrivate)}
              isPrivate={isPrivate}
              label="Total alocado"
              className="mt-0.5 truncate font-mono text-sm font-bold text-emerald-700 tabular-nums sm:text-base dark:text-emerald-400"
            />
          </div>
          <div className="min-w-0 px-3 py-2.5 sm:px-4">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Sobra
            </p>
            <CopyableValue
              value={buyPlan.remainingBRL}
              display={maskBRL(buyPlan.remainingBRL, isPrivate)}
              isPrivate={isPrivate}
              label="Sobra"
              className="mt-0.5 truncate font-mono text-sm font-bold text-slate-700 tabular-nums sm:text-base dark:text-slate-200"
            />
          </div>
          <div className="min-w-0 px-3 py-2.5 sm:px-4">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Desvio
            </p>
            <p
              className={cn(
                "mt-0.5 truncate font-mono text-xs font-bold tabular-nums sm:text-sm",
                driftImproved
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-slate-700 dark:text-slate-200"
              )}
            >
              {summary.totalInvestedValueBRL > 0
                ? `${formatPpNumber(activeDriftBefore)} → ${formatPpNumber(activeDriftAfter)} pp`
                : `${formatPpNumber(activeDriftAfter)} pp`}
            </p>
          </div>
        </div>
      ) : taxPlan ? (
        <div className="grid grid-cols-2 divide-y divide-slate-200/70 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0 border-r border-slate-200/70 px-3 py-2.5 sm:border-r-0 sm:px-4 dark:border-slate-800">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Vendas
            </p>
            <CopyableValue
              value={taxPlan.totalGrossSellBRL}
              display={maskBRL(taxPlan.totalGrossSellBRL, isPrivate)}
              isPrivate={isPrivate}
              label="Vendas brutas"
              className="mt-0.5 truncate font-mono text-sm font-bold text-rose-600 tabular-nums sm:text-base dark:text-rose-400"
            />
          </div>
          <div className="min-w-0 px-3 py-2.5 sm:px-4">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              IR estimado
            </p>
            <p
              className={cn(
                "mt-0.5 truncate font-mono text-sm font-bold tabular-nums sm:text-base",
                taxPlan.totalEstimatedTaxBRL <= 0.005
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-amber-700 dark:text-amber-400"
              )}
            >
              {maskBRL(taxPlan.totalEstimatedTaxBRL, isPrivate)}
            </p>
          </div>
          <div className="min-w-0 border-r border-slate-200/70 px-3 py-2.5 sm:border-r-0 sm:px-4 dark:border-slate-800">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Compras
            </p>
            <CopyableValue
              value={taxPlan.totalBoughtBRL}
              display={maskBRL(taxPlan.totalBoughtBRL, isPrivate)}
              isPrivate={isPrivate}
              label="Compras"
              className="mt-0.5 truncate font-mono text-sm font-bold text-emerald-700 tabular-nums sm:text-base dark:text-emerald-400"
            />
          </div>
          <div className="min-w-0 px-3 py-2.5 sm:px-4">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Desvio
            </p>
            <p
              className={cn(
                "mt-0.5 truncate font-mono text-xs font-bold tabular-nums sm:text-sm",
                driftImproved
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-slate-700 dark:text-slate-200"
              )}
            >
              {formatPpNumber(activeDriftBefore)} →{" "}
              {formatPpNumber(activeDriftAfter)} pp
            </p>
          </div>
        </div>
      ) : null}

      {/* Tax-Aware Warnings */}
      {mode === "TAX_AWARE" && taxPlan && taxPlan.warnings.length > 0 && (
        <div className="space-y-1.5">
          {taxPlan.warnings.map((w) => (
            <div
              key={w.code}
              className={cn(
                "flex items-start gap-2 rounded-xl border px-3.5 py-2 text-xs",
                w.severity === "warning"
                  ? "border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                  : "border-slate-200/80 bg-slate-50/80 text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300"
              )}
            >
              {w.severity === "warning" ? (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              ) : (
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" />
              )}
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Collapsible Class & Sector Impact Preview */}
      {((mode === "BUY_ONLY" && buyPlan && buyPlan.totalAllocatedBRL > 0) ||
        (mode === "TAX_AWARE" &&
          taxPlan &&
          (taxPlan.totalGrossSellBRL > 0 || taxPlan.totalBoughtBRL > 0))) && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setImpactOpen((prev) => !prev)}
            aria-expanded={impactOpen}
            className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
          >
            <div className="flex min-w-0 items-center gap-2">
              <TrendingDown className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-100">
                Impacto por classe{activeSectorImpacts.length > 0 ? " e setor" : ""}
              </span>
            </div>
            {impactOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            )}
          </button>

          {impactOpen && (
            <div className="space-y-4 border-t border-slate-100 px-4 py-3.5 dark:border-slate-800">
              <div className="space-y-2.5">
                {(mode === "TAX_AWARE" && taxPlan
                  ? taxPlan.classImpacts.filter(
                      (c) =>
                        c.targetPct > 0 ||
                        c.actualPctBefore > 0 ||
                        c.soldBRL > 0 ||
                        c.boughtBRL > 0
                    )
                  : (buyPlan?.classImpacts ?? [])
                      .filter(
                        (c) =>
                          c.targetPct > 0 ||
                          c.actualPctBefore > 0 ||
                          c.allocatedBRL > 0
                      )
                      .map((c) => ({
                        ...c,
                        soldBRL: 0,
                        boughtBRL: c.allocatedBRL,
                      }))
                ).map((cls) => {
                  const color = getAssetClassColor(cls.assetClass, theme);
                  const beforeWidth = Math.min(
                    100,
                    Math.max(0, cls.actualPctBefore)
                  );
                  const afterWidth = Math.min(
                    100,
                    Math.max(0, cls.actualPctAfter)
                  );
                  const targetPos = Math.min(100, Math.max(0, cls.targetPct));
                  const bandLeft = Math.max(0, Math.min(100, cls.lowerBandPct));
                  const bandWidth = Math.max(
                    0,
                    Math.min(100, cls.upperBandPct) - bandLeft
                  );
                  const closerToTarget =
                    Math.abs(cls.diffAfterPp) < Math.abs(cls.diffBeforePp) - 0.05;

                  return (
                    <div key={cls.assetClass} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                          <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                            {cls.label}
                          </span>
                          {cls.soldBRL > 0 && (
                            <span className="shrink-0 rounded-md bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700 tabular-nums dark:bg-rose-950/60 dark:text-rose-300">
                              -{maskBRL(cls.soldBRL, isPrivate)}
                            </span>
                          )}
                          {cls.boughtBRL > 0 && (
                            <span className="shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 tabular-nums dark:bg-emerald-950/60 dark:text-emerald-300">
                              +{maskBRL(cls.boughtBRL, isPrivate)}
                            </span>
                          )}
                          {cls.bandStatusBefore !== cls.bandStatusAfter && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {bandStatusLabel(cls.bandStatusBefore)} →{" "}
                              {bandStatusLabel(cls.bandStatusAfter)}
                            </span>
                          )}
                        </div>

                        <span
                          className={cn(
                            "shrink-0 font-mono text-[11px] font-semibold tabular-nums",
                            closerToTarget
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-slate-500 dark:text-slate-400"
                          )}
                        >
                          {formatSignedPp(cls.diffBeforePp)} →{" "}
                          {formatSignedPp(cls.diffAfterPp)} pp
                        </span>
                      </div>

                      <div className="relative h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        {bandWidth > 0 && (
                          <div
                            aria-hidden="true"
                            className="absolute inset-y-0 bg-slate-300/60 dark:bg-slate-600/45"
                            style={{
                              left: `${bandLeft}%`,
                              width: `${bandWidth}%`,
                            }}
                          />
                        )}
                        <div
                          className="absolute inset-y-0 left-0 rounded-full opacity-35"
                          style={{
                            width: `${Math.max(beforeWidth, afterWidth)}%`,
                            backgroundColor: color,
                          }}
                        />
                        <div
                          className="absolute inset-y-0 left-0 rounded-full transition-[width]"
                          style={{
                            width: `${afterWidth}%`,
                            backgroundColor: color,
                          }}
                        />
                        {targetPos > 0 && targetPos < 100 && (
                          <span
                            aria-hidden="true"
                            title={`Meta: ${formatPpNumber(cls.targetPct)}%`}
                            className="absolute inset-y-0 w-0.5 bg-slate-900/75 dark:bg-slate-100/80"
                            style={{ left: `${targetPos}%` }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Sector Impact Sub-Section */}
              {respectSectorGoals && activeSectorImpacts.length > 0 && (
                <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Impacto por setor (RV)
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {activeSectorImpacts
                      .filter(
                        (s) =>
                          s.allocatedBRL > 0 || Math.abs(s.diffBeforePp) > 1
                      )
                      .slice(0, 8)
                      .map((s) => (
                        <div
                          key={`${s.assetClass}::${s.sector}`}
                          className="flex items-center justify-between gap-2 rounded-lg bg-slate-50/80 px-2.5 py-1.5 text-[11px] dark:bg-slate-800/40"
                        >
                          <div className="min-w-0">
                            <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                              {s.sector}
                            </span>
                            <span className="ml-1 text-[10px] text-slate-400 dark:text-slate-500">
                              {ASSET_CLASS_LABELS[s.assetClass]}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5 font-mono tabular-nums">
                            {s.allocatedBRL > 0 && (
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                +{maskBRL(s.allocatedBRL, isPrivate)}
                              </span>
                            )}
                            <span className="text-slate-500 dark:text-slate-400">
                              {formatSignedPp(s.diffBeforePp)} →{" "}
                              {formatSignedPp(s.diffAfterPp)} pp
                            </span>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAX-AWARE SELL SUGGESTIONS */}
      {mode === "TAX_AWARE" && taxPlan && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <ArrowDownCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                1. Sugestões de Venda (Tax-Aware)
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                {targetMode === "BAND_EDGE" ? "Borda 5/25" : "Meta exata"}
                {zeroTaxOnly && " · Zero IR"}
                {taxPlan.totalTaxLossHarvestedBRL > 0 &&
                  ` · Crédito prej. ${maskBRL(taxPlan.totalTaxLossHarvestedBRL, isPrivate)}`}
              </span>
              {taxPlan.sellSuggestions.some(
                (s) =>
                  !recordedSellIds.includes(s.assetId) &&
                  !scheduledSellIds.includes(s.assetId)
              ) && (
                <button
                  type="button"
                  disabled={schedulingBatch !== null}
                  onClick={() => void handleScheduleAllSells()}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-60 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950"
                >
                  <CalendarClock className="h-3 w-3" />
                  {schedulingBatch === "SELL"
                    ? "Agendando..."
                    : "Agendar todas"}
                </button>
              )}
            </div>
          </div>

          {taxPlan.sellSuggestions.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-400 dark:text-slate-500">
              Nenhuma venda necessária — nenhuma classe ultrapassa{" "}
              {targetMode === "BAND_EDGE"
                ? "a banda de tolerância após o aporte."
                : "a meta após o aporte."}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {taxPlan.sellSuggestions.map((s) => {
                const isRecorded = recordedSellIds.includes(s.assetId);
                const isScheduled = scheduledSellIds.includes(s.assetId);
                const isRecording = recordingKey === `SELL:${s.assetId}`;
                const isScheduling =
                  recordingKey === `SCHED_SELL:${s.assetId}` ||
                  schedulingBatch === "SELL";
                const isConfirming = confirmingSellId === s.assetId;
                const badge = renderTaxReasonBadge(s, isPrivate);

                return (
                  <div
                    key={s.assetId}
                    className="flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                          {s.ticker}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: getAssetClassColor(
                                s.assetClass,
                                theme
                              ),
                            }}
                          />
                          {ASSET_CLASS_LABELS[s.assetClass]}
                        </span>
                        {s.isExitPlanned && (
                          <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                            Saída gradual
                          </span>
                        )}
                        <span
                          className={cn(
                            "rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                            badge.className
                          )}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        Vender {maskQty(s.sellQty, isPrivate, s.assetClass)}{" "}
                        {s.assetClass === "FIXED_INCOME" ? "reais" : "unid."}
                        {s.assetClass !== "FIXED_INCOME" &&
                          ` · ${formatBRL(s.unitPriceBRL)}`}
                        {s.currency === "USD" && (
                          <span className="ml-1 text-slate-400 dark:text-slate-500">
                            ({maskUSD(s.grossSellUSD, isPrivate)})
                          </span>
                        )}
                      </p>
                      {s.hasFutureMaturity && (
                        <p className="mt-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                          Atenção: título de Renda Fixa com vencimento futuro —
                          verifique liquidez/marcação a mercado antes de resgatar.
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                      <CopyableValue
                        value={s.grossSellBRL}
                        display={`-${maskBRL(s.grossSellBRL, isPrivate)}`}
                        isPrivate={isPrivate}
                        label={`Venda ${s.ticker}`}
                        className="font-mono text-sm font-bold text-rose-600 tabular-nums dark:text-rose-400"
                      />
                      {isRecorded ? (
                        <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          OK
                        </span>
                      ) : isScheduled ? (
                        <Link
                          href="/pendentes"
                          className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-950"
                        >
                          <CalendarClock className="h-3.5 w-3.5" />
                          Agendado
                        </Link>
                      ) : isConfirming ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isRecording}
                            onClick={() => handleRecordSell(s)}
                            className="rounded-xl bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                          >
                            {isRecording ? "..." : "Confirmar"}
                          </button>
                          <button
                            type="button"
                            disabled={isRecording}
                            onClick={() => setConfirmingSellId(null)}
                            className="rounded-xl border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isScheduling}
                            onClick={() => handleScheduleSell(s)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <CalendarClock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                            {isScheduling ? "..." : "Agendar"}
                          </button>
                          <button
                            type="button"
                            disabled={isScheduling}
                            onClick={() => setConfirmingSellId(s.assetId)}
                            className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-60 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950"
                          >
                            Registrar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* BUY SUGGESTIONS (BOTH MODES) */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-brand-600 dark:text-brand-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {mode === "TAX_AWARE"
                ? "2. Sugestão de Compras (Aporte + Vendas)"
                : "Sugestão de Compras"}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
              {strategy === "RELATIVE" ? "Proporcional" : "Déficit R$"}
              {hasAnySectorGoals && respectSectorGoals && " · Setores"} ·{" "}
              {maxAssets} {maxAssets === 1 ? "ativo" : "ativos"}
              {ignoredClasses.length > 0 && ` · -${ignoredClasses.length} cl.`}
              {ignoredTickers.length > 0 && ` · -${ignoredTickers.length} at.`}
            </span>
            {(mode === "TAX_AWARE"
              ? (taxPlan?.buySuggestions ?? [])
              : (buyPlan?.suggestions ?? [])
            ).some(
              (s) =>
                !recordedBuyIds.includes(s.assetId) &&
                !scheduledBuyIds.includes(s.assetId)
            ) && (
              <button
                type="button"
                disabled={schedulingBatch !== null}
                onClick={() => void handleScheduleAllBuys()}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-60 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950"
              >
                <CalendarClock className="h-3 w-3" />
                {schedulingBatch === "BUY" ? "Agendando..." : "Agendar todos"}
              </button>
            )}
          </div>
        </div>

        {/* Active Session Recording / Scheduling Banner */}
        {((mode === "BUY_ONLY" && sessionBuyPlan && handledBuyIds.length > 0) ||
          (mode === "TAX_AWARE" &&
            sessionTaxPlan &&
            (recordedSellIds.length > 0 ||
              scheduledSellIds.length > 0 ||
              handledBuyIds.length > 0))) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-emerald-50/70 px-4 py-2.5 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/40">
            <span className="font-medium text-emerald-800 dark:text-emerald-200">
              {mode === "TAX_AWARE"
                ? `${recordedSellIds.length + scheduledSellIds.length}/${sessionTaxPlan?.sellSuggestions.length ?? 0} vendas · ${handledBuyIds.length}/${sessionTaxPlan?.buySuggestions.length ?? 0} compras tratadas`
                : `${handledBuyIds.length} de ${sessionBuyPlan?.suggestions.length ?? 0} ${handledBuyIds.length === 1 ? "tratado" : "tratados"} (${maskBRL(recordedBuyTotalBRL, isPrivate)})${scheduledBuyIds.length > 0 ? ` · ${scheduledBuyIds.length} agend.` : ""}`}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {(scheduledBuyIds.length > 0 || scheduledSellIds.length > 0) && (
                <Link
                  href="/pendentes"
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-100/90 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-200/80 dark:bg-amber-950/70 dark:text-amber-300 dark:hover:bg-amber-900/60"
                >
                  <CalendarClock className="h-3 w-3" />
                  Abrir Pendentes
                </Link>
              )}
              {mode === "BUY_ONLY" && remainingSessionBudgetBRL > 0.01 ? (
                <button
                  type="button"
                  onClick={handleRecalculateRemaining}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 shadow-2xs ring-1 ring-emerald-200 transition-colors hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300 dark:ring-emerald-800 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  Recalcular ({maskBRL(remainingSessionBudgetBRL, isPrivate)})
                </button>
              ) : mode === "TAX_AWARE" ? (
                <button
                  type="button"
                  onClick={resetSession}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 shadow-2xs ring-1 ring-emerald-200 transition-colors hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300 dark:ring-emerald-800 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3 w-3" />
                  Atualizar simulação
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Aporte concluído
                </span>
              )}
            </div>
          </div>
        )}

        {(mode === "TAX_AWARE"
          ? (taxPlan?.buySuggestions ?? [])
          : (buyPlan?.suggestions ?? [])
        ).length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-400 dark:text-slate-500">
            {mode === "TAX_AWARE" && taxPlan && taxPlan.buyBudgetBRL <= 0
              ? "Sem caixa de compra (sem vendas sugeridas e aporte novo zerado)."
              : amountBRL <= 0 && mode === "BUY_ONLY"
                ? "Informe um valor para calcular as sugestões."
                : "Valor insuficiente para o lote mínimo dos ativos elegíveis (1 cota B3 ou US$ 5 nos EUA)."}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(mode === "TAX_AWARE"
              ? (taxPlan?.buySuggestions ?? [])
              : (buyPlan?.suggestions ?? [])
            ).map((s) => renderBuySuggestionRow(s))}
          </div>
        )}
      </section>

      {/* Transparent Tax Estimation Disclaimer */}
      {mode === "TAX_AWARE" && (
        <p className="px-1 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
          Estimativa educativa baseada no preço médio registrado: Ações BR (isento
          até R$ 20 mil/mês em vendas à vista; 15% acima), FIIs (20%), EUA (15%
          anual pela Lei 14.754/2023) e Renda Fixa (tabela regressiva ou isento).
          ETFs e BDRs na B3 não têm isenção de R$ 20 mil. Confira sempre seus
          informes fiscais antes de emitir DARF ou declarar o IR.
        </p>
      )}
    </div>
  );
}
