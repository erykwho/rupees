"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Compass,
  Pencil,
  PiggyBank,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { CopyableValue } from "@/components/copyable-value";
import { useNetworkStatus } from "@/components/network-status-provider";
import { usePrivacy } from "@/components/privacy-provider";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast-provider";
import {
  PENDING_LAUNCH_SOURCE_LABELS,
  PENDING_SAVINGS_MODE_LABELS,
  type PendingLaunchPillar,
  type PendingLaunchesPageData,
  type PendingSavingsModeKey,
  type PendingSavingsMovementDTO,
  type PendingTransactionDTO,
  type UnitPriceRecalcLockMode,
  computeUnitPriceDelta,
  recomputeOnQuantityChange,
  recomputeOnTotalChange,
  recomputeOnUnitPriceChange,
  supportsFractionalShareRecalc,
} from "@/lib/domain/pending-launches";
import {
  ALL_ASSET_CLASSES,
  ASSET_CLASS_LABELS,
  type AssetClassKey,
  FIXED_INCOME_INDEX_LABELS,
  type TransactionTypeKey,
  formatCurrency,
  isFixedIncomeClass,
} from "@/lib/domain/types";
import { getTodayLocalDateISO } from "@/lib/formatters";
import {
  getFriendlyNetworkErrorMessage,
  isNetworkUnavailableError,
  resilientFetch,
} from "@/lib/offline/resilient-fetch";
import { maskBRL, maskCurrency, maskQty } from "@/lib/privacy";
import { emitAuditHistoryChanged } from "@/lib/undo-history-bus";
import { cn } from "@/lib/utils";

type PillarFilter = "ALL" | PendingLaunchPillar;

interface PendingLaunchesViewProps {
  initialData: PendingLaunchesPageData;
}

interface ConfirmLongTermForm {
  date: string;
  quantity: string;
  unitPrice: string;
  totalAmount: string;
  fixedIncomeRate: string;
  notes: string;
  lockMode: UnitPriceRecalcLockMode;
}

interface ConfirmSavingsForm {
  date: string;
  goalId: string;
  vehicleId: string;
  destGoalId: string;
  destVehicleId: string;
  amount: string;
  notes: string;
}

interface ScheduleFormState {
  editingId?: string;
  pillar: PendingLaunchPillar;
  // Long-term fields
  assetClassFilter: AssetClassKey | "ALL";
  assetId: string;
  txType: TransactionTypeKey;
  quantity: string;
  unitPrice: string;
  totalAmount: string;
  fixedIncomeRate: string;
  // Savings fields
  savingsMode: PendingSavingsModeKey;
  goalId: string;
  vehicleId: string;
  destGoalId: string;
  destVehicleId: string;
  savingsAmount: string;
  // Shared fields
  scheduledDate: string;
  notes: string;
}

function parseLocaleNumber(raw: string): number {
  const trimmed = raw.trim().replace(/\s+/g, "");
  if (!trimmed) return Number.NaN;
  if (trimmed.includes(",") && trimmed.includes(".")) {
    return Number(trimmed.replace(/\./g, "").replace(",", "."));
  }
  return Number(trimmed.replace(",", "."));
}

function formatDateBr(dateOnlyOrIso: string): string {
  const iso = dateOnlyOrIso.includes("T")
    ? dateOnlyOrIso
    : `${dateOnlyOrIso}T12:00:00.000Z`;
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

function formatInputDecimal(value: number, maxDecimals: number): string {
  if (!Number.isFinite(value)) return "";
  return Number(value.toFixed(maxDecimals)).toString();
}

export function PendingLaunchesView({ initialData }: PendingLaunchesViewProps) {
  const router = useRouter();
  const [, startRefreshTransition] = useTransition();
  const { isPrivate } = usePrivacy();
  const { isOffline, enqueueOfflineMutation } = useNetworkStatus();
  const { showToast } = useToast();

  const [pillarFilter, setPillarFilter] = useState<PillarFilter>("ALL");

  // Confirm modals
  const [confirmTx, setConfirmTx] = useState<PendingTransactionDTO | null>(
    null
  );
  const [confirmTxForm, setConfirmTxForm] = useState<ConfirmLongTermForm>({
    date: getTodayLocalDateISO(),
    quantity: "",
    unitPrice: "",
    totalAmount: "",
    fixedIncomeRate: "",
    notes: "",
    lockMode: "KEEP_QUANTITY",
  });

  const [confirmSavings, setConfirmSavings] =
    useState<PendingSavingsMovementDTO | null>(null);
  const [confirmSavingsForm, setConfirmSavingsForm] =
    useState<ConfirmSavingsForm>({
      date: getTodayLocalDateISO(),
      goalId: "",
      vehicleId: "",
      destGoalId: "",
      destVehicleId: "",
      amount: "",
      notes: "",
    });

  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  // Create / Edit modal
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleForm, setScheduleForm] = useState<ScheduleFormState>({
    pillar: "LONG_TERM",
    assetClassFilter: "ALL",
    assetId: "",
    txType: "BUY",
    quantity: "",
    unitPrice: "",
    totalAmount: "",
    fixedIncomeRate: "",
    savingsMode: "DEPOSIT",
    goalId: "",
    vehicleId: "",
    destGoalId: "",
    destVehicleId: "",
    savingsAmount: "",
    scheduledDate: "",
    notes: "",
  });

  // Delete confirmation dialog
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    pillar: PendingLaunchPillar;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { longTermItems, savingsItems, counts, assets, savingsGoals, savingsVehicles } =
    initialData;

  const activeGoals = useMemo(
    () => savingsGoals.filter((g) => !g.isClosed),
    [savingsGoals]
  );
  const activeVehicles = useMemo(
    () => savingsVehicles.filter((v) => !v.isArchived),
    [savingsVehicles]
  );

  const availableClasses = useMemo(
    () =>
      ALL_ASSET_CLASSES.filter((cls) =>
        assets.some((a) => a.assetClass === cls)
      ),
    [assets]
  );

  const filteredScheduleAssets = useMemo(
    () =>
      scheduleForm.assetClassFilter === "ALL"
        ? assets
        : assets.filter((a) => a.assetClass === scheduleForm.assetClassFilter),
    [assets, scheduleForm.assetClassFilter]
  );

  const selectedScheduleAsset = useMemo(
    () => assets.find((a) => a.id === scheduleForm.assetId) ?? null,
    [assets, scheduleForm.assetId]
  );

  const showLongTermSection =
    pillarFilter === "ALL" || pillarFilter === "LONG_TERM";
  const showSavingsSection =
    pillarFilter === "ALL" || pillarFilter === "SAVINGS";

  const visibleCount =
    pillarFilter === "ALL"
      ? counts.total
      : pillarFilter === "LONG_TERM"
        ? counts.longTerm
        : counts.savings;

  function triggerRefresh(withAuditEvent = false) {
    if (withAuditEvent) {
      emitAuditHistoryChanged();
    }
    startRefreshTransition(() => {
      router.refresh();
    });
  }

  // ---- Confirm Long-Term modal handlers ----

  function openConfirmTxModal(item: PendingTransactionDTO) {
    setConfirmError(null);
    setConfirmTx(item);
    setConfirmTxForm({
      date: item.scheduledDate ?? getTodayLocalDateISO(),
      quantity: formatInputDecimal(item.quantity, 8),
      unitPrice: formatInputDecimal(item.unitPrice, 6),
      totalAmount: formatInputDecimal(item.totalAmount, 2),
      fixedIncomeRate:
        item.fixedIncomeRate !== null ? String(item.fixedIncomeRate) : "",
      notes: item.notes ?? "",
      lockMode: "KEEP_QUANTITY",
    });
  }

  function handleConfirmTxUnitPriceChange(rawValue: string) {
    setConfirmTxForm((prev) => {
      const next = { ...prev, unitPrice: rawValue };
      const unitPrice = parseLocaleNumber(rawValue);
      const quantity = parseLocaleNumber(prev.quantity);
      const totalAmount = parseLocaleNumber(prev.totalAmount);
      if (Number.isFinite(unitPrice) && unitPrice > 0) {
        const computed = recomputeOnUnitPriceChange({
          quantity,
          unitPrice,
          totalAmount,
          lockMode: prev.lockMode,
        });
        if (prev.lockMode === "KEEP_TOTAL") {
          next.quantity = formatInputDecimal(computed.quantity, 6);
        } else {
          next.totalAmount = formatInputDecimal(computed.totalAmount, 2);
        }
      }
      return next;
    });
  }

  function handleConfirmTxQtyChange(rawValue: string) {
    setConfirmTxForm((prev) => {
      const next = { ...prev, quantity: rawValue };
      const quantity = parseLocaleNumber(rawValue);
      const unitPrice = parseLocaleNumber(prev.unitPrice);
      const totalAmount = parseLocaleNumber(prev.totalAmount);
      if (confirmTx && (isFixedIncomeClass(confirmTx.asset.assetClass) || confirmTx.type === "BALANCE_ADJUSTMENT")) {
        next.totalAmount = rawValue;
        return next;
      }
      const computed = recomputeOnQuantityChange({
        quantity,
        unitPrice,
        totalAmount,
      });
      if (Number.isFinite(computed.totalAmount) && Number.isFinite(quantity) && quantity !== 0 && unitPrice > 0) {
        next.totalAmount = formatInputDecimal(computed.totalAmount, 2);
      }
      return next;
    });
  }

  function handleConfirmTxTotalChange(rawValue: string) {
    setConfirmTxForm((prev) => {
      const next = { ...prev, totalAmount: rawValue };
      if (confirmTx && (isFixedIncomeClass(confirmTx.asset.assetClass) || confirmTx.type === "BALANCE_ADJUSTMENT")) {
        next.quantity = rawValue;
        return next;
      }
      const quantity = parseLocaleNumber(prev.quantity);
      const unitPrice = parseLocaleNumber(prev.unitPrice);
      const totalAmount = parseLocaleNumber(rawValue);
      const computed = recomputeOnTotalChange({
        quantity,
        unitPrice,
        totalAmount,
      });
      if (Number.isFinite(computed.unitPrice) && Number.isFinite(quantity) && quantity !== 0 && totalAmount > 0) {
        next.unitPrice = formatInputDecimal(computed.unitPrice, 6);
      }
      return next;
    });
  }

  async function handleSubmitConfirmTx(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmTx) return;
    if (isOffline) {
      setConfirmError("Confirmar lançamentos pendentes requer conexão com a internet.");
      return;
    }

    const isFixedOrAdj =
      isFixedIncomeClass(confirmTx.asset.assetClass) ||
      confirmTx.type === "BALANCE_ADJUSTMENT";
    const quantity = parseLocaleNumber(confirmTxForm.quantity);
    const unitPrice = isFixedOrAdj
      ? 1
      : parseLocaleNumber(confirmTxForm.unitPrice);
    const totalAmount = isFixedOrAdj
      ? quantity
      : parseLocaleNumber(confirmTxForm.totalAmount);

    if (!Number.isFinite(quantity) || quantity === 0) {
      setConfirmError("Informe uma quantidade válida.");
      return;
    }
    if (!isFixedOrAdj && (!Number.isFinite(unitPrice) || unitPrice < 0)) {
      setConfirmError("Informe um preço unitário válido.");
      return;
    }

    const parsedRate = confirmTxForm.fixedIncomeRate.trim()
      ? parseLocaleNumber(confirmTxForm.fixedIncomeRate)
      : null;

    setConfirming(true);
    setConfirmError(null);
    try {
      const res = await resilientFetch(
        `/api/pending-launches/${confirmTx.id}/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pillar: "LONG_TERM",
            date: confirmTxForm.date,
            quantity,
            unitPrice,
            totalAmount: Number.isFinite(totalAmount) ? totalAmount : undefined,
            fixedIncomeRate:
              confirmTx.type === "BUY" &&
              isFixedIncomeClass(confirmTx.asset.assetClass) &&
              parsedRate !== null &&
              Number.isFinite(parsedRate)
                ? parsedRate
                : null,
            notes: confirmTxForm.notes.trim() || null,
          }),
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setConfirmError(data.error ?? "Erro ao confirmar lançamento.");
        return;
      }

      const ticker = confirmTx.asset.ticker;
      setConfirmTx(null);
      showToast({
        channel: "mutation",
        kind: "success",
        title: `Lançamento confirmado · ${ticker}`,
        detail: "Registrado na carteira e no histórico de eventos.",
      });
      triggerRefresh(true);
    } catch (err) {
      setConfirmError(getFriendlyNetworkErrorMessage(err));
    } finally {
      setConfirming(false);
    }
  }

  // ---- Confirm Savings modal handlers ----

  function openConfirmSavingsModal(item: PendingSavingsMovementDTO) {
    setConfirmError(null);
    setConfirmSavings(item);
    setConfirmSavingsForm({
      date: item.scheduledDate ?? getTodayLocalDateISO(),
      goalId: item.goalId,
      vehicleId: item.vehicleId,
      destGoalId: item.destGoalId ?? "",
      destVehicleId: item.destVehicleId ?? "",
      amount: formatInputDecimal(item.amount, 2),
      notes: item.notes ?? "",
    });
  }

  async function handleSubmitConfirmSavings(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmSavings) return;
    if (isOffline) {
      setConfirmError("Confirmar movimentações pendentes requer conexão com a internet.");
      return;
    }

    const numericAmount = parseLocaleNumber(confirmSavingsForm.amount);
    if (!Number.isFinite(numericAmount) || Math.abs(numericAmount) < 0.01) {
      setConfirmError("Informe um valor válido.");
      return;
    }

    setConfirming(true);
    setConfirmError(null);
    try {
      const payload =
        confirmSavings.mode === "YIELD_ADJUSTMENT"
          ? {
              pillar: "SAVINGS" as const,
              date: confirmSavingsForm.date,
              goalId: confirmSavingsForm.goalId,
              vehicleId: confirmSavingsForm.vehicleId,
              signedAmount: numericAmount,
              notes: confirmSavingsForm.notes.trim() || null,
            }
          : confirmSavings.mode === "TRANSFER"
            ? {
                pillar: "SAVINGS" as const,
                date: confirmSavingsForm.date,
                goalId: confirmSavingsForm.goalId,
                vehicleId: confirmSavingsForm.vehicleId,
                destGoalId: confirmSavingsForm.destGoalId,
                destVehicleId: confirmSavingsForm.destVehicleId,
                amount: Math.abs(numericAmount),
                notes: confirmSavingsForm.notes.trim() || null,
              }
            : {
                pillar: "SAVINGS" as const,
                date: confirmSavingsForm.date,
                goalId: confirmSavingsForm.goalId,
                vehicleId: confirmSavingsForm.vehicleId,
                amount: Math.abs(numericAmount),
                notes: confirmSavingsForm.notes.trim() || null,
              };

      const res = await resilientFetch(
        `/api/pending-launches/${confirmSavings.id}/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setConfirmError(data.error ?? "Erro ao confirmar movimentação.");
        return;
      }

      const goalLabel = confirmSavings.goalName;
      setConfirmSavings(null);
      showToast({
        channel: "mutation",
        kind: "success",
        title: `Movimentação confirmada · ${goalLabel}`,
        detail: "Saldo da caixinha atualizado.",
      });
      triggerRefresh(true);
    } catch (err) {
      setConfirmError(getFriendlyNetworkErrorMessage(err));
    } finally {
      setConfirming(false);
    }
  }

  // ---- Create / Edit Pending modal handlers ----

  function openCreateScheduleModal(defaultPillar?: PendingLaunchPillar) {
    setScheduleError(null);
    const chosenPillar: PendingLaunchPillar =
      defaultPillar ??
      (pillarFilter === "SAVINGS"
        ? "SAVINGS"
        : assets.length > 0
          ? "LONG_TERM"
          : "SAVINGS");
    const defaultGoal = activeGoals[0] ?? savingsGoals[0];
    const secondGoal =
      activeGoals.find((g) => g.id !== defaultGoal?.id) ?? defaultGoal;
    const defaultVehicleId =
      defaultGoal?.lastVehicleId ??
      activeVehicles[0]?.id ??
      savingsVehicles[0]?.id ??
      "";

    setScheduleForm({
      pillar: chosenPillar,
      assetClassFilter: "ALL",
      assetId: "",
      txType: "BUY",
      quantity: "",
      unitPrice: "",
      totalAmount: "",
      fixedIncomeRate: "",
      savingsMode: "DEPOSIT",
      goalId: defaultGoal?.id ?? "",
      vehicleId: defaultVehicleId,
      destGoalId: secondGoal?.id ?? "",
      destVehicleId: defaultVehicleId,
      savingsAmount: "",
      scheduledDate: "",
      notes: "",
    });
    setScheduleModalOpen(true);
  }

  function openEditLongTermModal(item: PendingTransactionDTO) {
    setScheduleError(null);
    setScheduleForm({
      editingId: item.id,
      pillar: "LONG_TERM",
      assetClassFilter: item.asset.assetClass,
      assetId: item.assetId,
      txType: item.type,
      quantity: formatInputDecimal(item.quantity, 8),
      unitPrice: formatInputDecimal(item.unitPrice, 6),
      totalAmount: formatInputDecimal(item.totalAmount, 2),
      fixedIncomeRate:
        item.fixedIncomeRate !== null ? String(item.fixedIncomeRate) : "",
      savingsMode: "DEPOSIT",
      goalId: "",
      vehicleId: "",
      destGoalId: "",
      destVehicleId: "",
      savingsAmount: "",
      scheduledDate: item.scheduledDate ?? "",
      notes: item.notes ?? "",
    });
    setScheduleModalOpen(true);
  }

  function openEditSavingsModal(item: PendingSavingsMovementDTO) {
    setScheduleError(null);
    setScheduleForm({
      editingId: item.id,
      pillar: "SAVINGS",
      assetClassFilter: "ALL",
      assetId: "",
      txType: "BUY",
      quantity: "",
      unitPrice: "",
      totalAmount: "",
      fixedIncomeRate: "",
      savingsMode: item.mode,
      goalId: item.goalId,
      vehicleId: item.vehicleId,
      destGoalId: item.destGoalId ?? "",
      destVehicleId: item.destVehicleId ?? "",
      savingsAmount: formatInputDecimal(item.amount, 2),
      scheduledDate: item.scheduledDate ?? "",
      notes: item.notes ?? "",
    });
    setScheduleModalOpen(true);
  }

  function handleScheduleQtyOrPriceChange(
    field: "quantity" | "unitPrice",
    value: string
  ) {
    setScheduleForm((prev) => {
      const next = { ...prev, [field]: value };
      const q = parseLocaleNumber(next.quantity);
      const p = parseLocaleNumber(next.unitPrice);
      if (Number.isFinite(q) && Number.isFinite(p) && q !== 0 && p > 0) {
        next.totalAmount = formatInputDecimal(q * p, 2);
      }
      return next;
    });
  }

  function handleScheduleTotalChange(value: string) {
    setScheduleForm((prev) => {
      const next = { ...prev, totalAmount: value };
      const q = parseLocaleNumber(prev.quantity);
      const t = parseLocaleNumber(value);
      if (Number.isFinite(q) && Number.isFinite(t) && q !== 0 && t > 0) {
        next.unitPrice = formatInputDecimal(Math.abs(t / q), 6);
      }
      return next;
    });
  }

  async function handleSubmitSchedule(e: React.FormEvent) {
    e.preventDefault();
    setScheduleError(null);

    const isEditing = Boolean(scheduleForm.editingId);
    if (isOffline && isEditing) {
      setScheduleError("Editar pendências existentes requer conexão com a internet.");
      return;
    }

    if (scheduleForm.pillar === "LONG_TERM") {
      const qty = parseLocaleNumber(scheduleForm.quantity);
      const unit = parseLocaleNumber(scheduleForm.unitPrice) || 0;
      const total = parseLocaleNumber(scheduleForm.totalAmount) || 0;
      const parsedRate = scheduleForm.fixedIncomeRate.trim()
        ? parseLocaleNumber(scheduleForm.fixedIncomeRate)
        : null;
      const showFiRate =
        scheduleForm.txType === "BUY" &&
        selectedScheduleAsset !== null &&
        isFixedIncomeClass(selectedScheduleAsset.assetClass);

      if (!scheduleForm.assetId || !Number.isFinite(qty) || qty === 0) {
        setScheduleError("Selecione o ativo e informe uma quantidade válida.");
        return;
      }

      const payload = {
        pillar: "LONG_TERM" as const,
        assetId: scheduleForm.assetId,
        type: scheduleForm.txType,
        quantity: qty,
        unitPrice: unit,
        totalAmount: total,
        fixedIncomeRate:
          showFiRate && parsedRate !== null && Number.isFinite(parsedRate)
            ? parsedRate
            : null,
        scheduledDate: scheduleForm.scheduledDate || null,
        source: "MANUAL" as const,
        notes: scheduleForm.notes.trim() || null,
      };

      const queueOffline = async () => {
        const targetAsset = assets.find((a) => a.id === scheduleForm.assetId);
        const totalAmt = total || qty * unit;
        await enqueueOfflineMutation({
          pillar: "LONG_TERM",
          kind: "PENDING_LAUNCH_CREATE",
          endpoint: "/api/pending-launches",
          method: "POST",
          payload,
          displayMeta: {
            actionLabel: "Agendar lançamento",
            entityLabel: targetAsset?.ticker ?? "Ativo",
            ...(targetAsset?.currency === "USD"
              ? { amountUSD: Math.abs(totalAmt) }
              : { amountBRL: Math.abs(totalAmt) }),
          },
        });
        setScheduleModalOpen(false);
        showToast({
          channel: "mutation",
          kind: "info",
          title: "Pendência salva na fila offline",
          detail: "Será sincronizada automaticamente ao reconectar.",
        });
      };

      if (isOffline) {
        await queueOffline();
        return;
      }

      setSavingSchedule(true);
      try {
        const url = isEditing
          ? `/api/pending-launches/${scheduleForm.editingId}`
          : "/api/pending-launches";
        const res = await resilientFetch(url, {
          method: isEditing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setScheduleError(data.error ?? "Erro ao salvar pendência.");
          return;
        }
        setScheduleModalOpen(false);
        showToast({
          channel: "mutation",
          kind: "success",
          title: isEditing ? "Pendência atualizada" : "Lançamento agendado",
        });
        triggerRefresh(false);
      } catch (err) {
        if (!isEditing && isNetworkUnavailableError(err)) {
          await queueOffline();
        } else {
          setScheduleError(getFriendlyNetworkErrorMessage(err));
        }
      } finally {
        setSavingSchedule(false);
      }
      return;
    }

    // Savings pillar create/edit
    const amt = parseLocaleNumber(scheduleForm.savingsAmount);
    if (!Number.isFinite(amt) || Math.abs(amt) < 0.01) {
      setScheduleError("Informe um valor válido.");
      return;
    }

    const createPayload =
      scheduleForm.savingsMode === "TRANSFER"
        ? {
            pillar: "SAVINGS" as const,
            mode: "TRANSFER" as const,
            sourceGoalId: scheduleForm.goalId,
            sourceVehicleId: scheduleForm.vehicleId,
            destGoalId: scheduleForm.destGoalId,
            destVehicleId: scheduleForm.destVehicleId,
            amount: Math.abs(amt),
            scheduledDate: scheduleForm.scheduledDate || null,
            notes: scheduleForm.notes.trim() || null,
          }
        : scheduleForm.savingsMode === "YIELD_ADJUSTMENT"
          ? {
              pillar: "SAVINGS" as const,
              mode: "YIELD_ADJUSTMENT" as const,
              goalId: scheduleForm.goalId,
              vehicleId: scheduleForm.vehicleId,
              signedAmount: amt,
              scheduledDate: scheduleForm.scheduledDate || null,
              notes: scheduleForm.notes.trim() || null,
            }
          : {
              pillar: "SAVINGS" as const,
              mode: scheduleForm.savingsMode,
              goalId: scheduleForm.goalId,
              vehicleId: scheduleForm.vehicleId,
              amount: Math.abs(amt),
              scheduledDate: scheduleForm.scheduledDate || null,
              notes: scheduleForm.notes.trim() || null,
            };

    const editPayload = {
      pillar: "SAVINGS" as const,
      mode: scheduleForm.savingsMode,
      goalId: scheduleForm.goalId,
      vehicleId: scheduleForm.vehicleId,
      destGoalId:
        scheduleForm.savingsMode === "TRANSFER"
          ? scheduleForm.destGoalId
          : null,
      destVehicleId:
        scheduleForm.savingsMode === "TRANSFER"
          ? scheduleForm.destVehicleId
          : null,
      amount:
        scheduleForm.savingsMode === "YIELD_ADJUSTMENT" ? amt : Math.abs(amt),
      scheduledDate: scheduleForm.scheduledDate || null,
      notes: scheduleForm.notes.trim() || null,
    };

    const queueSavingsOffline = async () => {
      const goal = savingsGoals.find((g) => g.id === scheduleForm.goalId);
      await enqueueOfflineMutation({
        pillar: "TOMORROW",
        kind: "PENDING_LAUNCH_CREATE",
        endpoint: "/api/pending-launches",
        method: "POST",
        payload: createPayload,
        displayMeta: {
          actionLabel: `Agendar ${PENDING_SAVINGS_MODE_LABELS[scheduleForm.savingsMode].toLowerCase()}`,
          entityLabel: goal?.name ?? "Caixinha",
          amountBRL: Math.abs(amt),
        },
      });
      setScheduleModalOpen(false);
      showToast({
        channel: "mutation",
        kind: "info",
        title: "Pendência salva na fila offline",
        detail: "Será sincronizada automaticamente ao reconectar.",
      });
    };

    if (isOffline) {
      await queueSavingsOffline();
      return;
    }

    setSavingSchedule(true);
    try {
      const url = isEditing
        ? `/api/pending-launches/${scheduleForm.editingId}`
        : "/api/pending-launches";
      const res = await resilientFetch(url, {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isEditing ? editPayload : createPayload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setScheduleError(data.error ?? "Erro ao salvar pendência.");
        return;
      }
      setScheduleModalOpen(false);
      showToast({
        channel: "mutation",
        kind: "success",
        title: isEditing ? "Pendência atualizada" : "Movimentação agendada",
      });
      triggerRefresh(false);
    } catch (err) {
      if (!isEditing && isNetworkUnavailableError(err)) {
        await queueSavingsOffline();
      } else {
        setScheduleError(getFriendlyNetworkErrorMessage(err));
      }
    } finally {
      setSavingSchedule(false);
    }
  }

  // ---- Delete pending handler ----

  async function executeDeletePending() {
    if (!deleteTarget) return;
    if (isOffline) {
      showToast({
        channel: "mutation",
        kind: "info",
        title: "Remover pendências requer conexão com a internet.",
      });
      setDeleteTarget(null);
      return;
    }

    setDeleting(true);
    try {
      const res = await resilientFetch(
        `/api/pending-launches/${deleteTarget.id}?pillar=${deleteTarget.pillar}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast({
          channel: "mutation",
          kind: "error",
          title: data.error ?? "Erro ao cancelar pendência.",
        });
        return;
      }
      setDeleteTarget(null);
      showToast({
        channel: "mutation",
        kind: "success",
        title: "Pendência removida",
      });
      triggerRefresh(false);
    } catch (err) {
      showToast({
        channel: "mutation",
        kind: "error",
        title: getFriendlyNetworkErrorMessage(err),
      });
    } finally {
      setDeleting(false);
    }
  }

  // Derived confirm modal helpers
  const confirmTxIsFixedOrAdj = confirmTx
    ? isFixedIncomeClass(confirmTx.asset.assetClass) ||
      confirmTx.type === "BALANCE_ADJUSTMENT"
    : false;
  const confirmTxSupportsFractional = confirmTx
    ? supportsFractionalShareRecalc(confirmTx.asset.assetClass)
    : false;
  const confirmTxParsedUnitPrice = parseLocaleNumber(confirmTxForm.unitPrice);
  const confirmTxPriceDelta = confirmTx
    ? computeUnitPriceDelta(confirmTx.unitPrice, confirmTxParsedUnitPrice)
    : null;
  const confirmTxTodayISO = getTodayLocalDateISO();

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
            Pendentes
          </h1>
          <span className="font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-slate-500">
            {counts.total}
          </span>
        </div>

        <button
          type="button"
          onClick={() => openCreateScheduleModal()}
          disabled={assets.length === 0 && savingsGoals.length === 0}
          className="inline-flex h-8 items-center gap-1 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Agendar</span>
        </button>
      </div>

      {/* Single-Row Mobile-Friendly Pillar Filter */}
      <div className="grid w-full grid-cols-3 rounded-xl bg-slate-100 p-0.5 sm:inline-flex sm:w-auto dark:bg-slate-800">
        {(
          [
            { key: "ALL", label: `Todos (${counts.total})` },
            { key: "LONG_TERM", label: `Longo Prazo (${counts.longTerm})` },
            { key: "SAVINGS", label: `Caixinhas (${counts.savings})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setPillarFilter(tab.key)}
            className={cn(
              "whitespace-nowrap rounded-lg px-2 py-1.5 text-center text-xs font-semibold transition-colors sm:px-3.5",
              pillarFilter === tab.key
                ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {visibleCount === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-6 w-6" />}
          title={
            counts.total === 0
              ? "Nenhum lançamento pendente de confirmação"
              : pillarFilter === "LONG_TERM"
                ? "Nenhuma pendência de Longo Prazo"
                : "Nenhuma pendência nas Caixinhas"
          }
          description="Agende compras/vendas no Plano de Aporte, em Lançamentos ou nas Caixinhas. Eles ficam guardados aqui sem alterar seu saldo até você confirmar com o preço real executado."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => openCreateScheduleModal()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-xs font-semibold text-white hover:bg-brand-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Agendar pendência
              </button>
              <Link
                href="/aporte"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Compass className="h-3.5 w-3.5" />
                Plano de Aporte
              </Link>
              <Link
                href="/caixinhas"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <PiggyBank className="h-3.5 w-3.5" />
                Caixinhas
              </Link>
            </div>
          }
        />
      ) : (
        <div className="space-y-4">
          {/* LONG-TERM SECTION */}
          {showLongTermSection && longTermItems.length > 0 && (
            <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                    <Compass className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Longo Prazo
                  </h2>
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
                    {longTermItems.length}
                  </span>
                </div>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Não somam na carteira até confirmar
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {longTermItems.map((item) => {
                  const isFixedOrAdj =
                    isFixedIncomeClass(item.asset.assetClass) ||
                    item.type === "BALANCE_ADJUSTMENT";

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                            {item.asset.ticker}
                          </span>
                          {item.type === "BUY" && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                              <ArrowDownLeft className="h-3 w-3" />
                              Compra
                            </span>
                          )}
                          {item.type === "SELL" && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                              <ArrowUpRight className="h-3 w-3" />
                              Venda
                            </span>
                          )}
                          {item.type === "BALANCE_ADJUSTMENT" && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                              <SlidersHorizontal className="h-3 w-3" />
                              Ajuste
                            </span>
                          )}
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {ASSET_CLASS_LABELS[item.asset.assetClass]}
                          </span>
                          {item.source !== "MANUAL" && (
                            <span className="rounded-md bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
                              {PENDING_LAUNCH_SOURCE_LABELS[item.source]}
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                          {!isFixedOrAdj ? (
                            <>
                              <span>
                                {maskQty(
                                  item.quantity,
                                  isPrivate,
                                  item.asset.assetClass
                                )}{" "}
                                unid. ×{" "}
                                {maskCurrency(
                                  item.unitPrice,
                                  item.asset.currency,
                                  isPrivate
                                )}
                              </span>
                              {item.liveQuotePrice !== null &&
                                Math.abs(item.liveQuotePrice - item.unitPrice) >=
                                  0.005 && (
                                  <span className="text-[11px] text-amber-700 dark:text-amber-400">
                                    (cotação:{" "}
                                    {maskCurrency(
                                      item.liveQuotePrice,
                                      item.asset.currency,
                                      isPrivate
                                    )}
                                    )
                                  </span>
                                )}
                            </>
                          ) : (
                            <span>
                              {item.fixedIncomeRate !== null
                                ? `Taxa: ${item.fixedIncomeRate}%`
                                : "Renda Fixa"}
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                          <span>
                            {item.scheduledDate
                              ? `Previsto: ${formatDateBr(item.scheduledDate)}`
                              : `Agendado em ${formatDateBr(item.createdAt)}`}
                          </span>
                          {item.notes && (
                            <span className="truncate max-w-[260px]" title={item.notes}>
                              · {item.notes}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2.5 sm:justify-end">
                        <CopyableValue
                          value={item.totalAmount}
                          currency={item.asset.currency}
                          isPrivate={isPrivate}
                          label={`Total agendado ${item.asset.ticker}`}
                          className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100"
                        />

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openConfirmTxModal(item)}
                            className="inline-flex h-8 items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditLongTermModal(item)}
                            aria-label={`Editar pendência de ${item.asset.ticker}`}
                            title="Editar pendência"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                id: item.id,
                                pillar: "LONG_TERM",
                                label: `${item.asset.ticker} (${maskCurrency(item.totalAmount, item.asset.currency, isPrivate)})`,
                              })
                            }
                            aria-label={`Cancelar pendência de ${item.asset.ticker}`}
                            title="Remover pendência"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500 dark:hover:border-rose-900/60 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* SAVINGS (CAIXINHAS) SECTION */}
          {showSavingsSection && savingsItems.length > 0 && (
            <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
                    <PiggyBank className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Caixinhas
                  </h2>
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
                    {savingsItems.length}
                  </span>
                </div>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Não alteram o saldo até confirmar
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {savingsItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {item.mode === "TRANSFER" && item.destGoalName ? (
                            <span className="inline-flex items-center gap-1">
                              <span>{item.goalName}</span>
                              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                              <span>{item.destGoalName}</span>
                            </span>
                          ) : (
                            item.goalName
                          )}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
                            item.mode === "DEPOSIT" &&
                              "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
                            item.mode === "WITHDRAWAL" &&
                              "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
                            item.mode === "TRANSFER" &&
                              "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
                            item.mode === "YIELD_ADJUSTMENT" &&
                              "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                          )}
                        >
                          {item.mode === "TRANSFER" && (
                            <ArrowLeftRight className="h-3 w-3" />
                          )}
                          {PENDING_SAVINGS_MODE_LABELS[item.mode]}
                        </span>
                      </div>

                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {item.mode === "TRANSFER" && item.destVehicleName
                          ? item.vehicleId === item.destVehicleId
                            ? item.vehicleName
                            : `${item.vehicleName} → ${item.destVehicleName}`
                          : item.vehicleName}
                      </p>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                        <span>
                          {item.scheduledDate
                            ? `Previsto: ${formatDateBr(item.scheduledDate)}`
                            : `Agendado em ${formatDateBr(item.createdAt)}`}
                        </span>
                        {item.notes && (
                          <span className="truncate max-w-[260px]" title={item.notes}>
                            · {item.notes}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2.5 sm:justify-end">
                      <CopyableValue
                        value={item.amount}
                        display={maskBRL(item.amount, isPrivate)}
                        isPrivate={isPrivate}
                        label={`Valor agendado ${item.goalName}`}
                        className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100"
                      />

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openConfirmSavingsModal(item)}
                          className="inline-flex h-8 items-center gap-1 rounded-xl bg-teal-600 px-3 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-teal-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditSavingsModal(item)}
                          aria-label={`Editar pendência de ${item.goalName}`}
                          title="Editar pendência"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              id: item.id,
                              pillar: "SAVINGS",
                              label: `${item.goalName} (${maskBRL(item.amount, isPrivate)})`,
                            })
                          }
                          aria-label={`Cancelar pendência de ${item.goalName}`}
                          title="Remover pendência"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500 dark:hover:border-rose-900/60 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* MODAL: CONFIRM LONG-TERM TRANSACTION (UNIT PRICE EDITABLE) */}
      <Modal
        open={Boolean(confirmTx)}
        onClose={() => setConfirmTx(null)}
        title={
          confirmTx
            ? `Confirmar ${
                confirmTx.type === "BUY"
                  ? "compra"
                  : confirmTx.type === "SELL"
                    ? "venda"
                    : "ajuste"
              } · ${confirmTx.asset.ticker}`
            : "Confirmar lançamento"
        }
        size="md"
        mobileVariant="sheet"
        preventClose={confirming}
      >
        {confirmTx && (
          <form onSubmit={handleSubmitConfirmTx} className="space-y-4">
            {confirmError && (
              <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                {confirmError}
              </div>
            )}

            {/* Reference strip with original scheduled values */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Valores agendados originalmente
              </p>
              <p className="mt-0.5 font-mono text-xs font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                {confirmTxIsFixedOrAdj ? (
                  maskCurrency(
                    confirmTx.totalAmount,
                    confirmTx.asset.currency,
                    isPrivate
                  )
                ) : (
                  <>
                    {maskQty(
                      confirmTx.quantity,
                      isPrivate,
                      confirmTx.asset.assetClass
                    )}{" "}
                    unid. ×{" "}
                    {maskCurrency(
                      confirmTx.unitPrice,
                      confirmTx.asset.currency,
                      isPrivate
                    )}{" "}
                    ={" "}
                    {maskCurrency(
                      confirmTx.totalAmount,
                      confirmTx.asset.currency,
                      isPrivate
                    )}
                  </>
                )}
              </p>
            </div>

            {confirmTxIsFixedOrAdj ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Valor executado ({confirmTx.asset.currency})
                  </label>
                  <input
                    required
                    type="number"
                    step="any"
                    value={confirmTxForm.quantity}
                    onChange={(e) => handleConfirmTxQtyChange(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="min-w-0">
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Data de execução
                    </label>
                    {confirmTxForm.date !== confirmTxTodayISO && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmTxForm((prev) => ({
                            ...prev,
                            date: confirmTxTodayISO,
                          }))
                        }
                        className="text-[11px] font-semibold text-brand-600 hover:underline dark:text-brand-400"
                      >
                        Usar hoje
                      </button>
                    )}
                  </div>
                  <input
                    required
                    type="date"
                    value={confirmTxForm.date}
                    onChange={(e) =>
                      setConfirmTxForm((prev) => ({
                        ...prev,
                        date: e.target.value,
                      }))
                    }
                    className="w-full min-w-0 max-w-full appearance-none rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>
            ) : (
              <>
                {/* Highlighted Unit Price Field */}
                <div className="rounded-xl border border-brand-200/80 bg-brand-50/40 p-3 dark:border-brand-900/50 dark:bg-brand-950/25">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Preço unitário executado ({confirmTx.asset.currency})
                    </label>
                    {confirmTxPriceDelta?.changed && (
                      <span
                        className={cn(
                          "rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums",
                          confirmTxPriceDelta.diffAbs > 0
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300"
                            : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                        )}
                      >
                        {confirmTxPriceDelta.diffAbs > 0 ? "+" : ""}
                        {formatCurrency(
                          confirmTxPriceDelta.diffAbs,
                          confirmTx.asset.currency
                        )}
                        {confirmTxPriceDelta.diffPct !== null &&
                          ` (${confirmTxPriceDelta.diffPct > 0 ? "+" : ""}${confirmTxPriceDelta.diffPct.toFixed(1)}%)`}
                      </span>
                    )}
                  </div>

                  <input
                    required
                    type="number"
                    step="any"
                    min="0"
                    value={confirmTxForm.unitPrice}
                    onChange={(e) =>
                      handleConfirmTxUnitPriceChange(e.target.value)
                    }
                    className="w-full rounded-xl border border-brand-300 bg-white px-3 py-2 font-mono text-base font-semibold sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-brand-800 dark:bg-slate-900 dark:text-slate-100"
                  />

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    {confirmTx.liveQuotePrice !== null &&
                      Math.abs(
                        confirmTx.liveQuotePrice - confirmTxParsedUnitPrice
                      ) >= 0.005 && (
                        <button
                          type="button"
                          onClick={() =>
                            handleConfirmTxUnitPriceChange(
                              formatInputDecimal(confirmTx.liveQuotePrice!, 6)
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-brand-700 shadow-2xs ring-1 ring-brand-200 hover:bg-brand-50 dark:bg-slate-900 dark:text-brand-300 dark:ring-brand-800"
                        >
                          <Sparkles className="h-3 w-3" />
                          Usar cotação atual (
                          {maskCurrency(
                            confirmTx.liveQuotePrice,
                            confirmTx.asset.currency,
                            isPrivate
                          )}
                          )
                        </button>
                      )}

                    {confirmTxSupportsFractional && (
                      <div className="ml-auto inline-flex items-center gap-1 rounded-lg bg-white/80 p-0.5 text-[10px] ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmTxForm((prev) => ({
                              ...prev,
                              lockMode: "KEEP_QUANTITY",
                            }))
                          }
                          className={cn(
                            "rounded-md px-2 py-0.5 font-semibold transition",
                            confirmTxForm.lockMode === "KEEP_QUANTITY"
                              ? "bg-brand-600 text-white"
                              : "text-slate-600 dark:text-slate-400"
                          )}
                        >
                          Atualizar total
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmTxForm((prev) => ({
                              ...prev,
                              lockMode: "KEEP_TOTAL",
                            }))
                          }
                          className={cn(
                            "rounded-md px-2 py-0.5 font-semibold transition",
                            confirmTxForm.lockMode === "KEEP_TOTAL"
                              ? "bg-brand-600 text-white"
                              : "text-slate-600 dark:text-slate-400"
                          )}
                        >
                          Ajustar qtd.
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Quantidade
                    </label>
                    <input
                      required
                      type="number"
                      step="any"
                      value={confirmTxForm.quantity}
                      onChange={(e) => handleConfirmTxQtyChange(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Total ({confirmTx.asset.currency})
                    </label>
                    <input
                      required
                      type="number"
                      step="any"
                      value={confirmTxForm.totalAmount}
                      onChange={(e) =>
                        handleConfirmTxTotalChange(e.target.value)
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Data de execução
                    </label>
                    {confirmTxForm.date !== confirmTxTodayISO && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmTxForm((prev) => ({
                            ...prev,
                            date: confirmTxTodayISO,
                          }))
                        }
                        className="text-[11px] font-semibold text-brand-600 hover:underline dark:text-brand-400"
                      >
                        Usar hoje
                      </button>
                    )}
                  </div>
                  <input
                    required
                    type="date"
                    value={confirmTxForm.date}
                    onChange={(e) =>
                      setConfirmTxForm((prev) => ({
                        ...prev,
                        date: e.target.value,
                      }))
                    }
                    className="w-full min-w-0 max-w-full appearance-none rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </>
            )}

            {confirmTx.type === "BUY" &&
              isFixedIncomeClass(confirmTx.asset.assetClass) && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Taxa do lote (%)
                    {confirmTx.asset.fixedIncomeIndex
                      ? ` · ${FIXED_INCOME_INDEX_LABELS[confirmTx.asset.fixedIncomeIndex]}`
                      : ""}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={confirmTxForm.fixedIncomeRate}
                    onChange={(e) =>
                      setConfirmTxForm((prev) => ({
                        ...prev,
                        fixedIncomeRate: e.target.value,
                      }))
                    }
                    placeholder={
                      confirmTx.asset.fixedIncomeRate != null
                        ? `Padrão: ${confirmTx.asset.fixedIncomeRate}%`
                        : "Opcional"
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Observação
              </label>
              <input
                type="text"
                value={confirmTxForm.notes}
                onChange={(e) =>
                  setConfirmTxForm((prev) => ({
                    ...prev,
                    notes: e.target.value,
                  }))
                }
                placeholder="Opcional"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmTx(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={confirming}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {confirming ? "Confirmando..." : "Confirmar execução"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: CONFIRM SAVINGS MOVEMENT */}
      <Modal
        open={Boolean(confirmSavings)}
        onClose={() => setConfirmSavings(null)}
        title={
          confirmSavings
            ? `Confirmar ${PENDING_SAVINGS_MODE_LABELS[confirmSavings.mode].toLowerCase()}`
            : "Confirmar movimentação"
        }
        size="md"
        mobileVariant="sheet"
        preventClose={confirming}
      >
        {confirmSavings && (
          <form onSubmit={handleSubmitConfirmSavings} className="space-y-3.5">
            {confirmError && (
              <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                {confirmError}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {confirmSavings.mode === "TRANSFER"
                  ? "Caixinha de origem"
                  : "Caixinha"}
              </label>
              <select
                required
                value={confirmSavingsForm.goalId}
                onChange={(e) =>
                  setConfirmSavingsForm((prev) => ({
                    ...prev,
                    goalId: e.target.value,
                  }))
                }
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {savingsGoals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                    {g.isClosed ? " (encerrada)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {confirmSavings.mode === "TRANSFER"
                  ? "Produto de origem"
                  : "Onde está investido"}
              </label>
              <select
                required
                value={confirmSavingsForm.vehicleId}
                onChange={(e) =>
                  setConfirmSavingsForm((prev) => ({
                    ...prev,
                    vehicleId: e.target.value,
                  }))
                }
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {savingsVehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.isArchived ? " (arquivado)" : ""}
                  </option>
                ))}
              </select>
            </div>

            {confirmSavings.mode === "TRANSFER" && (
              <div className="space-y-3 rounded-xl border border-sky-200/70 bg-sky-50/40 p-3 dark:border-sky-900/50 dark:bg-sky-950/20">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Caixinha de destino
                  </label>
                  <select
                    required
                    value={confirmSavingsForm.destGoalId}
                    onChange={(e) =>
                      setConfirmSavingsForm((prev) => ({
                        ...prev,
                        destGoalId: e.target.value,
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {savingsGoals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                        {g.isClosed ? " (encerrada)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Produto de destino
                  </label>
                  <select
                    required
                    value={confirmSavingsForm.destVehicleId}
                    onChange={(e) =>
                      setConfirmSavingsForm((prev) => ({
                        ...prev,
                        destVehicleId: e.target.value,
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {savingsVehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                        {v.isArchived ? " (arquivado)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {confirmSavings.mode === "YIELD_ADJUSTMENT"
                    ? "Ajuste executado (+/- R$)"
                    : "Valor executado (R$)"}
                </label>
                <input
                  required
                  type="text"
                  inputMode="decimal"
                  value={confirmSavingsForm.amount}
                  onChange={(e) =>
                    setConfirmSavingsForm((prev) => ({
                      ...prev,
                      amount: e.target.value,
                    }))
                  }
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="min-w-0">
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Data de execução
                  </label>
                  {confirmSavingsForm.date !== confirmTxTodayISO && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmSavingsForm((prev) => ({
                          ...prev,
                          date: confirmTxTodayISO,
                        }))
                      }
                      className="text-[11px] font-semibold text-brand-600 hover:underline dark:text-brand-400"
                    >
                      Usar hoje
                    </button>
                  )}
                </div>
                <input
                  required
                  type="date"
                  value={confirmSavingsForm.date}
                  onChange={(e) =>
                    setConfirmSavingsForm((prev) => ({
                      ...prev,
                      date: e.target.value,
                    }))
                  }
                  className="h-10 w-full min-w-0 max-w-full appearance-none rounded-xl border border-slate-200 bg-white px-3 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Observações (opcional)
              </label>
              <input
                type="text"
                value={confirmSavingsForm.notes}
                onChange={(e) =>
                  setConfirmSavingsForm((prev) => ({
                    ...prev,
                    notes: e.target.value,
                  }))
                }
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSavings(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={confirming}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {confirming ? "Confirmando..." : "Confirmar movimentação"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: SCHEDULE NEW / EDIT PENDING LAUNCH */}
      <Modal
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        title={
          scheduleForm.editingId ? "Editar pendência" : "Agendar lançamento"
        }
        size="md"
        mobileVariant="sheet"
        preventClose={savingSchedule}
      >
        {scheduleError && (
          <div className="mb-3 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {scheduleError}
          </div>
        )}

        {!scheduleForm.editingId && (
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
            <button
              type="button"
              disabled={assets.length === 0}
              onClick={() =>
                setScheduleForm((prev) => ({ ...prev, pillar: "LONG_TERM" }))
              }
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-40",
                scheduleForm.pillar === "LONG_TERM"
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                  : "text-slate-600 dark:text-slate-400"
              )}
            >
              <Compass className="h-3.5 w-3.5" />
              Longo Prazo
            </button>
            <button
              type="button"
              disabled={savingsGoals.length === 0 || savingsVehicles.length === 0}
              onClick={() =>
                setScheduleForm((prev) => ({ ...prev, pillar: "SAVINGS" }))
              }
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-40",
                scheduleForm.pillar === "SAVINGS"
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                  : "text-slate-600 dark:text-slate-400"
              )}
            >
              <PiggyBank className="h-3.5 w-3.5" />
              Caixinha
            </button>
          </div>
        )}

        <form onSubmit={handleSubmitSchedule} className="space-y-3.5">
          {scheduleForm.pillar === "LONG_TERM" ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Classe
                  </label>
                  <select
                    value={scheduleForm.assetClassFilter}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({
                        ...prev,
                        assetClassFilter: e.target.value as
                          | AssetClassKey
                          | "ALL",
                        assetId: "",
                      }))
                    }
                    className="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="ALL">Todas as classes</option>
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        {ASSET_CLASS_LABELS[cls]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Ativo
                  </label>
                  <select
                    required
                    value={scheduleForm.assetId}
                    onChange={(e) => {
                      const nextAsset = assets.find(
                        (a) => a.id === e.target.value
                      );
                      const isFixed = nextAsset
                        ? isFixedIncomeClass(nextAsset.assetClass)
                        : false;
                      setScheduleForm((prev) => ({
                        ...prev,
                        assetId: e.target.value,
                        unitPrice: isFixed ? "1" : prev.unitPrice,
                      }));
                    }}
                    className="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="" disabled>
                      Selecione um ativo...
                    </option>
                    {filteredScheduleAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {scheduleForm.assetClassFilter === "ALL"
                          ? `${a.ticker} (${ASSET_CLASS_LABELS[a.assetClass]})`
                          : a.ticker}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Tipo
                  </label>
                  <select
                    value={scheduleForm.txType}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({
                        ...prev,
                        txType: e.target.value as TransactionTypeKey,
                      }))
                    }
                    className="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="BUY">Compra / Aporte</option>
                    <option value="SELL">Venda / Resgate</option>
                    <option value="BALANCE_ADJUSTMENT">Ajuste de Saldo</option>
                  </select>
                </div>

                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Data prevista (opcional)
                  </label>
                  <input
                    type="date"
                    value={scheduleForm.scheduledDate}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({
                        ...prev,
                        scheduledDate: e.target.value,
                      }))
                    }
                    className="w-full min-w-0 max-w-full appearance-none rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Quantidade
                  </label>
                  <input
                    required
                    type="number"
                    step="any"
                    value={scheduleForm.quantity}
                    onChange={(e) =>
                      handleScheduleQtyOrPriceChange("quantity", e.target.value)
                    }
                    placeholder="10"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Preço ({selectedScheduleAsset?.currency ?? "BRL"})
                  </label>
                  <input
                    required
                    type="number"
                    step="any"
                    min="0"
                    value={scheduleForm.unitPrice}
                    onChange={(e) =>
                      handleScheduleQtyOrPriceChange(
                        "unitPrice",
                        e.target.value
                      )
                    }
                    placeholder="50.00"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Total ({selectedScheduleAsset?.currency ?? "BRL"})
                  </label>
                  <input
                    required
                    type="number"
                    step="any"
                    value={scheduleForm.totalAmount}
                    onChange={(e) => handleScheduleTotalChange(e.target.value)}
                    placeholder="500.00"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              {scheduleForm.txType === "BUY" &&
                selectedScheduleAsset &&
                isFixedIncomeClass(selectedScheduleAsset.assetClass) && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Taxa do lote (%)
                      {selectedScheduleAsset.fixedIncomeIndex
                        ? ` · ${FIXED_INCOME_INDEX_LABELS[selectedScheduleAsset.fixedIncomeIndex]}`
                        : ""}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={scheduleForm.fixedIncomeRate}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({
                          ...prev,
                          fixedIncomeRate: e.target.value,
                        }))
                      }
                      placeholder={
                        selectedScheduleAsset.fixedIncomeRate != null
                          ? `Padrão: ${selectedScheduleAsset.fixedIncomeRate}%`
                          : "Opcional"
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                )}
            </>
          ) : (
            <>
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
                {(
                  [
                    { id: "DEPOSIT", label: "Aporte" },
                    { id: "WITHDRAWAL", label: "Resgate" },
                    { id: "TRANSFER", label: "Transferir" },
                    { id: "YIELD_ADJUSTMENT", label: "Rendimento" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      setScheduleForm((prev) => ({
                        ...prev,
                        savingsMode: m.id,
                      }))
                    }
                    className={cn(
                      "whitespace-nowrap rounded-lg px-1.5 py-1.5 text-[11px] font-semibold transition",
                      scheduleForm.savingsMode === m.id
                        ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                        : "text-slate-600 dark:text-slate-400"
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {scheduleForm.savingsMode === "TRANSFER"
                    ? "Caixinha de origem"
                    : "Caixinha"}
                </label>
                <select
                  required
                  value={scheduleForm.goalId}
                  onChange={(e) => {
                    const goalId = e.target.value;
                    const chosen = savingsGoals.find((g) => g.id === goalId);
                    setScheduleForm((prev) => ({
                      ...prev,
                      goalId,
                      vehicleId: chosen?.lastVehicleId ?? prev.vehicleId,
                    }));
                  }}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="">Selecione...</option>
                  {activeGoals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {scheduleForm.savingsMode === "TRANSFER"
                    ? "Produto de origem"
                    : "Onde está investido"}
                </label>
                <select
                  required
                  value={scheduleForm.vehicleId}
                  onChange={(e) =>
                    setScheduleForm((prev) => ({
                      ...prev,
                      vehicleId: e.target.value,
                    }))
                  }
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="">Selecione...</option>
                  {activeVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>

              {scheduleForm.savingsMode === "TRANSFER" && (
                <div className="space-y-3 rounded-xl border border-sky-200/70 bg-sky-50/40 p-3 dark:border-sky-900/50 dark:bg-sky-950/20">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Caixinha de destino
                    </label>
                    <select
                      required
                      value={scheduleForm.destGoalId}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({
                          ...prev,
                          destGoalId: e.target.value,
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="">Selecione...</option>
                      {activeGoals.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Produto de destino
                    </label>
                    <select
                      required
                      value={scheduleForm.destVehicleId}
                      onChange={(e) =>
                        setScheduleForm((prev) => ({
                          ...prev,
                          destVehicleId: e.target.value,
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="">Selecione...</option>
                      {activeVehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {scheduleForm.savingsMode === "YIELD_ADJUSTMENT"
                      ? "Ajuste (+/- R$)"
                      : "Valor (R$)"}
                  </label>
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={scheduleForm.savingsAmount}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({
                        ...prev,
                        savingsAmount: e.target.value,
                      }))
                    }
                    placeholder="500,00"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Data prevista (opcional)
                  </label>
                  <input
                    type="date"
                    value={scheduleForm.scheduledDate}
                    onChange={(e) =>
                      setScheduleForm((prev) => ({
                        ...prev,
                        scheduledDate: e.target.value,
                      }))
                    }
                    className="h-10 w-full min-w-0 max-w-full appearance-none rounded-xl border border-slate-200 bg-white px-3 font-mono text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Observação (opcional)
            </label>
            <input
              type="text"
              value={scheduleForm.notes}
              onChange={(e) =>
                setScheduleForm((prev) => ({ ...prev, notes: e.target.value }))
              }
              placeholder="Ex.: Ordem enviada na corretora..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setScheduleModalOpen(false)}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingSchedule}
              className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {savingSchedule
                ? "Salvando..."
                : scheduleForm.editingId
                  ? "Salvar alterações"
                  : "Agendar pendência"}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void executeDeletePending()}
        title="Cancelar pendência?"
        description={
          deleteTarget
            ? `Remover o agendamento pendente de ${deleteTarget.label}? Isso não afeta lançamentos já confirmados.`
            : ""
        }
        confirmLabel="Remover"
        tone="danger"
        loading={deleting}
      />
    </div>
  );
}
