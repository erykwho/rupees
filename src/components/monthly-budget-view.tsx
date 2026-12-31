"use client";

import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CalendarArrowUp,
  CalendarCheck2,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Pencil,
  PiggyBank,
  Plus,
  Receipt,
  Scale,
  Sparkles,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import {
  MONTHLY_ALLOCATION_KIND_LABELS,
  MONTHLY_EXPENSE_CATEGORY_LABELS,
  MONTHLY_ITEM_NOTES_MAX_LENGTH,
  type MonthlyAllocationItem,
  type MonthlyAllocationKindKey,
  type MonthlyCheckingBalanceItemKind,
  type MonthlyExpenseCategoryKey,
  type MonthlyExpenseWithShare,
  type MonthlyIncomeItem,
  type MonthlyMovableItemType,
  type MonthlyResultStatus,
  type MonthlySectionSummary,
  buildFutureMonthOptions,
  computeCheckingBalanceDelta,
  computeDepositAllocationBreakdown,
  computeMonthlyBudgetSummary,
  computeMonthlySectionSummary,
  formatMonthLongPtBR,
  formatMonthShortPtBR,
  getAdjacentYearMonth,
  normalizeMonthlyItemNotes,
} from "@/lib/domain/monthly-budget";
import {
  assignSequentialSortOrder,
  reorderListById,
} from "@/lib/domain/reorder";
import { roundMoney } from "@/lib/domain/savings";
import { formatPct } from "@/lib/domain/types";
import type { MonthlyBudgetPageData } from "@/lib/monthly-budget-loader";
import { CompactKpiStrip } from "@/components/compact-kpi-strip";
import { CopyableValue } from "@/components/copyable-value";
import {
  MonthlyItemNoteBadge,
  MonthlyItemNotePanel,
  shouldIgnoreRowNoteToggle,
} from "@/components/monthly-item-note-panel";
import { useNetworkStatus } from "@/components/network-status-provider";
import { usePrivacy } from "@/components/privacy-provider";
import { SortableReorderList } from "@/components/sortable-reorder";
import { getSnapshot } from "@/lib/offline/db";
import { generateOfflineId } from "@/lib/offline/outbox";
import {
  getFriendlyNetworkErrorMessage,
  isNetworkUnavailableError,
  resilientFetch,
} from "@/lib/offline/resilient-fetch";
import { usePersistOfflineSnapshot } from "@/lib/offline/snapshot-hooks";
import { maskBRL } from "@/lib/privacy";
import { emitAuditHistoryChanged } from "@/lib/undo-history-bus";
import {
  type PropSyncOverride,
  resolvePropSyncedValue,
} from "@/lib/formatters";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

interface MonthlyBudgetViewProps {
  initialData: MonthlyBudgetPageData;
}

type MonthlyTab = "EXPENSES" | "INCOMES" | "ALLOCATIONS";

type MonthlyReorderSection =
  | "INCOMES"
  | "REGULAR_EXPENSES"
  | "UNEXPECTED_EXPENSES"
  | "DEPOSIT_ALLOCATIONS"
  | "WITHDRAWAL_ALLOCATIONS";

interface PendingBalanceConfirm {
  entityType: "INCOME" | "EXPENSE" | "ALLOCATION";
  kind: MonthlyCheckingBalanceItemKind;
  itemId: string;
  name: string;
  amount: number;
  wasCompleted: boolean;
  nextCompleted: boolean;
}

interface PendingMoveItem {
  itemType: MonthlyMovableItemType;
  itemId: string;
  name: string;
  amount: number;
  kindLabel: string;
  isInflow?: boolean;
}

function getBalanceConfirmKindLabel(kind: MonthlyCheckingBalanceItemKind): string {
  switch (kind) {
    case "INCOME":
      return "Receita";
    case "EXPENSE":
      return "Despesa";
    case "LONG_TERM_DEPOSIT":
      return "Aporte · Longo Prazo";
    case "SAVINGS_DEPOSIT":
      return "Aporte · Caixinha";
    case "SAVINGS_WITHDRAWAL":
      return "Saque · Caixinha";
  }
}

function getSkipAdjustButtonLabel(item: PendingBalanceConfirm): string {
  if (!item.nextCompleted) return "Apenas desmarcar";
  if (item.kind === "INCOME") return "Apenas marcar como recebido";
  if (item.kind === "EXPENSE") return "Apenas marcar como pago";
  return "Apenas marcar como concluído";
}

function getBalanceDeltaDirectionLabel(
  delta: number,
  nextCompleted: boolean
): string {
  if (delta > 0) {
    return nextCompleted
      ? "Acrescentar ao dinheiro atual"
      : "Devolver ao dinheiro atual";
  }
  return nextCompleted
    ? "Subtrair do dinheiro atual"
    : "Estornar do dinheiro atual";
}

function formatSignedMaskedBRL(delta: number, isPrivate: boolean): string {
  if (isPrivate) return maskBRL(delta, true);
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "";
  return `${sign}${maskBRL(Math.abs(delta), false)}`;
}

function getResultStatusBadge(status: MonthlyResultStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "SURPLUS":
      return {
        label: "Superávit",
        className:
          "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
      };
    case "BALANCED":
      return {
        label: "Equilibrado",
        className:
          "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
      };
    case "DEFICIT_WITH_WITHDRAWAL":
      return {
        label: "Déficit · c/ saque",
        className:
          "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
      };
    case "DEFICIT":
      return {
        label: "Déficit",
        className:
          "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
      };
  }
}

function parseBrDecimal(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, "").replace(",", ".");
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : NaN;
}

function formatDatePtBR(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function getTodayDateInput(): string {
  return new Date().toLocaleDateString("en-CA");
}

/** Current calendar year/month in the device's local timezone. */
function getLocalYearMonth(): { year: number; month: number } {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

function getCategoryBadgeClass(cat: MonthlyExpenseCategoryKey): string {
  switch (cat) {
    case "BILL":
      return "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
    case "VARIABLE":
      return "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300";
    case "INVESTMENT":
      return "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300";
    case "TAX":
      return "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300";
  }
}

type MonthlySectionTone =
  | "expense"
  | "unexpected"
  | "income"
  | "deposit"
  | "withdrawal";

interface MonthlySectionHeaderProps {
  title: string;
  summary: MonthlySectionSummary;
  settledLabel: string;
  tone: MonthlySectionTone;
  isPrivate: boolean;
  children?: React.ReactNode;
}

function MonthlySectionHeader({
  title,
  summary,
  settledLabel,
  tone,
  isPrivate,
  children,
}: MonthlySectionHeaderProps) {
  const isUnexpected = tone === "unexpected";
  const hasOpen = summary.openCount > 0;

  const openDotClass =
    tone === "expense" || tone === "unexpected"
      ? "border-rose-500 dark:border-rose-400"
      : tone === "income"
        ? "border-emerald-600 dark:border-emerald-400"
        : tone === "withdrawal"
          ? "border-amber-600 dark:border-amber-400"
          : "border-brand-600 dark:border-brand-400";

  const openAmountClass = !hasOpen
    ? "text-emerald-700 dark:text-emerald-400"
    : tone === "expense" || tone === "unexpected"
      ? "text-rose-600 dark:text-rose-400"
      : tone === "income"
        ? "text-emerald-700 dark:text-emerald-400"
        : tone === "withdrawal"
          ? "text-amber-700 dark:text-amber-400"
          : "text-slate-900 dark:text-slate-100";

  return (
    <div
      className={cn(
        "border-b px-4 py-2.5",
        isUnexpected
          ? "border-amber-100 bg-amber-50/40 dark:border-amber-900/40 dark:bg-amber-950/20"
          : "border-slate-100 dark:border-slate-800"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          className={cn(
            "truncate text-xs font-bold",
            isUnexpected
              ? "text-amber-900 dark:text-amber-300"
              : "text-slate-700 dark:text-slate-300"
          )}
        >
          {title} ({summary.totalCount})
        </h2>
        <span
          className={cn(
            "shrink-0 font-mono text-[11px] font-medium tabular-nums",
            isUnexpected
              ? "text-amber-800/80 dark:text-amber-300/80"
              : "text-slate-500 dark:text-slate-400"
          )}
        >
          {summary.totalCount > 0 ? "Total " : ""}
          <CopyableValue
            value={summary.totalBRL}
            display={maskBRL(summary.totalBRL, isPrivate)}
            isPrivate={isPrivate}
            label={`Total de ${title}`}
          />
        </span>
      </div>

      {summary.totalCount > 0 && (
        <div className="mt-1 flex items-center justify-between gap-2">
          <span
            className={cn(
              "inline-flex min-w-0 items-center gap-1.5 truncate text-[11px] font-medium",
              hasOpen
                ? isUnexpected
                  ? "text-amber-800/90 dark:text-amber-200/80"
                  : "text-slate-500 dark:text-slate-400"
                : "text-emerald-700 dark:text-emerald-400"
            )}
          >
            {hasOpen ? (
              <>
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full border-[1.5px]",
                    openDotClass
                  )}
                />
                <span className="truncate">
                  Em aberto ({summary.openCount})
                </span>
              </>
            ) : (
              <>
                <Check className="h-3 w-3 shrink-0 stroke-[2.5]" />
                <span className="truncate">{settledLabel}</span>
              </>
            )}
          </span>
          <CopyableValue
            value={summary.openBRL}
            display={maskBRL(summary.openBRL, isPrivate)}
            isPrivate={isPrivate}
            label={`Em aberto em ${title}`}
            className={cn(
              "shrink-0 font-mono text-xs font-bold tabular-nums",
              openAmountClass
            )}
          />
        </div>
      )}

      {children}
    </div>
  );
}

export function MonthlyBudgetView({ initialData }: MonthlyBudgetViewProps) {
  const router = useRouter();
  const { isPrivate } = usePrivacy();
  const { userId, isOffline, enqueueOfflineMutation } = useNetworkStatus();

  // Prop-synced view state: optimistic/local overrides are discarded as soon as
  // router.refresh() delivers a fresh server snapshot (new initialData reference).
  const [dataOverride, setDataOverride] =
    useState<PropSyncOverride<MonthlyBudgetPageData> | null>(null);
  const data = resolvePropSyncedValue(initialData, dataOverride);
  const setData = useCallback(
    (
      next:
        | MonthlyBudgetPageData
        | ((prev: MonthlyBudgetPageData) => MonthlyBudgetPageData)
    ) => {
      setDataOverride((prevOverride) => {
        const current = resolvePropSyncedValue(initialData, prevOverride);
        const value = typeof next === "function" ? next(current) : next;
        return { base: initialData, value };
      });
    },
    [initialData]
  );
  const [, startRefreshTransition] = useTransition();
  usePersistOfflineSnapshot(
    userId,
    `monthly-budget:${data.selectedYear}-${data.selectedMonth}`,
    data
  );
  const [activeTab, setActiveTab] = useState<MonthlyTab>("EXPENSES");
  const [loadingMonth, setLoadingMonth] = useState(false);
  const [creatingMonth, setCreatingMonth] = useState(false);
  const [cloneSourceId, setCloneSourceId] = useState<string>(
    initialData.availableMonths[0]?.id ?? ""
  );

  // Inline checking balance edit
  const [editingBalance, setEditingBalance] = useState(false);
  const [balanceInput, setBalanceInput] = useState("");
  const [savingBalance, setSavingBalance] = useState(false);

  // Feedback banner
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
    action?: { label: string; onClick: () => void };
  } | null>(null);

  // Income modal state
  const [incomeModalOpen, setIncomeModalOpen] = useState(false);
  const [editingIncome, setEditingIncome] = useState<MonthlyIncomeItem | null>(
    null
  );
  const [incName, setIncName] = useState("");
  const [incAmount, setIncAmount] = useState("");
  const [incRecurring, setIncRecurring] = useState(true);
  const [incNotes, setIncNotes] = useState("");
  const [savingIncome, setSavingIncome] = useState(false);

  // Expense modal state
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] =
    useState<MonthlyExpenseWithShare | null>(null);
  const [expName, setExpName] = useState("");
  const [expCategory, setExpCategory] =
    useState<MonthlyExpenseCategoryKey>("BILL");
  const [expAmount, setExpAmount] = useState("");
  const [expUnexpected, setExpUnexpected] = useState(false);
  const [expRecurring, setExpRecurring] = useState(true);
  const [expNotes, setExpNotes] = useState("");
  const [savingExpense, setSavingExpense] = useState(false);

  // Allocation modal state
  const [allocModalOpen, setAllocModalOpen] = useState(false);
  const [editingAlloc, setEditingAlloc] =
    useState<MonthlyAllocationItem | null>(null);
  const [allocKind, setAllocKind] =
    useState<MonthlyAllocationKindKey>("SAVINGS_DEPOSIT");
  const [allocGoalId, setAllocGoalId] = useState("");
  const [allocName, setAllocName] = useState("");
  const [allocAmount, setAllocAmount] = useState("");
  const [allocRecurring, setAllocRecurring] = useState(true);
  const [allocNotes, setAllocNotes] = useState("");
  const [savingAlloc, setSavingAlloc] = useState(false);

  // Expandable per-entry inline notes state
  const [expandedNoteKeys, setExpandedNoteKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [editingNoteKey, setEditingNoteKey] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNoteKey, setSavingNoteKey] = useState<string | null>(null);

  // Assisted 1-click execute-to-savings modal
  const [executeAlloc, setExecuteAlloc] =
    useState<MonthlyAllocationItem | null>(null);
  const [execGoalId, setExecGoalId] = useState("");
  const [execVehicleId, setExecVehicleId] = useState("");
  const [execDate, setExecDate] = useState(getTodayDateInput());
  const [execAmount, setExecAmount] = useState("");
  const [execNotes, setExecNotes] = useState("");
  const [execAdjustBalance, setExecAdjustBalance] = useState(true);
  const [executingAlloc, setExecutingAlloc] = useState(false);
  const [quickVehicleOpen, setQuickVehicleOpen] = useState(false);
  const [quickVehicleName, setQuickVehicleName] = useState("");
  const [savingQuickVehicle, setSavingQuickVehicle] = useState(false);

  // Checking balance confirmation modal (incomes, expenses, simple allocations)
  const [pendingBalanceConfirm, setPendingBalanceConfirm] =
    useState<PendingBalanceConfirm | null>(null);
  const [confirmingBalanceAction, setConfirmingBalanceAction] = useState(false);

  // Move open item to a future month modal
  const [moveItem, setMoveItem] = useState<PendingMoveItem | null>(null);
  const [moveTargetYear, setMoveTargetYear] = useState(initialData.selectedYear);
  const [moveTargetMonth, setMoveTargetMonth] = useState(
    initialData.selectedMonth
  );
  const [moveCreateStep, setMoveCreateStep] = useState(false);
  const [moveCreateMode, setMoveCreateMode] = useState<"CLONE" | "BLANK">(
    "CLONE"
  );
  const [moveCloneSourceId, setMoveCloneSourceId] = useState("");
  const [movingItem, setMovingItem] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);

  // Monotonic sequence counter to protect optimistic drag-reorder updates from out-of-order responses
  const reorderSeqRef = useRef(0);

  const budget = data.budget;
  const anyModalOpen =
    incomeModalOpen ||
    expenseModalOpen ||
    allocModalOpen ||
    Boolean(executeAlloc) ||
    Boolean(pendingBalanceConfirm) ||
    Boolean(moveItem);

  const futureMonthOptions = useMemo(
    () =>
      budget
        ? buildFutureMonthOptions(
            { year: budget.year, month: budget.month },
            data.availableMonths,
            24
          )
        : [],
    [budget, data.availableMonths]
  );

  const selectedFutureOption = useMemo(
    () =>
      futureMonthOptions.find(
        (opt) => opt.year === moveTargetYear && opt.month === moveTargetMonth
      ) ??
      futureMonthOptions[0] ??
      null,
    [futureMonthOptions, moveTargetYear, moveTargetMonth]
  );

  const selectedFutureIndex = selectedFutureOption
    ? futureMonthOptions.indexOf(selectedFutureOption)
    : -1;
  const selectedLabelShort = formatMonthShortPtBR(
    data.selectedYear,
    data.selectedMonth
  );
  const selectedLabelLong = formatMonthLongPtBR(
    data.selectedYear,
    data.selectedMonth
  );

  const {
    regularExpenseSummary,
    unexpectedExpenseSummary,
    incomeSummary,
    depositAllocSummary,
    depositBreakdown,
    withdrawalAllocSummary,
  } = useMemo(
    () => ({
      regularExpenseSummary: computeMonthlySectionSummary(
        budget?.regularExpenses ?? [],
        (e) => e.amount,
        (e) => e.isPaid
      ),
      unexpectedExpenseSummary: computeMonthlySectionSummary(
        budget?.unexpectedExpenses ?? [],
        (e) => e.amount,
        (e) => e.isPaid
      ),
      incomeSummary: computeMonthlySectionSummary(
        budget?.incomes ?? [],
        (i) => i.amount,
        (i) => i.isReceived
      ),
      depositAllocSummary: computeMonthlySectionSummary(
        budget?.depositAllocations ?? [],
        (a) => a.amount,
        (a) => a.isExecuted
      ),
      depositBreakdown: computeDepositAllocationBreakdown(
        budget?.depositAllocations ?? []
      ),
      withdrawalAllocSummary: computeMonthlySectionSummary(
        budget?.withdrawalAllocations ?? [],
        (a) => a.amount,
        (a) => a.isExecuted
      ),
    }),
    [budget]
  );

  function applyOptimisticBudgetUpdate(
    updater: (current: NonNullable<MonthlyBudgetPageData["budget"]>) => {
      checkingBalance?: number;
      incomes?: MonthlyIncomeItem[];
      expenses?: MonthlyExpenseWithShare[];
      allocations?: MonthlyAllocationItem[];
    }
  ) {
    setData((prev) => {
      if (!prev.budget) return prev;
      const patch = updater(prev.budget);
      const nextSummary = computeMonthlyBudgetSummary({
        id: prev.budget.id,
        year: prev.budget.year,
        month: prev.budget.month,
        checkingBalance: patch.checkingBalance ?? prev.budget.checkingBalance,
        reportDate: new Date().toISOString(),
        notes: prev.budget.notes,
        incomes: patch.incomes ?? prev.budget.incomes,
        expenses: (patch.expenses ?? prev.budget.expenses).map((e) => ({
          id: e.id,
          name: e.name,
          category: e.category,
          amount: e.amount,
          isUnexpected: e.isUnexpected,
          isPaid: e.isPaid,
          isRecurring: e.isRecurring,
          notes: e.notes ?? null,
          sortOrder: e.sortOrder,
        })),
        allocations: patch.allocations ?? prev.budget.allocations,
      });
      return { ...prev, budget: nextSummary };
    });
  }

  async function loadMonth(year: number, month: number) {
    reorderSeqRef.current += 1;
    setLoadingMonth(true);
    setEditingBalance(false);
    setExpandedNoteKeys(new Set());
    setEditingNoteKey(null);
    setNoteDraft("");
    try {
      const res = await resilientFetch(
        `/api/monthly-budget?year=${year}&month=${month}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const next = (await res.json()) as MonthlyBudgetPageData;
        setData(next);
        syncMonthToUrl(next.selectedYear, next.selectedMonth);
        if (!cloneSourceId && next.availableMonths[0]?.id) {
          setCloneSourceId(next.availableMonths[0].id);
        }
      }
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        const cached = await getSnapshot<MonthlyBudgetPageData>(
          userId,
          `monthly-budget:${year}-${month}`
        );
        if (cached?.data) {
          setData(cached.data);
          syncMonthToUrl(year, month);
          setFeedback({
            type: "success",
            message: `Exibindo ${formatMonthShortPtBR(year, month)} salvo offline.`,
          });
        } else {
          setFeedback({
            type: "error",
            message: `Sem internet — ${formatMonthShortPtBR(year, month)} ainda não foi salvo neste dispositivo.`,
          });
        }
      } else {
        setFeedback({
          type: "error",
          message: getFriendlyNetworkErrorMessage(err),
        });
      }
    } finally {
      setLoadingMonth(false);
    }
  }

  /**
   * Keeps `?year=&month=` in sync with the displayed month so router.refresh(),
   * pull-to-refresh, and reloads re-render the same month. Uses the native
   * History API (integrated with the Next.js router) to avoid a second RSC
   * round-trip and to stay fully functional offline.
   */
  function syncMonthToUrl(year: number, month: number) {
    if (typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      const current = getLocalYearMonth();
      if (year === current.year && month === current.month) {
        url.searchParams.delete("year");
        url.searchParams.delete("month");
      } else {
        url.searchParams.set("year", String(year));
        url.searchParams.set("month", String(month));
      }
      const nextHref = `${url.pathname}${url.search}${url.hash}`;
      const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextHref !== currentHref) {
        window.history.replaceState(window.history.state, "", nextHref);
      }
    } catch {
      // Ignore History API failures (e.g., sandboxed iframes)
    }
  }

  // Single source of truth after mutations: one router.refresh() re-renders the
  // server snapshot for the URL-synced month (no extra client fetch).
  function reloadCurrentMonth() {
    startRefreshTransition(() => {
      router.refresh();
    });
  }

  function handleStepMonth(delta: number) {
    const next = getAdjacentYearMonth(
      data.selectedYear,
      data.selectedMonth,
      delta
    );
    void loadMonth(next.year, next.month);
  }

  const todayYM = getLocalYearMonth();
  const isViewingCurrentMonth =
    data.selectedYear === todayYM.year && data.selectedMonth === todayYM.month;

  function handleGoToCurrentMonth() {
    const current = getLocalYearMonth();
    void loadMonth(current.year, current.month);
  }

  async function handleCreateMonth(withClone: boolean) {
    if (isOffline) {
      setFeedback({
        type: "error",
        message: "Criar ou clonar um novo mês requer conexão com a internet.",
      });
      return;
    }
    setCreatingMonth(true);
    setFeedback(null);
    try {
      const sourceId = withClone
        ? cloneSourceId || data.availableMonths[0]?.id || null
        : null;
      const res = await resilientFetch("/api/monthly-budget", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          year: data.selectedYear,
          month: data.selectedMonth,
          cloneFromBudgetId: sourceId,
        }),
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: resData.error ?? "Erro ao criar o mês.",
        });
        return;
      }
      setData(resData as MonthlyBudgetPageData);
      syncMonthToUrl(data.selectedYear, data.selectedMonth);
      setFeedback({
        type: "success",
        message: withClone
          ? `${selectedLabelShort} criado com itens recorrentes.`
          : `${selectedLabelShort} criado em branco.`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        message: getFriendlyNetworkErrorMessage(err),
      });
    } finally {
      setCreatingMonth(false);
    }
  }

  function startEditBalance() {
    if (!budget) return;
    setBalanceInput(String(budget.checkingBalance));
    setEditingBalance(true);
  }

  async function handleSaveBalance(event: React.FormEvent) {
    event.preventDefault();
    if (!budget) return;
    const numeric = parseBrDecimal(balanceInput);
    if (!Number.isFinite(numeric)) {
      setFeedback({ type: "error", message: "Saldo inválido." });
      return;
    }
    const endpoint = `/api/monthly-budget/${budget.id}`;
    const payload = { checkingBalance: numeric };

    const queueBalanceOffline = async () => {
      await enqueueOfflineMutation({
        pillar: "TODAY",
        kind: "MONTHLY_UPDATE_BALANCE",
        endpoint,
        method: "PATCH",
        payload,
        displayMeta: {
          actionLabel: "Atualizar dinheiro atual",
          entityLabel: selectedLabelShort,
          amountBRL: numeric,
        },
        scopeKey: `${data.selectedYear}-${data.selectedMonth}`,
      });
      applyOptimisticBudgetUpdate(() => ({ checkingBalance: numeric }));
      setEditingBalance(false);
      setFeedback({
        type: "success",
        message: "Saldo salvo na fila offline — será sincronizado ao reconectar.",
      });
    };

    if (isOffline) {
      await queueBalanceOffline();
      return;
    }

    setSavingBalance(true);
    try {
      const res = await resilientFetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({
          type: "error",
          message: err.error ?? "Erro ao atualizar saldo.",
        });
        return;
      }
      setEditingBalance(false);
      emitAuditHistoryChanged();
      await reloadCurrentMonth();
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        await queueBalanceOffline();
      } else {
        setFeedback({
          type: "error",
          message: getFriendlyNetworkErrorMessage(err),
        });
      }
    } finally {
      setSavingBalance(false);
    }
  }

  // --- INCOMES ---
  function openIncomeModal(item?: MonthlyIncomeItem) {
    setEditingIncome(item ?? null);
    setIncName(item?.name ?? "");
    setIncAmount(item ? String(item.amount) : "");
    setIncRecurring(item?.isRecurring ?? true);
    setIncNotes(item?.notes ?? "");
    setIncomeModalOpen(true);
  }

  async function handleSaveIncome(event: React.FormEvent) {
    event.preventDefault();
    if (!budget || !incName.trim()) return;
    const amount = parseBrDecimal(incAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      setFeedback({ type: "error", message: "Valor de receita inválido." });
      return;
    }

    if (editingIncome?.id.startsWith("off_")) {
      setFeedback({
        type: "error",
        message:
          "Este item ainda está aguardando sincronização. Reconecte-se para editá-lo.",
      });
      return;
    }

    const url = editingIncome
      ? `/api/monthly-budget/incomes/${editingIncome.id}`
      : `/api/monthly-budget/${budget.id}/incomes`;
    const method: "POST" | "PATCH" = editingIncome ? "PATCH" : "POST";
    const trimmedName = incName.trim();
    const normalizedNotes = normalizeMonthlyItemNotes(incNotes);
    const payload = {
      name: trimmedName,
      amount,
      isRecurring: incRecurring,
      notes: normalizedNotes,
    };

    const clearInlineDraftIfEditing = () => {
      if (editingIncome && editingNoteKey === `INCOME:${editingIncome.id}`) {
        setEditingNoteKey(null);
        setNoteDraft("");
      }
    };

    const queueIncomeOffline = async () => {
      const localTempId = editingIncome ? undefined : generateOfflineId("off");
      await enqueueOfflineMutation({
        pillar: "TODAY",
        kind: editingIncome ? "MONTHLY_TOGGLE_INCOME" : "MONTHLY_CREATE_INCOME",
        endpoint: url,
        method,
        payload,
        localTempId,
        displayMeta: {
          actionLabel: editingIncome ? "Editar receita" : "Nova receita",
          entityLabel: trimmedName,
          amountBRL: amount,
          contextLabel: selectedLabelShort,
        },
        scopeKey: `${data.selectedYear}-${data.selectedMonth}`,
      });
      applyOptimisticBudgetUpdate((cur) => ({
        incomes: editingIncome
          ? cur.incomes.map((i) =>
              i.id === editingIncome.id
                ? {
                    ...i,
                    name: trimmedName,
                    amount,
                    isRecurring: incRecurring,
                    notes: normalizedNotes,
                  }
                : i
            )
          : [
              ...cur.incomes,
              {
                id: localTempId!,
                name: trimmedName,
                amount,
                isReceived: false,
                isRecurring: incRecurring,
                notes: normalizedNotes,
                sortOrder: cur.incomes.length,
              },
            ],
      }));
      clearInlineDraftIfEditing();
      setIncomeModalOpen(false);
      setFeedback({
        type: "success",
        message: "Receita salva na fila offline — será sincronizada ao reconectar.",
      });
    };

    if (isOffline) {
      await queueIncomeOffline();
      return;
    }

    setSavingIncome(true);
    try {
      const res = await resilientFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({
          type: "error",
          message: err.error ?? "Erro ao salvar receita.",
        });
        return;
      }
      clearInlineDraftIfEditing();
      setIncomeModalOpen(false);
      await reloadCurrentMonth();
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        await queueIncomeOffline();
      } else {
        setFeedback({
          type: "error",
          message: getFriendlyNetworkErrorMessage(err),
        });
      }
    } finally {
      setSavingIncome(false);
    }
  }

  async function submitBalanceConfirmAction(
    target: PendingBalanceConfirm,
    adjustCheckingBalance: boolean
  ) {
    if (target.itemId.startsWith("off_")) {
      setPendingBalanceConfirm(null);
      setFeedback({
        type: "error",
        message:
          "Este item foi criado offline e precisa sincronizar antes de dar baixa.",
      });
      return;
    }

    const endpoint =
      target.entityType === "INCOME"
        ? `/api/monthly-budget/incomes/${target.itemId}`
        : target.entityType === "EXPENSE"
          ? `/api/monthly-budget/expenses/${target.itemId}`
          : `/api/monthly-budget/allocations/${target.itemId}`;

    const payload =
      target.entityType === "INCOME"
        ? { isReceived: target.nextCompleted, adjustCheckingBalance }
        : target.entityType === "EXPENSE"
          ? { isPaid: target.nextCompleted, adjustCheckingBalance }
          : { isExecuted: target.nextCompleted, adjustCheckingBalance };

    const queueToggleOffline = async () => {
      const delta = adjustCheckingBalance
        ? computeCheckingBalanceDelta({
            kind: target.kind,
            amount: target.amount,
            wasCompleted: target.wasCompleted,
            nextCompleted: target.nextCompleted,
          })
        : 0;

      const actionLabel =
        target.entityType === "INCOME"
          ? target.nextCompleted
            ? "Marcar receita recebida"
            : "Reabrir receita"
          : target.entityType === "EXPENSE"
            ? target.nextCompleted
              ? "Marcar despesa paga"
              : "Reabrir despesa"
            : target.nextCompleted
              ? "Marcar destinação executada"
              : "Reabrir destinação";

      await enqueueOfflineMutation({
        pillar: "TODAY",
        kind:
          target.entityType === "INCOME"
            ? "MONTHLY_TOGGLE_INCOME"
            : target.entityType === "EXPENSE"
              ? "MONTHLY_TOGGLE_EXPENSE"
              : "MONTHLY_TOGGLE_ALLOCATION",
        endpoint,
        method: "PATCH",
        payload,
        displayMeta: {
          actionLabel,
          entityLabel: target.name,
          amountBRL: target.amount,
          contextLabel: selectedLabelShort,
        },
        scopeKey: `${data.selectedYear}-${data.selectedMonth}`,
      });

      applyOptimisticBudgetUpdate((cur) => ({
        checkingBalance:
          delta !== 0 ? roundMoney(cur.checkingBalance + delta) : cur.checkingBalance,
        incomes:
          target.entityType === "INCOME"
            ? cur.incomes.map((i) =>
                i.id === target.itemId
                  ? { ...i, isReceived: target.nextCompleted }
                  : i
              )
            : cur.incomes,
        expenses:
          target.entityType === "EXPENSE"
            ? cur.expenses.map((e) =>
                e.id === target.itemId
                  ? { ...e, isPaid: target.nextCompleted }
                  : e
              )
            : cur.expenses,
        allocations:
          target.entityType === "ALLOCATION"
            ? cur.allocations.map((a) =>
                a.id === target.itemId
                  ? { ...a, isExecuted: target.nextCompleted }
                  : a
              )
            : cur.allocations,
      }));

      setPendingBalanceConfirm(null);
      setFeedback({
        type: "success",
        message: `${target.name} atualizado na fila offline — será sincronizado ao reconectar.`,
      });
    };

    if (isOffline) {
      await queueToggleOffline();
      return;
    }

    setConfirmingBalanceAction(true);
    setFeedback(null);
    try {
      const res = await resilientFetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: body.error ?? "Erro ao atualizar lançamento.",
        });
        return;
      }

      setPendingBalanceConfirm(null);
      const appliedDelta =
        typeof body.checkingBalanceDelta === "number"
          ? body.checkingBalanceDelta
          : 0;
      if (appliedDelta !== 0) {
        setFeedback({
          type: "success",
          message: `${target.name} atualizado · Dinheiro atual ajustado (${formatSignedMaskedBRL(
            appliedDelta,
            isPrivate
          )}).`,
        });
      }
      await reloadCurrentMonth();
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        await queueToggleOffline();
      } else {
        setFeedback({
          type: "error",
          message: getFriendlyNetworkErrorMessage(err),
        });
      }
    } finally {
      setConfirmingBalanceAction(false);
    }
  }

  function handleToggleIncome(item: MonthlyIncomeItem) {
    const target: PendingBalanceConfirm = {
      entityType: "INCOME",
      kind: "INCOME",
      itemId: item.id,
      name: item.name,
      amount: item.amount,
      wasCompleted: item.isReceived,
      nextCompleted: !item.isReceived,
    };
    if (roundMoney(Math.abs(item.amount)) === 0) {
      void submitBalanceConfirmAction(target, false);
      return;
    }
    setPendingBalanceConfirm(target);
  }

  const [confirmDeleteItem, setConfirmDeleteItem] = useState<{
    kind: "income" | "expense" | "allocation";
    id: string;
    name: string;
  } | null>(null);
  const [deletingMonthlyItem, setDeletingMonthlyItem] = useState(false);

  async function executeDeleteMonthlyItem(target: {
    kind: "income" | "expense" | "allocation";
    id: string;
    name: string;
  }) {
    setDeletingMonthlyItem(true);
    try {
      const endpoint =
        target.kind === "income"
          ? `/api/monthly-budget/incomes/${target.id}`
          : target.kind === "expense"
            ? `/api/monthly-budget/expenses/${target.id}`
            : `/api/monthly-budget/allocations/${target.id}`;
      const res = await resilientFetch(endpoint, { method: "DELETE" });
      if (res.ok) {
        setConfirmDeleteItem(null);
        await reloadCurrentMonth();
      } else {
        const payload = await res.json().catch(() => ({}));
        setFeedback({
          type: "error",
          message: payload.error ?? "Erro ao excluir item.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: getFriendlyNetworkErrorMessage(err),
      });
    } finally {
      setDeletingMonthlyItem(false);
    }
  }

  function handleDeleteIncome(item: MonthlyIncomeItem) {
    if (isOffline || item.id.startsWith("off_")) {
      setFeedback({
        type: "error",
        message: "Excluir itens requer conexão com a internet (ou descarte pela fila offline).",
      });
      return;
    }
    setConfirmDeleteItem({ kind: "income", id: item.id, name: item.name });
  }

  // --- EXPENSES ---
  function openExpenseModal(item?: MonthlyExpenseWithShare, unexpected = false) {
    setEditingExpense(item ?? null);
    setExpName(item?.name ?? "");
    setExpCategory(item?.category ?? "BILL");
    setExpAmount(item ? String(item.amount) : "");
    setExpUnexpected(item?.isUnexpected ?? unexpected);
    setExpRecurring(item?.isRecurring ?? !unexpected);
    setExpNotes(item?.notes ?? "");
    setExpenseModalOpen(true);
  }

  async function handleSaveExpense(event: React.FormEvent) {
    event.preventDefault();
    if (!budget || !expName.trim()) return;
    const amount = parseBrDecimal(expAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      setFeedback({ type: "error", message: "Valor de despesa inválido." });
      return;
    }

    if (editingExpense?.id.startsWith("off_")) {
      setFeedback({
        type: "error",
        message:
          "Este item ainda está aguardando sincronização. Reconecte-se para editá-lo.",
      });
      return;
    }

    const url = editingExpense
      ? `/api/monthly-budget/expenses/${editingExpense.id}`
      : `/api/monthly-budget/${budget.id}/expenses`;
    const method: "POST" | "PATCH" = editingExpense ? "PATCH" : "POST";
    const trimmedName = expName.trim();
    const normalizedNotes = normalizeMonthlyItemNotes(expNotes);
    const payload = {
      name: trimmedName,
      category: expCategory,
      amount,
      isUnexpected: expUnexpected,
      isRecurring: expUnexpected ? false : expRecurring,
      notes: normalizedNotes,
    };

    const clearInlineDraftIfEditing = () => {
      if (editingExpense && editingNoteKey === `EXPENSE:${editingExpense.id}`) {
        setEditingNoteKey(null);
        setNoteDraft("");
      }
    };

    const queueExpenseOffline = async () => {
      const localTempId = editingExpense ? undefined : generateOfflineId("off");
      await enqueueOfflineMutation({
        pillar: "TODAY",
        kind: editingExpense
          ? "MONTHLY_TOGGLE_EXPENSE"
          : "MONTHLY_CREATE_EXPENSE",
        endpoint: url,
        method,
        payload,
        localTempId,
        displayMeta: {
          actionLabel: editingExpense
            ? "Editar despesa"
            : expUnexpected
              ? "Novo imprevisto"
              : "Nova despesa",
          entityLabel: trimmedName,
          amountBRL: amount,
          contextLabel: selectedLabelShort,
        },
        scopeKey: `${data.selectedYear}-${data.selectedMonth}`,
      });
      applyOptimisticBudgetUpdate((cur) => ({
        expenses: editingExpense
          ? cur.expenses.map((e) =>
              e.id === editingExpense.id
                ? {
                    ...e,
                    name: trimmedName,
                    category: expCategory,
                    amount,
                    isUnexpected: expUnexpected,
                    isRecurring: expUnexpected ? false : expRecurring,
                    notes: normalizedNotes,
                  }
                : e
            )
          : [
              ...cur.expenses,
              {
                id: localTempId!,
                name: trimmedName,
                category: expCategory,
                amount,
                isUnexpected: expUnexpected,
                isPaid: false,
                isRecurring: expUnexpected ? false : expRecurring,
                notes: normalizedNotes,
                sortOrder: cur.expenses.length,
                sharePct: 0,
              },
            ],
      }));
      clearInlineDraftIfEditing();
      setExpenseModalOpen(false);
      setFeedback({
        type: "success",
        message: "Despesa salva na fila offline — será sincronizada ao reconectar.",
      });
    };

    if (isOffline) {
      await queueExpenseOffline();
      return;
    }

    setSavingExpense(true);
    try {
      const res = await resilientFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({
          type: "error",
          message: err.error ?? "Erro ao salvar despesa.",
        });
        return;
      }
      clearInlineDraftIfEditing();
      setExpenseModalOpen(false);
      await reloadCurrentMonth();
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        await queueExpenseOffline();
      } else {
        setFeedback({
          type: "error",
          message: getFriendlyNetworkErrorMessage(err),
        });
      }
    } finally {
      setSavingExpense(false);
    }
  }

  function handleToggleExpense(item: MonthlyExpenseWithShare) {
    const target: PendingBalanceConfirm = {
      entityType: "EXPENSE",
      kind: "EXPENSE",
      itemId: item.id,
      name: item.name,
      amount: item.amount,
      wasCompleted: item.isPaid,
      nextCompleted: !item.isPaid,
    };
    if (roundMoney(Math.abs(item.amount)) === 0) {
      void submitBalanceConfirmAction(target, false);
      return;
    }
    setPendingBalanceConfirm(target);
  }

  function handleDeleteExpense(item: MonthlyExpenseWithShare) {
    if (isOffline || item.id.startsWith("off_")) {
      setFeedback({
        type: "error",
        message: "Excluir itens requer conexão com a internet (ou descarte pela fila offline).",
      });
      return;
    }
    setConfirmDeleteItem({ kind: "expense", id: item.id, name: item.name });
  }

  // --- ALLOCATIONS ---
  function openAllocModal(
    item?: MonthlyAllocationItem,
    defaultKind: MonthlyAllocationKindKey = "SAVINGS_DEPOSIT"
  ) {
    const kind = item?.kind ?? defaultKind;
    setEditingAlloc(item ?? null);
    setAllocKind(kind);
    const firstGoalId =
      item?.savingsGoalId ?? data.activeSavingsGoals[0]?.id ?? "";
    setAllocGoalId(kind === "LONG_TERM_DEPOSIT" ? "" : firstGoalId);
    setAllocName(
      item?.name ??
        (kind === "LONG_TERM_DEPOSIT"
          ? "Longo prazo"
          : data.activeSavingsGoals.find((g) => g.id === firstGoalId)?.name ?? "")
    );
    setAllocAmount(item ? String(item.amount) : "");
    setAllocRecurring(item?.isRecurring ?? kind !== "SAVINGS_WITHDRAWAL");
    setAllocNotes(item?.notes ?? "");
    setAllocModalOpen(true);
  }

  async function handleSaveAlloc(event: React.FormEvent) {
    event.preventDefault();
    if (!budget) return;
    const amount = parseBrDecimal(allocAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      setFeedback({ type: "error", message: "Valor inválido." });
      return;
    }

    if (editingAlloc?.id.startsWith("off_")) {
      setFeedback({
        type: "error",
        message:
          "Este item ainda está aguardando sincronização. Reconecte-se para editá-lo.",
      });
      return;
    }

    const url = editingAlloc
      ? `/api/monthly-budget/allocations/${editingAlloc.id}`
      : `/api/monthly-budget/${budget.id}/allocations`;
    const method: "POST" | "PATCH" = editingAlloc ? "PATCH" : "POST";
    const resolvedGoalId =
      allocKind === "LONG_TERM_DEPOSIT" ? null : allocGoalId || null;
    const resolvedGoalName =
      resolvedGoalId
        ? data.activeSavingsGoals.find((g) => g.id === resolvedGoalId)?.name ??
          null
        : null;
    const resolvedName =
      allocName.trim() ||
      resolvedGoalName ||
      MONTHLY_ALLOCATION_KIND_LABELS[allocKind];
    const normalizedNotes = normalizeMonthlyItemNotes(allocNotes);

    const payload = {
      kind: allocKind,
      name: allocName.trim() || undefined,
      savingsGoalId: resolvedGoalId,
      amount,
      isRecurring: allocRecurring,
      notes: normalizedNotes,
    };

    const clearInlineDraftIfEditing = () => {
      if (editingAlloc && editingNoteKey === `ALLOCATION:${editingAlloc.id}`) {
        setEditingNoteKey(null);
        setNoteDraft("");
      }
    };

    const queueAllocOffline = async () => {
      const localTempId = editingAlloc ? undefined : generateOfflineId("off");
      await enqueueOfflineMutation({
        pillar: "TODAY",
        kind: editingAlloc
          ? "MONTHLY_TOGGLE_ALLOCATION"
          : "MONTHLY_CREATE_ALLOCATION",
        endpoint: url,
        method,
        payload,
        localTempId,
        displayMeta: {
          actionLabel: editingAlloc ? "Editar destinação" : "Nova destinação",
          entityLabel: resolvedName,
          amountBRL: amount,
          contextLabel: selectedLabelShort,
        },
        scopeKey: `${data.selectedYear}-${data.selectedMonth}`,
      });
      applyOptimisticBudgetUpdate((cur) => ({
        allocations: editingAlloc
          ? cur.allocations.map((a) =>
              a.id === editingAlloc.id
                ? {
                    ...a,
                    kind: allocKind,
                    name: resolvedName,
                    savingsGoalId: resolvedGoalId,
                    savingsGoalName: resolvedGoalName,
                    amount,
                    isRecurring: allocRecurring,
                    notes: normalizedNotes,
                  }
                : a
            )
          : [
              ...cur.allocations,
              {
                id: localTempId!,
                kind: allocKind,
                name: resolvedName,
                savingsGoalId: resolvedGoalId,
                savingsGoalName: resolvedGoalName,
                amount,
                isExecuted: false,
                linkedMovementId: null,
                isRecurring: allocRecurring,
                notes: normalizedNotes,
                sortOrder: cur.allocations.length,
              },
            ],
      }));
      clearInlineDraftIfEditing();
      setAllocModalOpen(false);
      setFeedback({
        type: "success",
        message: "Destinação salva na fila offline — será sincronizada ao reconectar.",
      });
    };

    if (isOffline) {
      await queueAllocOffline();
      return;
    }

    setSavingAlloc(true);
    try {
      const res = await resilientFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({
          type: "error",
          message: err.error ?? "Erro ao salvar item.",
        });
        return;
      }
      clearInlineDraftIfEditing();
      setAllocModalOpen(false);
      await reloadCurrentMonth();
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        await queueAllocOffline();
      } else {
        setFeedback({
          type: "error",
          message: getFriendlyNetworkErrorMessage(err),
        });
      }
    } finally {
      setSavingAlloc(false);
    }
  }

  function handleToggleSimpleAllocation(item: MonthlyAllocationItem) {
    const target: PendingBalanceConfirm = {
      entityType: "ALLOCATION",
      kind: item.kind,
      itemId: item.id,
      name: item.name,
      amount: item.amount,
      wasCompleted: item.isExecuted,
      nextCompleted: !item.isExecuted,
    };
    if (roundMoney(Math.abs(item.amount)) === 0) {
      void submitBalanceConfirmAction(target, false);
      return;
    }
    setPendingBalanceConfirm(target);
  }

  function handleDeleteAllocation(item: MonthlyAllocationItem) {
    if (isOffline || item.id.startsWith("off_")) {
      setFeedback({
        type: "error",
        message: "Excluir itens requer conexão com a internet (ou descarte pela fila offline).",
      });
      return;
    }
    setConfirmDeleteItem({ kind: "allocation", id: item.id, name: item.name });
  }

  function openAssistedExecuteModal(item: MonthlyAllocationItem) {
    if (isOffline || item.id.startsWith("off_")) {
      setFeedback({
        type: "error",
        message:
          "A execução integrada com Caixinhas requer conexão com a internet.",
      });
      return;
    }
    const goal =
      data.activeSavingsGoals.find((g) => g.id === item.savingsGoalId) ??
      data.activeSavingsGoals[0];
    const vehicleId =
      goal?.lastVehicleId ?? data.activeSavingsVehicles[0]?.id ?? "";

    setExecuteAlloc(item);
    setExecGoalId(item.savingsGoalId ?? goal?.id ?? "");
    setExecVehicleId(vehicleId);
    setExecDate(getTodayDateInput());
    setExecAmount(String(item.amount));
    setExecNotes("");
    setExecAdjustBalance(true);
    setQuickVehicleOpen(false);
    setQuickVehicleName("");
  }

  async function handleQuickCreateVehicleInExec() {
    if (!quickVehicleName.trim()) return;
    setSavingQuickVehicle(true);
    try {
      const res = await fetch("/api/savings/vehicles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: quickVehicleName.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: body.error ?? "Erro ao criar produto.",
        });
        return;
      }
      const createdId = body.vehicle?.id as string | undefined;
      await reloadCurrentMonth();
      if (createdId) setExecVehicleId(createdId);
      setQuickVehicleName("");
      setQuickVehicleOpen(false);
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de conexão ao criar produto.",
      });
    } finally {
      setSavingQuickVehicle(false);
    }
  }

  async function handleConfirmExecuteToSavings(event: React.FormEvent) {
    event.preventDefault();
    if (!executeAlloc) return;
    const amount = parseBrDecimal(execAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFeedback({ type: "error", message: "Valor inválido." });
      return;
    }

    setExecutingAlloc(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/monthly-budget/allocations/${executeAlloc.id}/execute-to-savings`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            goalId: execGoalId || undefined,
            vehicleId: execVehicleId,
            date: execDate,
            amount,
            notes: execNotes.trim() || null,
            adjustCheckingBalance: execAdjustBalance,
          }),
        }
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: body.error ?? "Erro ao lançar na caixinha.",
        });
        return;
      }
      setExecuteAlloc(null);
      emitAuditHistoryChanged();
      const appliedDelta =
        typeof body.checkingBalanceDelta === "number"
          ? body.checkingBalanceDelta
          : 0;
      const baseMsg =
        executeAlloc.kind === "SAVINGS_WITHDRAWAL"
          ? "Saque registrado na caixinha e marcado no mês"
          : "Aporte registrado na caixinha e marcado no mês";
      setFeedback({
        type: "success",
        message:
          appliedDelta !== 0
            ? `${baseMsg} · Dinheiro atual ajustado (${formatSignedMaskedBRL(
                appliedDelta,
                isPrivate
              )}).`
            : `${baseMsg}.`,
      });
      await reloadCurrentMonth();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de conexão ao lançar na caixinha.",
      });
    } finally {
      setExecutingAlloc(false);
    }
  }

  async function handleMarkOnlyExecuted() {
    if (!executeAlloc) return;
    setExecutingAlloc(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/monthly-budget/allocations/${executeAlloc.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            isExecuted: true,
            adjustCheckingBalance: execAdjustBalance,
          }),
        }
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: body.error ?? "Erro ao marcar item como executado.",
        });
        return;
      }
      setExecuteAlloc(null);
      const appliedDelta =
        typeof body.checkingBalanceDelta === "number"
          ? body.checkingBalanceDelta
          : 0;
      if (appliedDelta !== 0) {
        setFeedback({
          type: "success",
          message: `${executeAlloc.name} concluído · Dinheiro atual ajustado (${formatSignedMaskedBRL(
            appliedDelta,
            isPrivate
          )}).`,
        });
      }
      await reloadCurrentMonth();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de conexão ao marcar item como executado.",
      });
    } finally {
      setExecutingAlloc(false);
    }
  }

  async function handleReorderSection(
    section: MonthlyReorderSection,
    activeId: string,
    overId: string
  ) {
    if (!budget || activeId === overId) return;

    const previousBudget = budget;
    const budgetId = budget.id;
    let nextBudget = budget;
    let orderedIds: string[] = [];

    if (section === "INCOMES") {
      const reordered = reorderListById(budget.incomes, activeId, overId);
      if (reordered === budget.incomes) return;
      const nextIncomes = assignSequentialSortOrder(reordered, 0);
      orderedIds = nextIncomes.map((item) => item.id);
      nextBudget = { ...budget, incomes: nextIncomes };
    } else if (section === "REGULAR_EXPENSES") {
      const reordered = reorderListById(budget.regularExpenses, activeId, overId);
      if (reordered === budget.regularExpenses) return;
      const nextRegular = assignSequentialSortOrder(reordered, 0);
      const nextUnexpected = assignSequentialSortOrder(
        budget.unexpectedExpenses,
        nextRegular.length
      );
      orderedIds = nextRegular.map((item) => item.id);
      nextBudget = {
        ...budget,
        regularExpenses: nextRegular,
        unexpectedExpenses: nextUnexpected,
        expenses: [...nextRegular, ...nextUnexpected],
      };
    } else if (section === "UNEXPECTED_EXPENSES") {
      const reordered = reorderListById(
        budget.unexpectedExpenses,
        activeId,
        overId
      );
      if (reordered === budget.unexpectedExpenses) return;
      const nextRegular = assignSequentialSortOrder(budget.regularExpenses, 0);
      const nextUnexpected = assignSequentialSortOrder(
        reordered,
        nextRegular.length
      );
      orderedIds = nextUnexpected.map((item) => item.id);
      nextBudget = {
        ...budget,
        regularExpenses: nextRegular,
        unexpectedExpenses: nextUnexpected,
        expenses: [...nextRegular, ...nextUnexpected],
      };
    } else if (section === "DEPOSIT_ALLOCATIONS") {
      const reordered = reorderListById(
        budget.depositAllocations,
        activeId,
        overId
      );
      if (reordered === budget.depositAllocations) return;
      const nextDeposits = assignSequentialSortOrder(reordered, 0);
      const nextWithdrawals = assignSequentialSortOrder(
        budget.withdrawalAllocations,
        nextDeposits.length
      );
      orderedIds = nextDeposits.map((item) => item.id);
      nextBudget = {
        ...budget,
        depositAllocations: nextDeposits,
        withdrawalAllocations: nextWithdrawals,
        allocations: [...nextDeposits, ...nextWithdrawals],
      };
    } else {
      const reordered = reorderListById(
        budget.withdrawalAllocations,
        activeId,
        overId
      );
      if (reordered === budget.withdrawalAllocations) return;
      const nextDeposits = assignSequentialSortOrder(
        budget.depositAllocations,
        0
      );
      const nextWithdrawals = assignSequentialSortOrder(
        reordered,
        nextDeposits.length
      );
      orderedIds = nextWithdrawals.map((item) => item.id);
      nextBudget = {
        ...budget,
        depositAllocations: nextDeposits,
        withdrawalAllocations: nextWithdrawals,
        allocations: [...nextDeposits, ...nextWithdrawals],
      };
    }

    setFeedback(null);
    setData((prev) =>
      prev.budget?.id === budgetId ? { ...prev, budget: nextBudget } : prev
    );

    const seq = ++reorderSeqRef.current;
    try {
      const res = await fetch(`/api/monthly-budget/${budgetId}/reorder`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section, orderedIds }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Não foi possível salvar a nova ordem.");
      }
      if (seq === reorderSeqRef.current) {
        router.refresh();
      }
    } catch (err) {
      if (seq === reorderSeqRef.current) {
        setData((prev) =>
          prev.budget?.id === budgetId
            ? { ...prev, budget: previousBudget }
            : prev
        );
        setFeedback({
          type: "error",
          message:
            err instanceof Error
              ? err.message
              : "Não foi possível salvar a nova ordem dos itens.",
        });
      }
    }
  }

  function openMoveItemModal(item: PendingMoveItem) {
    if (!budget) return;
    if (isOffline || item.itemId.startsWith("off_")) {
      setFeedback({
        type: "error",
        message: "Mover lançamentos para outro mês requer conexão com a internet.",
      });
      return;
    }
    const next = getAdjacentYearMonth(budget.year, budget.month, 1);
    setMoveItem(item);
    setMoveTargetYear(next.year);
    setMoveTargetMonth(next.month);
    setMoveCreateStep(false);
    setMoveCreateMode(data.availableMonths.length > 0 ? "CLONE" : "BLANK");
    setMoveCloneSourceId(budget.id);
    setMoveError(null);
  }

  function openMoveExpense(exp: MonthlyExpenseWithShare) {
    openMoveItemModal({
      itemType: "EXPENSE",
      itemId: exp.id,
      name: exp.name,
      amount: exp.amount,
      kindLabel: exp.isUnexpected
        ? `Despesa · Extra (${MONTHLY_EXPENSE_CATEGORY_LABELS[exp.category]})`
        : `Despesa · ${MONTHLY_EXPENSE_CATEGORY_LABELS[exp.category]}`,
    });
  }

  function openMoveIncome(inc: MonthlyIncomeItem) {
    openMoveItemModal({
      itemType: "INCOME",
      itemId: inc.id,
      name: inc.name,
      amount: inc.amount,
      kindLabel: "Receita",
      isInflow: true,
    });
  }

  function openMoveAllocation(item: MonthlyAllocationItem) {
    openMoveItemModal({
      itemType: "ALLOCATION",
      itemId: item.id,
      name: item.name,
      amount: item.amount,
      kindLabel: MONTHLY_ALLOCATION_KIND_LABELS[item.kind],
      isInflow: item.kind === "SAVINGS_WITHDRAWAL",
    });
  }

  async function executeMoveItem(options: {
    createTargetMonth: boolean;
    cloneFromBudgetId: string | null;
  }) {
    if (!moveItem || !budget || !selectedFutureOption) return;
    setMovingItem(true);
    setMoveError(null);
    const targetYear = selectedFutureOption.year;
    const targetMonth = selectedFutureOption.month;
    const movedSnapshot = moveItem;

    try {
      const res = await resilientFetch("/api/monthly-budget/move-item", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemType: movedSnapshot.itemType,
          itemId: movedSnapshot.itemId,
          targetYear,
          targetMonth,
          createTargetMonth: options.createTargetMonth,
          cloneFromBudgetId: options.createTargetMonth
            ? options.cloneFromBudgetId
            : null,
        }),
      });
      const resData = await res.json().catch(() => ({}));

      if (
        res.status === 409 &&
        resData.code === "TARGET_MONTH_NOT_FOUND" &&
        !options.createTargetMonth
      ) {
        setMoveCreateStep(true);
        return;
      }

      if (!res.ok) {
        setMoveError(resData.error ?? "Erro ao mover lançamento.");
        return;
      }

      const targetBudget = resData.targetBudget as
        | { id: string; year: number; month: number; labelShort: string }
        | undefined;
      const targetLabel =
        targetBudget?.labelShort ?? formatMonthShortPtBR(targetYear, targetMonth);

      setMoveItem(null);
      setMoveCreateStep(false);

      // Optimistically remove item from current month and register newly created month
      setData((prev) => {
        if (!prev.budget) return prev;
        const nextIncomes =
          movedSnapshot.itemType === "INCOME"
            ? prev.budget.incomes.filter((i) => i.id !== movedSnapshot.itemId)
            : prev.budget.incomes;
        const nextExpenses =
          movedSnapshot.itemType === "EXPENSE"
            ? prev.budget.expenses.filter((e) => e.id !== movedSnapshot.itemId)
            : prev.budget.expenses;
        const nextAllocations =
          movedSnapshot.itemType === "ALLOCATION"
            ? prev.budget.allocations.filter(
                (a) => a.id !== movedSnapshot.itemId
              )
            : prev.budget.allocations;

        const nextSummary = computeMonthlyBudgetSummary({
          id: prev.budget.id,
          year: prev.budget.year,
          month: prev.budget.month,
          checkingBalance: prev.budget.checkingBalance,
          reportDate: prev.budget.reportDate,
          notes: prev.budget.notes,
          incomes: nextIncomes,
          expenses: nextExpenses.map((e) => ({
            id: e.id,
            name: e.name,
            category: e.category,
            amount: e.amount,
            isUnexpected: e.isUnexpected,
            isPaid: e.isPaid,
            isRecurring: e.isRecurring,
            notes: e.notes ?? null,
            sortOrder: e.sortOrder,
          })),
          allocations: nextAllocations,
        });

        let nextAvailableMonths = prev.availableMonths;
        if (
          targetBudget &&
          !prev.availableMonths.some(
            (m) => m.year === targetBudget.year && m.month === targetBudget.month
          )
        ) {
          nextAvailableMonths = [
            ...prev.availableMonths,
            {
              id: targetBudget.id,
              year: targetBudget.year,
              month: targetBudget.month,
              labelShort: targetBudget.labelShort,
            },
          ].sort((a, b) => b.year - a.year || b.month - a.month);
        }

        return {
          ...prev,
          budget: nextSummary,
          availableMonths: nextAvailableMonths,
        };
      });

      const movedNoteKey = `${movedSnapshot.itemType}:${movedSnapshot.itemId}`;
      setExpandedNoteKeys((prev) => {
        if (!prev.has(movedNoteKey)) return prev;
        const next = new Set(prev);
        next.delete(movedNoteKey);
        return next;
      });
      if (editingNoteKey === movedNoteKey) {
        setEditingNoteKey(null);
        setNoteDraft("");
      }

      const createdNote = resData.createdTargetMonth
        ? resData.clonedFromBudget
          ? " (mês criado com itens recorrentes)"
          : " (mês criado em branco)"
        : "";

      setFeedback({
        type: "success",
        message: `"${movedSnapshot.name}" movido para ${targetLabel}${createdNote}.`,
        action: {
          label: `Ver ${targetLabel}`,
          onClick: () => {
            setFeedback(null);
            void loadMonth(targetYear, targetMonth);
          },
        },
      });
      reloadCurrentMonth();
    } catch (err) {
      setMoveError(getFriendlyNetworkErrorMessage(err));
    } finally {
      setMovingItem(false);
    }
  }

  function handleMovePrimaryAction() {
    if (!moveItem || !selectedFutureOption) return;
    if (selectedFutureOption.existingBudgetId) {
      void executeMoveItem({
        createTargetMonth: false,
        cloneFromBudgetId: null,
      });
    } else {
      setMoveError(null);
      setMoveCreateStep(true);
    }
  }

  function handleConfirmCreateAndMove() {
    if (!moveItem || !selectedFutureOption) return;
    const sourceId =
      moveCreateMode === "CLONE"
        ? moveCloneSourceId || budget?.id || data.availableMonths[0]?.id || null
        : null;
    void executeMoveItem({
      createTargetMonth: true,
      cloneFromBudgetId: sourceId,
    });
  }

  // --- EXPANDABLE PER-ENTRY INLINE NOTES ---
  function getNoteKey(
    entityType: MonthlyMovableItemType,
    itemId: string
  ): string {
    return `${entityType}:${itemId}`;
  }

  function toggleExpandedNote(
    entityType: MonthlyMovableItemType,
    itemId: string,
    savedNote: string | null | undefined
  ) {
    const key = getNoteKey(entityType, itemId);
    const isCurrentlyExpanded = expandedNoteKeys.has(key);

    if (isCurrentlyExpanded) {
      setExpandedNoteKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      if (editingNoteKey === key) {
        setEditingNoteKey(null);
        setNoteDraft("");
      }
      return;
    }

    setExpandedNoteKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });

    if (!normalizeMonthlyItemNotes(savedNote) && !itemId.startsWith("off_")) {
      setEditingNoteKey(key);
      setNoteDraft("");
    }
  }

  function startEditingNote(
    entityType: MonthlyMovableItemType,
    itemId: string,
    savedNote: string | null | undefined
  ) {
    const key = getNoteKey(entityType, itemId);
    setExpandedNoteKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setEditingNoteKey(key);
    setNoteDraft(savedNote ?? "");
  }

  function cancelEditingNote(
    entityType: MonthlyMovableItemType,
    itemId: string,
    savedNote: string | null | undefined
  ) {
    const key = getNoteKey(entityType, itemId);
    if (editingNoteKey === key) {
      setEditingNoteKey(null);
      setNoteDraft("");
    }
    if (!normalizeMonthlyItemNotes(savedNote)) {
      setExpandedNoteKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  function closeNotePanel(
    entityType: MonthlyMovableItemType,
    itemId: string
  ) {
    const key = getNoteKey(entityType, itemId);
    setExpandedNoteKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    if (editingNoteKey === key) {
      setEditingNoteKey(null);
      setNoteDraft("");
    }
  }

  async function handleSaveInlineNote(params: {
    entityType: MonthlyMovableItemType;
    itemId: string;
    itemName: string;
  }) {
    if (!budget || savingNoteKey) return;
    if (params.itemId.startsWith("off_")) {
      setFeedback({
        type: "error",
        message:
          "Este item ainda está aguardando sincronização. Reconecte-se para editar a nota.",
      });
      return;
    }

    const key = getNoteKey(params.entityType, params.itemId);
    const normalizedNotes = normalizeMonthlyItemNotes(noteDraft);
    const endpoint =
      params.entityType === "INCOME"
        ? `/api/monthly-budget/incomes/${params.itemId}`
        : params.entityType === "EXPENSE"
          ? `/api/monthly-budget/expenses/${params.itemId}`
          : `/api/monthly-budget/allocations/${params.itemId}`;
    const payload = { notes: normalizedNotes };

    const applyLocalNoteUpdate = () => {
      applyOptimisticBudgetUpdate((cur) => ({
        incomes:
          params.entityType === "INCOME"
            ? cur.incomes.map((i) =>
                i.id === params.itemId ? { ...i, notes: normalizedNotes } : i
              )
            : cur.incomes,
        expenses:
          params.entityType === "EXPENSE"
            ? cur.expenses.map((e) =>
                e.id === params.itemId ? { ...e, notes: normalizedNotes } : e
              )
            : cur.expenses,
        allocations:
          params.entityType === "ALLOCATION"
            ? cur.allocations.map((a) =>
                a.id === params.itemId ? { ...a, notes: normalizedNotes } : a
              )
            : cur.allocations,
      }));
      setEditingNoteKey(null);
      setNoteDraft("");
      if (normalizedNotes === null) {
        setExpandedNoteKeys((prev) => {
          if (!prev.has(key)) return prev;
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    };

    const queueNotesOffline = async () => {
      await enqueueOfflineMutation({
        pillar: "TODAY",
        kind: "MONTHLY_UPDATE_NOTES",
        endpoint,
        method: "PATCH",
        payload,
        displayMeta: {
          actionLabel: normalizedNotes ? "Atualizar nota" : "Remover nota",
          entityLabel: params.itemName,
          contextLabel: selectedLabelShort,
        },
        scopeKey: `${data.selectedYear}-${data.selectedMonth}`,
      });
      applyLocalNoteUpdate();
      setFeedback({
        type: "success",
        message: "Nota salva na fila offline — será sincronizada ao reconectar.",
      });
    };

    if (isOffline) {
      await queueNotesOffline();
      return;
    }

    setSavingNoteKey(key);
    setFeedback(null);
    try {
      const res = await resilientFetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({
          type: "error",
          message: err.error ?? "Erro ao salvar nota.",
        });
        return;
      }
      applyLocalNoteUpdate();
      await reloadCurrentMonth();
    } catch (err) {
      if (isNetworkUnavailableError(err)) {
        await queueNotesOffline();
      } else {
        setFeedback({
          type: "error",
          message: getFriendlyNetworkErrorMessage(err),
        });
      }
    } finally {
      setSavingNoteKey(null);
    }
  }

  const renderExpenseRow = (
    exp: MonthlyExpenseWithShare,
    dragState: { isDragging: boolean; isOverlay: boolean } = {
      isDragging: false,
      isOverlay: false,
    }
  ) => {
    const noteKey = getNoteKey("EXPENSE", exp.id);
    const hasNote = Boolean(normalizeMonthlyItemNotes(exp.notes));
    const isExpanded =
      expandedNoteKeys.has(noteKey) &&
      !dragState.isDragging &&
      !dragState.isOverlay;
    const panelId = `monthly-note-expense-${exp.id}`;

    return (
      <div
        className={cn(
          "transition-colors",
          isExpanded && "bg-slate-50/40 dark:bg-slate-800/20"
        )}
      >
        <div
          onClick={(event) => {
            if (dragState.isDragging || dragState.isOverlay) return;
            if (shouldIgnoreRowNoteToggle(event.target, event.currentTarget)) {
              return;
            }
            toggleExpandedNote("EXPENSE", exp.id, exp.notes);
          }}
          className="flex items-center justify-between gap-2.5 px-4 py-3 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleToggleExpense(exp)}
              aria-label={
                exp.isPaid
                  ? `Desmarcar ${exp.name} como pago`
                  : `Marcar ${exp.name} como pago`
              }
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                exp.isPaid
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-slate-300 bg-white hover:border-emerald-500 dark:border-slate-600 dark:bg-slate-900"
              )}
            >
              {exp.isPaid && <Check className="h-3 w-3 stroke-[3]" />}
            </button>

            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "truncate text-xs font-semibold sm:text-sm",
                  exp.isPaid
                    ? "text-slate-400 line-through dark:text-slate-500"
                    : "text-slate-900 dark:text-slate-100"
                )}
              >
                {exp.name}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 font-semibold",
                    getCategoryBadgeClass(exp.category)
                  )}
                >
                  {MONTHLY_EXPENSE_CATEGORY_LABELS[exp.category]}
                </span>
                <span className="font-mono text-slate-400 tabular-nums dark:text-slate-500">
                  {formatPct(exp.sharePct, 1)}
                </span>
                <MonthlyItemNoteBadge
                  itemName={exp.name}
                  hasNote={hasNote}
                  isExpanded={isExpanded}
                  panelId={panelId}
                  onToggle={() =>
                    toggleExpandedNote("EXPENSE", exp.id, exp.notes)
                  }
                />
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <CopyableValue
              value={exp.amount}
              display={maskBRL(exp.amount, isPrivate)}
              isPrivate={isPrivate}
              label={exp.name}
              className={cn(
                "font-mono text-xs font-bold tabular-nums sm:text-sm",
                exp.isPaid
                  ? "text-slate-400 dark:text-slate-500"
                  : "text-slate-900 dark:text-slate-100"
              )}
            />
            <div className="flex items-center gap-0.5">
              {!exp.isPaid && !exp.id.startsWith("off_") && (
                <button
                  type="button"
                  onClick={() => openMoveExpense(exp)}
                  aria-label={`Mover ${exp.name} para mês futuro`}
                  title="Mover para mês futuro"
                  className="rounded-lg p-1 text-slate-400 hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-950/60 dark:hover:text-amber-300"
                >
                  <CalendarArrowUp className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => openExpenseModal(exp)}
                aria-label={`Editar ${exp.name}`}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteExpense(exp)}
                aria-label={`Excluir ${exp.name}`}
                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {isExpanded && (
          <MonthlyItemNotePanel
            panelId={panelId}
            itemName={exp.name}
            savedNote={exp.notes}
            isRecurring={exp.isRecurring}
            isTempOffline={exp.id.startsWith("off_")}
            isEditing={editingNoteKey === noteKey}
            draft={editingNoteKey === noteKey ? noteDraft : (exp.notes ?? "")}
            saving={savingNoteKey === noteKey}
            onDraftChange={setNoteDraft}
            onStartEdit={() => startEditingNote("EXPENSE", exp.id, exp.notes)}
            onCancelEdit={() => cancelEditingNote("EXPENSE", exp.id, exp.notes)}
            onSave={() =>
              void handleSaveInlineNote({
                entityType: "EXPENSE",
                itemId: exp.id,
                itemName: exp.name,
              })
            }
            onClose={() => closeNotePanel("EXPENSE", exp.id)}
          />
        )}
      </div>
    );
  };

  const renderIncomeRow = (
    inc: MonthlyIncomeItem,
    dragState: { isDragging: boolean; isOverlay: boolean } = {
      isDragging: false,
      isOverlay: false,
    }
  ) => {
    const noteKey = getNoteKey("INCOME", inc.id);
    const hasNote = Boolean(normalizeMonthlyItemNotes(inc.notes));
    const isExpanded =
      expandedNoteKeys.has(noteKey) &&
      !dragState.isDragging &&
      !dragState.isOverlay;
    const panelId = `monthly-note-income-${inc.id}`;

    return (
      <div
        className={cn(
          "transition-colors",
          isExpanded && "bg-slate-50/40 dark:bg-slate-800/20"
        )}
      >
        <div
          onClick={(event) => {
            if (dragState.isDragging || dragState.isOverlay) return;
            if (shouldIgnoreRowNoteToggle(event.target, event.currentTarget)) {
              return;
            }
            toggleExpandedNote("INCOME", inc.id, inc.notes);
          }}
          className="flex items-center justify-between gap-2.5 px-4 py-3 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleToggleIncome(inc)}
              aria-label={
                inc.isReceived
                  ? `Desmarcar ${inc.name} como recebido`
                  : `Marcar ${inc.name} como recebido`
              }
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                inc.isReceived
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-slate-300 bg-white hover:border-emerald-500 dark:border-slate-600 dark:bg-slate-900"
              )}
            >
              {inc.isReceived && <Check className="h-3 w-3 stroke-[3]" />}
            </button>

            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "truncate text-xs font-semibold sm:text-sm",
                  inc.isReceived
                    ? "text-slate-400 line-through dark:text-slate-500"
                    : "text-slate-900 dark:text-slate-100"
                )}
              >
                {inc.name}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                <span>
                  {inc.isReceived ? "Já na conta" : "A receber"}
                  {inc.isRecurring ? " · Recorrente" : " · Pontual"}
                </span>
                <MonthlyItemNoteBadge
                  itemName={inc.name}
                  hasNote={hasNote}
                  isExpanded={isExpanded}
                  panelId={panelId}
                  onToggle={() =>
                    toggleExpandedNote("INCOME", inc.id, inc.notes)
                  }
                />
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <CopyableValue
              value={inc.amount}
              display={maskBRL(inc.amount, isPrivate)}
              isPrivate={isPrivate}
              label={inc.name}
              className={cn(
                "font-mono text-xs font-bold tabular-nums sm:text-sm",
                inc.isReceived
                  ? "text-slate-400 dark:text-slate-500"
                  : "text-emerald-700 dark:text-emerald-400"
              )}
            />
            <div className="flex items-center gap-0.5">
              {!inc.isReceived && !inc.id.startsWith("off_") && (
                <button
                  type="button"
                  onClick={() => openMoveIncome(inc)}
                  aria-label={`Mover ${inc.name} para mês futuro`}
                  title="Mover para mês futuro"
                  className="rounded-lg p-1 text-slate-400 hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-950/60 dark:hover:text-amber-300"
                >
                  <CalendarArrowUp className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => openIncomeModal(inc)}
                aria-label={`Editar ${inc.name}`}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteIncome(inc)}
                aria-label={`Excluir ${inc.name}`}
                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {isExpanded && (
          <MonthlyItemNotePanel
            panelId={panelId}
            itemName={inc.name}
            savedNote={inc.notes}
            isRecurring={inc.isRecurring}
            isTempOffline={inc.id.startsWith("off_")}
            isEditing={editingNoteKey === noteKey}
            draft={editingNoteKey === noteKey ? noteDraft : (inc.notes ?? "")}
            saving={savingNoteKey === noteKey}
            onDraftChange={setNoteDraft}
            onStartEdit={() => startEditingNote("INCOME", inc.id, inc.notes)}
            onCancelEdit={() => cancelEditingNote("INCOME", inc.id, inc.notes)}
            onSave={() =>
              void handleSaveInlineNote({
                entityType: "INCOME",
                itemId: inc.id,
                itemName: inc.name,
              })
            }
            onClose={() => closeNotePanel("INCOME", inc.id)}
          />
        )}
      </div>
    );
  };

  const renderDepositAllocRow = (
    item: MonthlyAllocationItem,
    dragState: { isDragging: boolean; isOverlay: boolean } = {
      isDragging: false,
      isOverlay: false,
    }
  ) => {
    const isLongTerm = item.kind === "LONG_TERM_DEPOSIT";
    const canMove =
      !item.isExecuted && !item.linkedMovementId && !item.id.startsWith("off_");
    const noteKey = getNoteKey("ALLOCATION", item.id);
    const hasNote = Boolean(normalizeMonthlyItemNotes(item.notes));
    const isExpanded =
      expandedNoteKeys.has(noteKey) &&
      !dragState.isDragging &&
      !dragState.isOverlay;
    const panelId = `monthly-note-allocation-${item.id}`;

    return (
      <div
        className={cn(
          "transition-colors",
          isExpanded && "bg-slate-50/40 dark:bg-slate-800/20"
        )}
      >
        <div
          onClick={(event) => {
            if (dragState.isDragging || dragState.isOverlay) return;
            if (shouldIgnoreRowNoteToggle(event.target, event.currentTarget)) {
              return;
            }
            toggleExpandedNote("ALLOCATION", item.id, item.notes);
          }}
          className="flex items-center justify-between gap-2.5 px-4 py-3 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (isLongTerm || item.isExecuted) {
                  if (!item.linkedMovementId) {
                    void handleToggleSimpleAllocation(item);
                  }
                } else {
                  openAssistedExecuteModal(item);
                }
              }}
              aria-label={
                item.isExecuted ? `${item.name} executado` : `Executar ${item.name}`
              }
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                item.isExecuted
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-slate-300 bg-white hover:border-emerald-500 dark:border-slate-600 dark:bg-slate-900"
              )}
            >
              {item.isExecuted && <Check className="h-3 w-3 stroke-[3]" />}
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "truncate text-xs font-semibold sm:text-sm",
                    item.isExecuted
                      ? "text-slate-400 line-through dark:text-slate-500"
                      : "text-slate-900 dark:text-slate-100"
                  )}
                >
                  {item.name}
                </span>
                {item.linkedMovementId && (
                  <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                    Lançado ✓
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                <span>
                  {isLongTerm
                    ? "Carteira (Longo Prazo)"
                    : item.savingsGoalName
                      ? `Caixinha: ${item.savingsGoalName}`
                      : "Caixinha"}
                </span>
                {isLongTerm && item.amount > 0 && (
                  <Link
                    href={`/aporte?valor=${item.amount}`}
                    className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                  >
                    <Compass className="h-3 w-3" />
                    Plano de Aporte
                    <ArrowRight className="h-2.5 w-2.5" />
                  </Link>
                )}
                {!isLongTerm && !item.isExecuted && item.amount > 0 && (
                  <button
                    type="button"
                    onClick={() => openAssistedExecuteModal(item)}
                    className="inline-flex items-center gap-0.5 font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    <PiggyBank className="h-3 w-3" />
                    Lançar na caixinha
                  </button>
                )}
                <MonthlyItemNoteBadge
                  itemName={item.name}
                  hasNote={hasNote}
                  isExpanded={isExpanded}
                  panelId={panelId}
                  onToggle={() =>
                    toggleExpandedNote("ALLOCATION", item.id, item.notes)
                  }
                />
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <CopyableValue
              value={item.amount}
              display={maskBRL(item.amount, isPrivate)}
              isPrivate={isPrivate}
              label={item.name}
              className={cn(
                "font-mono text-xs font-bold tabular-nums sm:text-sm",
                item.isExecuted
                  ? "text-slate-400 dark:text-slate-500"
                  : "text-slate-900 dark:text-slate-100"
              )}
            />
            <div className="flex items-center gap-0.5">
              {canMove && (
                <button
                  type="button"
                  onClick={() => openMoveAllocation(item)}
                  aria-label={`Mover ${item.name} para mês futuro`}
                  title="Mover para mês futuro"
                  className="rounded-lg p-1 text-slate-400 hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-950/60 dark:hover:text-amber-300"
                >
                  <CalendarArrowUp className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => openAllocModal(item)}
                aria-label={`Editar ${item.name}`}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteAllocation(item)}
                aria-label={`Excluir ${item.name}`}
                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {isExpanded && (
          <MonthlyItemNotePanel
            panelId={panelId}
            itemName={item.name}
            savedNote={item.notes}
            isRecurring={item.isRecurring}
            isTempOffline={item.id.startsWith("off_")}
            isEditing={editingNoteKey === noteKey}
            draft={editingNoteKey === noteKey ? noteDraft : (item.notes ?? "")}
            saving={savingNoteKey === noteKey}
            onDraftChange={setNoteDraft}
            onStartEdit={() =>
              startEditingNote("ALLOCATION", item.id, item.notes)
            }
            onCancelEdit={() =>
              cancelEditingNote("ALLOCATION", item.id, item.notes)
            }
            onSave={() =>
              void handleSaveInlineNote({
                entityType: "ALLOCATION",
                itemId: item.id,
                itemName: item.name,
              })
            }
            onClose={() => closeNotePanel("ALLOCATION", item.id)}
          />
        )}
      </div>
    );
  };

  const renderWithdrawalAllocRow = (
    item: MonthlyAllocationItem,
    dragState: { isDragging: boolean; isOverlay: boolean } = {
      isDragging: false,
      isOverlay: false,
    }
  ) => {
    const canMove =
      !item.isExecuted && !item.linkedMovementId && !item.id.startsWith("off_");
    const noteKey = getNoteKey("ALLOCATION", item.id);
    const hasNote = Boolean(normalizeMonthlyItemNotes(item.notes));
    const isExpanded =
      expandedNoteKeys.has(noteKey) &&
      !dragState.isDragging &&
      !dragState.isOverlay;
    const panelId = `monthly-note-allocation-${item.id}`;

    return (
      <div
        className={cn(
          "transition-colors",
          isExpanded && "bg-slate-50/40 dark:bg-slate-800/20"
        )}
      >
        <div
          onClick={(event) => {
            if (dragState.isDragging || dragState.isOverlay) return;
            if (shouldIgnoreRowNoteToggle(event.target, event.currentTarget)) {
              return;
            }
            toggleExpandedNote("ALLOCATION", item.id, item.notes);
          }}
          className="flex items-center justify-between gap-2.5 px-4 py-3 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (item.isExecuted) {
                  if (!item.linkedMovementId) {
                    void handleToggleSimpleAllocation(item);
                  }
                } else {
                  openAssistedExecuteModal(item);
                }
              }}
              aria-label={
                item.isExecuted
                  ? `${item.name} sacado`
                  : `Registrar saque ${item.name}`
              }
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                item.isExecuted
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-slate-300 bg-white hover:border-amber-500 dark:border-slate-600 dark:bg-slate-900"
              )}
            >
              {item.isExecuted && <Check className="h-3 w-3 stroke-[3]" />}
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "truncate text-xs font-semibold sm:text-sm",
                    item.isExecuted
                      ? "text-slate-400 line-through dark:text-slate-500"
                      : "text-slate-900 dark:text-slate-100"
                  )}
                >
                  {item.name}
                </span>
                {item.linkedMovementId && (
                  <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                    Lançado ✓
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                <span>
                  {item.isExecuted
                    ? "Já sacado (na conta)"
                    : "A sacar para cobrir caixa"}
                </span>
                {!item.isExecuted && item.amount > 0 && (
                  <button
                    type="button"
                    onClick={() => openAssistedExecuteModal(item)}
                    className="inline-flex items-center gap-0.5 font-semibold text-amber-700 hover:underline dark:text-amber-400"
                  >
                    <ArrowDownLeft className="h-3 w-3" />
                    Registrar saque
                  </button>
                )}
                <MonthlyItemNoteBadge
                  itemName={item.name}
                  hasNote={hasNote}
                  isExpanded={isExpanded}
                  panelId={panelId}
                  onToggle={() =>
                    toggleExpandedNote("ALLOCATION", item.id, item.notes)
                  }
                />
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <CopyableValue
              value={item.amount}
              display={maskBRL(item.amount, isPrivate)}
              prefix="+"
              isPrivate={isPrivate}
              label={item.name}
              className={cn(
                "font-mono text-xs font-bold tabular-nums sm:text-sm",
                item.isExecuted
                  ? "text-slate-400 dark:text-slate-500"
                  : "text-amber-700 dark:text-amber-400"
              )}
            />
            <div className="flex items-center gap-0.5">
              {canMove && (
                <button
                  type="button"
                  onClick={() => openMoveAllocation(item)}
                  aria-label={`Mover ${item.name} para mês futuro`}
                  title="Mover para mês futuro"
                  className="rounded-lg p-1 text-slate-400 hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-950/60 dark:hover:text-amber-300"
                >
                  <CalendarArrowUp className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => openAllocModal(item)}
                aria-label={`Editar ${item.name}`}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteAllocation(item)}
                aria-label={`Excluir ${item.name}`}
                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {isExpanded && (
          <MonthlyItemNotePanel
            panelId={panelId}
            itemName={item.name}
            savedNote={item.notes}
            isRecurring={item.isRecurring}
            isTempOffline={item.id.startsWith("off_")}
            isEditing={editingNoteKey === noteKey}
            draft={editingNoteKey === noteKey ? noteDraft : (item.notes ?? "")}
            saving={savingNoteKey === noteKey}
            onDraftChange={setNoteDraft}
            onStartEdit={() =>
              startEditingNote("ALLOCATION", item.id, item.notes)
            }
            onCancelEdit={() =>
              cancelEditingNote("ALLOCATION", item.id, item.notes)
            }
            onSave={() =>
              void handleSaveInlineNote({
                entityType: "ALLOCATION",
                itemId: item.id,
                itemName: item.name,
              })
            }
            onClose={() => closeNotePanel("ALLOCATION", item.id)}
          />
        )}
      </div>
    );
  };

  const balanceConfirmPreview =
    pendingBalanceConfirm && budget
      ? (() => {
          const delta = computeCheckingBalanceDelta({
            kind: pendingBalanceConfirm.kind,
            amount: pendingBalanceConfirm.amount,
            wasCompleted: pendingBalanceConfirm.wasCompleted,
            nextCompleted: pendingBalanceConfirm.nextCompleted,
          });
          return {
            delta,
            nextBalance: roundMoney(budget.checkingBalance + delta),
            isAddition: delta > 0,
          };
        })()
      : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header + Month Switcher */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
            Controle do Mês
          </h1>
          <span className="hidden rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 sm:inline dark:bg-amber-950/60 dark:text-amber-300">
            Hoje
          </span>
        </div>

        {/* Single-row Month Switcher */}
        <div className="flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => handleStepMonth(-1)}
            disabled={loadingMonth}
            aria-label="Mês anterior"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <span className="min-w-[80px] text-center font-mono text-xs font-bold text-slate-800 tabular-nums dark:text-slate-100">
            {selectedLabelShort}
          </span>

          <button
            type="button"
            onClick={() => handleStepMonth(1)}
            disabled={loadingMonth}
            aria-label="Próximo mês"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          {!isViewingCurrentMonth && (
            <button
              type="button"
              onClick={handleGoToCurrentMonth}
              disabled={loadingMonth}
              aria-label="Voltar para o mês atual"
              className="ml-0.5 inline-flex h-7 items-center rounded-lg px-2 text-[11px] font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-40 dark:text-amber-300 dark:hover:bg-amber-950/60"
            >
              Hoje
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={cn(
            "flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium",
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/80 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/80 dark:bg-rose-950/40 dark:text-rose-300"
          )}
        >
          <span className="min-w-0 flex-1">{feedback.message}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            {feedback.action && (
              <button
                type="button"
                onClick={feedback.action.onClick}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-current/25 bg-white/70 px-2.5 text-[11px] font-semibold transition hover:bg-white dark:bg-slate-900/50 dark:hover:bg-slate-900"
              >
                <span>{feedback.action.label}</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Fechar aviso"
              className="rounded-lg p-1 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* EMPTY STATE: Month does not exist yet */}
      {!budget ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center dark:border-slate-700 dark:bg-slate-900">
          <CalendarCheck2 className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
          <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
            {selectedLabelLong} ainda não foi iniciado
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
            {data.availableMonths.length > 0
              ? "Clone seus itens recorrentes de um mês anterior (zerando status e inesperados) ou comece em branco."
              : "Crie este mês para acompanhar conta corrente, receitas, despesas e aportes."}
          </p>

          {data.availableMonths.length > 0 && (
            <div className="mx-auto mt-4 max-w-xs space-y-2.5">
              {data.availableMonths.length > 1 && (
                <select
                  aria-label="Mês de origem para clonagem"
                  value={cloneSourceId || data.availableMonths[0].id}
                  onChange={(e) => setCloneSourceId(e.target.value)}
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm font-semibold text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {data.availableMonths.map((m) => (
                    <option key={m.id} value={m.id}>
                      Clonar recorrentes de {m.labelShort}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => handleCreateMonth(true)}
                disabled={creatingMonth}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-60"
              >
                <Copy className="h-3.5 w-3.5" />
                {creatingMonth
                  ? "Criando..."
                  : `Criar clonando ${
                      data.availableMonths.find(
                        (m) => m.id === (cloneSourceId || data.availableMonths[0].id)
                      )?.labelShort ?? "mês anterior"
                    }`}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => handleCreateMonth(false)}
            disabled={creatingMonth}
            className={cn(
              "mt-3 inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors disabled:opacity-60",
              data.availableMonths.length > 0
                ? "border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                : "bg-brand-600 text-white hover:bg-brand-700"
            )}
          >
            <Plus className="h-3.5 w-3.5" />
            Começar mês em branco
          </button>
        </section>
      ) : (
        <>
          {/* DUAL-LENS SUMMARY: MANAGERIAL RESULT + CHECKING ACCOUNT CASH FLOW */}
          <div className="space-y-2.5">
            {(() => {
              const statusBadge = getResultStatusBadge(
                budget.totals.resultStatus
              );
              return (
                <CompactKpiStrip
                  columns={4}
                  header={
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Scale className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />
                        <span className="truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Visão gerencial
                        </span>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            statusBadge.className
                          )}
                        >
                          {statusBadge.label}
                        </span>
                      </div>
                      {budget.totals.expenseCommitmentPct !== null && (
                        <span
                          className={cn(
                            "shrink-0 font-mono text-[11px] font-semibold tabular-nums",
                            budget.totals.expenseCommitmentPct > 100
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-slate-500 dark:text-slate-400"
                          )}
                        >
                          {formatPct(budget.totals.expenseCommitmentPct, 1)}{" "}
                          <span className="hidden sm:inline">da receita</span>
                          <span className="sm:hidden">gasto</span>
                        </span>
                      )}
                    </div>
                  }
                  items={[
                    {
                      id: "monthly-income",
                      label: "Receitas",
                      value: maskBRL(budget.totals.totalIncomeBRL, isPrivate),
                      copyValue: budget.totals.totalIncomeBRL,
                      copyLabel: "Receitas do mês",
                      icon: (
                        <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      ),
                      subtext:
                        budget.totals.taxExpensesBRL > 0 ? (
                          <>
                            Líquida:{" "}
                            <CopyableValue
                              value={budget.totals.netIncomeBRL}
                              display={maskBRL(
                                budget.totals.netIncomeBRL,
                                isPrivate
                              )}
                              isPrivate={isPrivate}
                              label="Receita líquida"
                            />
                          </>
                        ) : (
                          <>
                            Recebido:{" "}
                            <CopyableValue
                              value={budget.totals.receivedIncomeBRL}
                              display={maskBRL(
                                budget.totals.receivedIncomeBRL,
                                isPrivate
                              )}
                              isPrivate={isPrivate}
                              label="Receitas já recebidas"
                            />
                          </>
                        ),
                    },
                    {
                      id: "monthly-expenses",
                      label: "Despesas",
                      value: maskBRL(budget.totals.totalExpensesBRL, isPrivate),
                      copyValue: budget.totals.totalExpensesBRL,
                      copyLabel: "Despesas do mês",
                      icon: (
                        <Receipt className="h-3.5 w-3.5 text-rose-500 dark:text-rose-400" />
                      ),
                      subtext:
                        budget.totals.unexpectedExpensesBRL > 0 ? (
                          <>
                            Extras:{" "}
                            <CopyableValue
                              value={budget.totals.unexpectedExpensesBRL}
                              display={maskBRL(
                                budget.totals.unexpectedExpensesBRL,
                                isPrivate
                              )}
                              isPrivate={isPrivate}
                              label="Despesas extras do mês"
                            />
                          </>
                        ) : budget.totals.taxExpensesBRL > 0 ? (
                          <>
                            Impostos:{" "}
                            <CopyableValue
                              value={budget.totals.taxExpensesBRL}
                              display={maskBRL(
                                budget.totals.taxExpensesBRL,
                                isPrivate
                              )}
                              isPrivate={isPrivate}
                              label="Impostos do mês"
                            />
                          </>
                        ) : (
                          <>
                            Já pago:{" "}
                            <CopyableValue
                              value={budget.totals.paidExpensesBRL}
                              display={maskBRL(
                                budget.totals.paidExpensesBRL,
                                isPrivate
                              )}
                              isPrivate={isPrivate}
                              label="Despesas já pagas"
                            />
                          </>
                        ),
                    },
                    {
                      id: "monthly-result",
                      label: "Resultado do mês",
                      value: formatSignedMaskedBRL(
                        budget.totals.monthlyResultBRL,
                        isPrivate
                      ),
                      copyValue: budget.totals.monthlyResultBRL,
                      copyLabel: "Resultado do mês",
                      icon: (
                        <Scale
                          className={cn(
                            "h-3.5 w-3.5",
                            budget.totals.monthlyResultBRL < 0
                              ? "text-rose-500 dark:text-rose-400"
                              : budget.totals.monthlyResultBRL > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-slate-500 dark:text-slate-400"
                          )}
                        />
                      ),
                      highlighted: budget.totals.monthlyResultBRL !== 0,
                      highlightTone:
                        budget.totals.monthlyResultBRL < 0 ? "rose" : "emerald",
                      valueClassName:
                        budget.totals.monthlyResultBRL < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : budget.totals.monthlyResultBRL > 0
                            ? "text-emerald-700 dark:text-emerald-400"
                            : undefined,
                      subtext:
                        budget.totals.unexpectedExpensesBRL > 0 ? (
                          <>
                            Sem extras:{" "}
                            <CopyableValue
                              value={budget.totals.regularResultBRL}
                              display={formatSignedMaskedBRL(
                                budget.totals.regularResultBRL,
                                isPrivate
                              )}
                              isPrivate={isPrivate}
                              label="Resultado sem despesas extras"
                            />
                          </>
                        ) : (
                          "Receitas − Despesas"
                        ),
                    },
                    {
                      id: "net-savings-flow",
                      label: "Aporte líquido",
                      value: formatSignedMaskedBRL(
                        budget.totals.netSavingsFlowBRL,
                        isPrivate
                      ),
                      copyValue: budget.totals.netSavingsFlowBRL,
                      copyLabel: "Aporte líquido do mês",
                      icon: (
                        <PiggyBank
                          className={cn(
                            "h-3.5 w-3.5",
                            budget.totals.netSavingsFlowBRL < 0
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-teal-600 dark:text-teal-400"
                          )}
                        />
                      ),
                      valueClassName:
                        budget.totals.netSavingsFlowBRL < 0
                          ? "text-amber-700 dark:text-amber-400"
                          : budget.totals.netSavingsFlowBRL > 0
                            ? "text-emerald-700 dark:text-emerald-400"
                            : undefined,
                      subtext:
                        budget.totals.totalSavingsWithdrawalsBRL > 0 ? (
                          <>
                            Saques:{" "}
                            <CopyableValue
                              value={budget.totals.totalSavingsWithdrawalsBRL}
                              display={maskBRL(
                                budget.totals.totalSavingsWithdrawalsBRL,
                                isPrivate
                              )}
                              isPrivate={isPrivate}
                              label="Saques de caixinhas no mês"
                            />
                          </>
                        ) : budget.totals.netSavingsRatePct !== null ? (
                          `${formatPct(budget.totals.netSavingsRatePct, 1)} da líq.`
                        ) : (
                          "Aportes − Saques"
                        ),
                    },
                  ]}
                />
              );
            })()}

            <CompactKpiStrip
              columns={4}
              header={
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Banknote className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Fluxo de caixa
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-400 dark:text-slate-500">
                      {formatDatePtBR(budget.reportDate)}
                    </span>
                    {budget.totals.isMonthSettled && (
                      <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Liquidado
                      </span>
                    )}
                  </div>

                  {editingBalance ? (
                    <form
                      onSubmit={handleSaveBalance}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        inputMode="decimal"
                        autoFocus
                        value={balanceInput}
                        onChange={(e) => setBalanceInput(e.target.value)}
                        className="h-7 w-28 rounded-lg border border-brand-400 bg-white px-2 font-mono text-base sm:text-sm font-bold text-slate-900 outline-none dark:border-brand-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={savingBalance}
                        aria-label="Salvar saldo"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingBalance(false)}
                        aria-label="Cancelar edição do saldo"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <div className="inline-flex items-center gap-1.5">
                      <span className="hidden text-[11px] font-medium text-slate-500 sm:inline dark:text-slate-400">
                        Conta corrente
                      </span>
                      <div className="inline-flex items-center gap-1 rounded-lg bg-slate-50 py-0.5 pr-1 pl-2 dark:bg-slate-800">
                        <CopyableValue
                          value={budget.checkingBalance}
                          display={maskBRL(budget.checkingBalance, isPrivate)}
                          isPrivate={isPrivate}
                          label="Conta corrente"
                          className="py-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums sm:text-sm dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={startEditBalance}
                          title="Editar saldo em conta corrente"
                          aria-label="Editar saldo em conta corrente"
                          className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              }
              items={[
                {
                  id: "real-cash",
                  label: "Caixa disponível",
                  value: maskBRL(budget.totals.realAvailableCashBRL, isPrivate),
                  copyValue: budget.totals.realAvailableCashBRL,
                  icon: (
                    <Wallet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ),
                  subtext:
                    budget.totals.pendingIncomeBRL > 0 &&
                    budget.totals.pendingSavingsWithdrawalsBRL > 0 ? (
                      <>
                        +
                        <CopyableValue
                          value={budget.totals.pendingIncomeBRL}
                          display={maskBRL(
                            budget.totals.pendingIncomeBRL,
                            isPrivate
                          )}
                          isPrivate={isPrivate}
                          label="Receitas a receber"
                        />{" "}
                        · +
                        <CopyableValue
                          value={budget.totals.pendingSavingsWithdrawalsBRL}
                          display={maskBRL(
                            budget.totals.pendingSavingsWithdrawalsBRL,
                            isPrivate
                          )}
                          isPrivate={isPrivate}
                          label="Saques pendentes"
                        />{" "}
                        saq.
                      </>
                    ) : budget.totals.pendingSavingsWithdrawalsBRL > 0 ? (
                      <>
                        Incl.{" "}
                        <CopyableValue
                          value={budget.totals.pendingSavingsWithdrawalsBRL}
                          display={maskBRL(
                            budget.totals.pendingSavingsWithdrawalsBRL,
                            isPrivate
                          )}
                          isPrivate={isPrivate}
                          label="Saques pendentes"
                        />{" "}
                        saque
                      </>
                    ) : budget.totals.pendingIncomeBRL > 0 ? (
                      <>
                        A receber:{" "}
                        <CopyableValue
                          value={budget.totals.pendingIncomeBRL}
                          display={maskBRL(
                            budget.totals.pendingIncomeBRL,
                            isPrivate
                          )}
                          isPrivate={isPrivate}
                          label="Receitas a receber"
                        />
                      </>
                    ) : budget.totals.executedSavingsWithdrawalsBRL > 0 ? (
                      <>
                        Incl.{" "}
                        <CopyableValue
                          value={budget.totals.executedSavingsWithdrawalsBRL}
                          display={maskBRL(
                            budget.totals.executedSavingsWithdrawalsBRL,
                            isPrivate
                          )}
                          isPrivate={isPrivate}
                          label="Saques já executados"
                        />{" "}
                        sacado
                      </>
                    ) : (
                      "Tudo na conta"
                    ),
                },
                {
                  id: "pending-expenses",
                  label: "Falta pagar",
                  value: maskBRL(budget.totals.pendingExpensesBRL, isPrivate),
                  copyValue: budget.totals.pendingExpensesBRL,
                  icon: (
                    <Receipt className="h-3.5 w-3.5 text-rose-500 dark:text-rose-400" />
                  ),
                  valueClassName:
                    budget.totals.pendingExpensesBRL > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : undefined,
                  subtext: (
                    <>
                      Já pago:{" "}
                      <CopyableValue
                        value={budget.totals.paidExpensesBRL}
                        display={maskBRL(
                          budget.totals.paidExpensesBRL,
                          isPrivate
                        )}
                        isPrivate={isPrivate}
                        label="Despesas já pagas"
                      />
                    </>
                  ),
                },
                {
                  id: "surplus-before",
                  label: "Saldo pré-aportes",
                  value: maskBRL(
                    budget.totals.surplusBeforeInvestmentsBRL,
                    isPrivate
                  ),
                  copyValue: budget.totals.surplusBeforeInvestmentsBRL,
                  icon: (
                    <TrendingUp className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                  ),
                  valueClassName:
                    budget.totals.surplusBeforeInvestmentsBRL < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : undefined,
                  subtext:
                    budget.totals.totalSavingsWithdrawalsBRL > 0
                      ? "Inclui saque de caixinha"
                      : "Caixa após contas",
                },
                {
                  id: "final-surplus",
                  label: "Saldo projetado",
                  value: maskBRL(budget.totals.finalSurplusBRL, isPrivate),
                  copyValue: budget.totals.finalSurplusBRL,
                  icon: (
                    <Sparkles
                      className={cn(
                        "h-3.5 w-3.5",
                        budget.totals.finalSurplusBRL < 0
                          ? "text-rose-500 dark:text-rose-400"
                          : "text-emerald-600 dark:text-emerald-400"
                      )}
                    />
                  ),
                  subtext:
                    budget.totals.pendingInvestmentsBRL > 0 ? (
                      <>
                        Aportes pend.:{" "}
                        <CopyableValue
                          value={budget.totals.pendingInvestmentsBRL}
                          display={maskBRL(
                            budget.totals.pendingInvestmentsBRL,
                            isPrivate
                          )}
                          isPrivate={isPrivate}
                          label="Aportes pendentes"
                        />
                      </>
                    ) : (
                      "Saldo final em conta"
                    ),
                  highlighted: true,
                  highlightTone:
                    budget.totals.finalSurplusBRL < 0 ? "rose" : "emerald",
                  valueClassName:
                    budget.totals.finalSurplusBRL < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-700 dark:text-emerald-400",
                },
              ]}
            />
          </div>

          {/* Single-row 3-Tab Switcher */}
          <div
            role="tablist"
            aria-label="Seções do Controle do Mês"
            className="grid w-full grid-cols-3 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:inline-flex sm:w-auto dark:border-slate-800 dark:bg-slate-900"
          >
            {(
              [
                {
                  id: "EXPENSES",
                  label: "Despesas",
                  pending: budget.totals.pendingExpenseCount,
                },
                {
                  id: "INCOMES",
                  label: "Receitas",
                  pending: budget.totals.pendingIncomeCount,
                },
                {
                  id: "ALLOCATIONS",
                  label: "Aportes",
                  pending: budget.totals.pendingAllocationCount,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-4",
                  activeTab === tab.id
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                <span>{tab.label}</span>
                {tab.pending > 0 && (
                  <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                    {tab.pending}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* TAB: DESPESAS */}
          {activeTab === "EXPENSES" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {budget.regularExpenses.length >= 2 ||
                  budget.unexpectedExpenses.length >= 2
                    ? "Toque no item p/ notas · no valor p/ copiar · segure p/ ordenar."
                    : "Toque no item p/ notas · no valor p/ copiar."}
                </p>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openExpenseModal(undefined, true)}
                    className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Inesperado</span>
                    <span className="sm:hidden">Extra</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openExpenseModal(undefined, false)}
                    className="inline-flex h-8 items-center gap-1 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white shadow-xs hover:bg-brand-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Despesa
                  </button>
                </div>
              </div>

              <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <MonthlySectionHeader
                  title="Despesas do mês"
                  summary={regularExpenseSummary}
                  settledLabel="Tudo pago"
                  tone="expense"
                  isPrivate={isPrivate}
                />

                {budget.regularExpenses.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                    Nenhuma despesa cadastrada neste mês.
                  </div>
                ) : (
                  <SortableReorderList
                    contextId="monthly-regular-expenses"
                    items={budget.regularExpenses}
                    layout="list"
                    disabled={anyModalOpen || loadingMonth}
                    containerClassName="divide-y divide-slate-100 dark:divide-slate-800"
                    overlayClassName="rounded-xl bg-white dark:bg-slate-900"
                    onReorder={(activeId, overId) =>
                      void handleReorderSection("REGULAR_EXPENSES", activeId, overId)
                    }
                    renderItem={(exp, dragState) =>
                      renderExpenseRow(exp, dragState)
                    }
                  />
                )}
              </section>

              {budget.unexpectedExpenses.length > 0 && (
                <section className="overflow-hidden rounded-2xl border border-amber-200/80 bg-white shadow-2xs dark:border-amber-900/50 dark:bg-slate-900">
                  <MonthlySectionHeader
                    title="Outros / Inesperados"
                    summary={unexpectedExpenseSummary}
                    settledLabel="Tudo pago"
                    tone="unexpected"
                    isPrivate={isPrivate}
                  />
                  <SortableReorderList
                    contextId="monthly-unexpected-expenses"
                    items={budget.unexpectedExpenses}
                    layout="list"
                    disabled={anyModalOpen || loadingMonth}
                    containerClassName="divide-y divide-slate-100 dark:divide-slate-800"
                    overlayClassName="rounded-xl bg-white dark:bg-slate-900"
                    onReorder={(activeId, overId) =>
                      void handleReorderSection("UNEXPECTED_EXPENSES", activeId, overId)
                    }
                    renderItem={(exp, dragState) =>
                      renderExpenseRow(exp, dragState)
                    }
                  />
                </section>
              )}
            </div>
          )}

          {/* TAB: RECEITAS */}
          {activeTab === "INCOMES" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {budget.incomes.length >= 2
                    ? "Toque no item p/ notas · no valor p/ copiar · segure p/ ordenar."
                    : "Toque no item p/ notas · no valor p/ copiar."}
                </p>
                <button
                  type="button"
                  onClick={() => openIncomeModal()}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white shadow-xs hover:bg-brand-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Receita
                </button>
              </div>

              <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <MonthlySectionHeader
                  title="Receitas do mês"
                  summary={incomeSummary}
                  settledLabel="Tudo recebido"
                  tone="income"
                  isPrivate={isPrivate}
                />

                {budget.incomes.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                    Nenhuma receita cadastrada neste mês.
                  </div>
                ) : (
                  <SortableReorderList
                    contextId="monthly-incomes"
                    items={budget.incomes}
                    layout="list"
                    disabled={anyModalOpen || loadingMonth}
                    containerClassName="divide-y divide-slate-100 dark:divide-slate-800"
                    overlayClassName="rounded-xl bg-white dark:bg-slate-900"
                    onReorder={(activeId, overId) =>
                      void handleReorderSection("INCOMES", activeId, overId)
                    }
                    renderItem={(inc, dragState) =>
                      renderIncomeRow(inc, dragState)
                    }
                  />
                )}
              </section>
            </div>
          )}

          {/* TAB: APORTES E SAQUES */}
          {activeTab === "ALLOCATIONS" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {budget.depositAllocations.length >= 2 ||
                  budget.withdrawalAllocations.length >= 2
                    ? "Toque no item p/ notas · no valor p/ copiar · segure p/ ordenar."
                    : "Toque no item p/ notas · no valor p/ copiar."}
                </p>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      openAllocModal(undefined, "SAVINGS_WITHDRAWAL")
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5 text-amber-600" />
                    Saque
                  </button>
                  <button
                    type="button"
                    onClick={() => openAllocModal(undefined, "SAVINGS_DEPOSIT")}
                    className="inline-flex h-8 items-center gap-1 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white shadow-xs hover:bg-brand-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Aporte
                  </button>
                </div>
              </div>

              {/* Aportes planejados */}
              <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <MonthlySectionHeader
                  title="Objetivos e Investimentos"
                  summary={depositAllocSummary}
                  settledLabel="Tudo concluído"
                  tone="deposit"
                  isPrivate={isPrivate}
                >
                  {budget.depositAllocations.length > 0 && (
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <div className="rounded-xl border border-teal-200/70 bg-teal-50/50 px-2.5 py-2 dark:border-teal-900/50 dark:bg-teal-950/25">
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex min-w-0 items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                            <PiggyBank className="h-3 w-3 shrink-0" />
                            <span className="truncate">Caixinhas</span>
                          </span>
                          <span className="shrink-0 font-mono text-[10px] font-semibold text-teal-700/70 tabular-nums dark:text-teal-300/70">
                            ({depositBreakdown.savings.totalCount})
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                          <CopyableValue
                            value={depositBreakdown.savings.totalBRL}
                            display={maskBRL(
                              depositBreakdown.savings.totalBRL,
                              isPrivate
                            )}
                            isPrivate={isPrivate}
                            label="Aportes em Caixinhas"
                          />
                        </p>
                        <p
                          className={cn(
                            "mt-0.5 truncate font-mono text-[10px] tabular-nums",
                            depositBreakdown.savings.totalCount > 0 &&
                              depositBreakdown.savings.openCount === 0
                              ? "font-medium text-emerald-700 dark:text-emerald-400"
                              : "text-slate-500 dark:text-slate-400"
                          )}
                        >
                          {depositBreakdown.savings.totalCount === 0 ? (
                            "Sem aportes"
                          ) : depositBreakdown.savings.openCount > 0 ? (
                            <>
                              Aberto{" "}
                              <CopyableValue
                                value={depositBreakdown.savings.openBRL}
                                display={maskBRL(
                                  depositBreakdown.savings.openBRL,
                                  isPrivate
                                )}
                                isPrivate={isPrivate}
                                label="Aportes em aberto nas Caixinhas"
                              />
                            </>
                          ) : (
                            "Tudo concluído"
                          )}
                        </p>
                      </div>

                      <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-2.5 py-2 dark:border-emerald-900/50 dark:bg-emerald-950/25">
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex min-w-0 items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <Compass className="h-3 w-3 shrink-0" />
                            <span className="truncate">Longo prazo</span>
                          </span>
                          <span className="shrink-0 font-mono text-[10px] font-semibold text-emerald-700/70 tabular-nums dark:text-emerald-300/70">
                            ({depositBreakdown.longTerm.totalCount})
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                          <CopyableValue
                            value={depositBreakdown.longTerm.totalBRL}
                            display={maskBRL(
                              depositBreakdown.longTerm.totalBRL,
                              isPrivate
                            )}
                            isPrivate={isPrivate}
                            label="Aportes em Longo prazo"
                          />
                        </p>
                        <p
                          className={cn(
                            "mt-0.5 truncate font-mono text-[10px] tabular-nums",
                            depositBreakdown.longTerm.totalCount > 0 &&
                              depositBreakdown.longTerm.openCount === 0
                              ? "font-medium text-emerald-700 dark:text-emerald-400"
                              : "text-slate-500 dark:text-slate-400"
                          )}
                        >
                          {depositBreakdown.longTerm.totalCount === 0 ? (
                            "Sem aportes"
                          ) : depositBreakdown.longTerm.openCount > 0 ? (
                            <>
                              Aberto{" "}
                              <CopyableValue
                                value={depositBreakdown.longTerm.openBRL}
                                display={maskBRL(
                                  depositBreakdown.longTerm.openBRL,
                                  isPrivate
                                )}
                                isPrivate={isPrivate}
                                label="Aportes em aberto no Longo prazo"
                              />
                            </>
                          ) : (
                            "Tudo concluído"
                          )}
                        </p>
                      </div>
                    </div>
                  )}
                </MonthlySectionHeader>

                {budget.depositAllocations.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                    Nenhum aporte planejado neste mês.
                  </div>
                ) : (
                  <SortableReorderList
                    contextId="monthly-deposit-allocations"
                    items={budget.depositAllocations}
                    layout="list"
                    disabled={anyModalOpen || loadingMonth}
                    containerClassName="divide-y divide-slate-100 dark:divide-slate-800"
                    overlayClassName="rounded-xl bg-white dark:bg-slate-900"
                    onReorder={(activeId, overId) =>
                      void handleReorderSection("DEPOSIT_ALLOCATIONS", activeId, overId)
                    }
                    renderItem={(item, dragState) =>
                      renderDepositAllocRow(item, dragState)
                    }
                  />
                )}
              </section>

              {/* Resgates planejados (Para sacar de objetivos) */}
              <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <MonthlySectionHeader
                  title="Para sacar de objetivos"
                  summary={withdrawalAllocSummary}
                  settledLabel="Tudo sacado"
                  tone="withdrawal"
                  isPrivate={isPrivate}
                />

                {budget.withdrawalAllocations.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                    Nenhum saque de caixinhas planejado neste mês.
                  </div>
                ) : (
                  <SortableReorderList
                    contextId="monthly-withdrawal-allocations"
                    items={budget.withdrawalAllocations}
                    layout="list"
                    disabled={anyModalOpen || loadingMonth}
                    containerClassName="divide-y divide-slate-100 dark:divide-slate-800"
                    overlayClassName="rounded-xl bg-white dark:bg-slate-900"
                    onReorder={(activeId, overId) =>
                      void handleReorderSection(
                        "WITHDRAWAL_ALLOCATIONS",
                        activeId,
                        overId
                      )
                    }
                    renderItem={(item, dragState) =>
                      renderWithdrawalAllocRow(item, dragState)
                    }
                  />
                )}
              </section>
            </div>
          )}
        </>
      )}

      {/* MODAL: INCOME */}
      <Modal
        open={incomeModalOpen}
        onClose={() => setIncomeModalOpen(false)}
        title={editingIncome ? "Editar receita" : "Nova receita"}
        size="md"
        mobileVariant="sheet"
        preventClose={savingIncome}
      >
            <form onSubmit={handleSaveIncome} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Descrição
                </label>
                <input
                  type="text"
                  required
                  value={incName}
                  onChange={(e) => setIncName(e.target.value)}
                  placeholder="Ex.: Remuneração meio mês, Reembolso"
                  className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Valor (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={incAmount}
                  onChange={(e) => setIncAmount(e.target.value)}
                  placeholder="0,00"
                  className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 font-mono text-base sm:text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200/80 px-3 py-2.5 text-xs font-medium text-slate-700 dark:border-slate-800 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={incRecurring}
                  onChange={(e) => setIncRecurring(e.target.checked)}
                  className="h-4 w-4 rounded accent-brand-600"
                />
                <span>Recorrente (clonar para os próximos meses)</span>
              </label>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Nota (opcional)
                </label>
                <textarea
                  rows={2}
                  maxLength={MONTHLY_ITEM_NOTES_MAX_LENGTH}
                  value={incNotes}
                  onChange={(e) => setIncNotes(e.target.value)}
                  placeholder="Ex.: Dia previsto de pagamento, conta de destino ou detalhes importantes"
                  className="w-full min-w-0 resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                {incRecurring && (
                  <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                    Será copiada automaticamente ao clonar itens recorrentes para um novo mês.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {editingIncome &&
                !editingIncome.isReceived &&
                !editingIncome.id.startsWith("off_") ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = editingIncome;
                      setIncomeModalOpen(false);
                      openMoveIncome(target);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100/70 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-950/60"
                  >
                    <CalendarArrowUp className="h-3.5 w-3.5" />
                    Mover p/ futuro
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIncomeModalOpen(false)}
                    className="h-9 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingIncome}
                    className="h-9 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    {savingIncome ? "Salvando..." : "Salvar"}
                  </button>
                </div>
              </div>
            </form>
      </Modal>

      {/* MODAL: EXPENSE */}
      <Modal
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        title={editingExpense ? "Editar despesa" : "Nova despesa"}
        size="md"
        mobileVariant="sheet"
        preventClose={savingExpense}
      >
            <form onSubmit={handleSaveExpense} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Descrição
                </label>
                <input
                  type="text"
                  required
                  value={expName}
                  onChange={(e) => setExpName(e.target.value)}
                  placeholder="Ex.: Aluguel, Cartão de Crédito, DARF"
                  className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Categoria
                  </label>
                  <select
                    value={expCategory}
                    onChange={(e) =>
                      setExpCategory(e.target.value as MonthlyExpenseCategoryKey)
                    }
                    className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {(
                      Object.keys(
                        MONTHLY_EXPENSE_CATEGORY_LABELS
                      ) as MonthlyExpenseCategoryKey[]
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {MONTHLY_EXPENSE_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Valor (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="0,00"
                    className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 font-mono text-base sm:text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200/80 px-3 py-2.5 text-xs font-medium text-slate-700 dark:border-slate-800 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={expUnexpected}
                  onChange={(e) => {
                    setExpUnexpected(e.target.checked);
                    if (e.target.checked) setExpRecurring(false);
                  }}
                  className="h-4 w-4 rounded accent-amber-600"
                />
                <span>Outros / Inesperados (gasto extra pontual do mês)</span>
              </label>
              {!expUnexpected && (
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200/80 px-3 py-2.5 text-xs font-medium text-slate-700 dark:border-slate-800 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={expRecurring}
                    onChange={(e) => setExpRecurring(e.target.checked)}
                    className="h-4 w-4 rounded accent-brand-600"
                  />
                  <span>Recorrente (clonar para os próximos meses)</span>
                </label>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Nota (opcional)
                </label>
                <textarea
                  rows={2}
                  maxLength={MONTHLY_ITEM_NOTES_MAX_LENGTH}
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  placeholder="Ex.: Dia do vencimento, chave Pix, parcelas restantes ou reajuste anual"
                  className="w-full min-w-0 resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                {!expUnexpected && expRecurring && (
                  <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                    Será copiada automaticamente ao clonar itens recorrentes para um novo mês.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {editingExpense &&
                !editingExpense.isPaid &&
                !editingExpense.id.startsWith("off_") ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = editingExpense;
                      setExpenseModalOpen(false);
                      openMoveExpense(target);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100/70 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-950/60"
                  >
                    <CalendarArrowUp className="h-3.5 w-3.5" />
                    Mover p/ futuro
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setExpenseModalOpen(false)}
                    className="h-9 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingExpense}
                    className="h-9 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    {savingExpense ? "Salvando..." : "Salvar"}
                  </button>
                </div>
              </div>
            </form>
      </Modal>

      {/* MODAL: ALLOCATION */}
      <Modal
        open={allocModalOpen}
        onClose={() => setAllocModalOpen(false)}
        title={editingAlloc ? "Editar aporte / saque" : "Novo aporte / saque"}
        size="md"
        mobileVariant="sheet"
        preventClose={savingAlloc}
      >
            <form onSubmit={handleSaveAlloc} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Tipo
                </label>
                <select
                  value={allocKind}
                  onChange={(e) => {
                    const nextKind = e.target.value as MonthlyAllocationKindKey;
                    setAllocKind(nextKind);
                    if (nextKind === "LONG_TERM_DEPOSIT") {
                      setAllocGoalId("");
                      if (!allocName.trim()) setAllocName("Longo prazo");
                    } else if (nextKind === "SAVINGS_WITHDRAWAL") {
                      setAllocRecurring(false);
                    }
                  }}
                  className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {(
                    Object.keys(
                      MONTHLY_ALLOCATION_KIND_LABELS
                    ) as MonthlyAllocationKindKey[]
                  ).map((k) => (
                    <option key={k} value={k}>
                      {MONTHLY_ALLOCATION_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              {allocKind !== "LONG_TERM_DEPOSIT" && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Caixinha vinculada
                  </label>
                  <select
                    value={allocGoalId}
                    onChange={(e) => {
                      setAllocGoalId(e.target.value);
                      const chosen = data.activeSavingsGoals.find(
                        (g) => g.id === e.target.value
                      );
                      if (chosen) setAllocName(chosen.name);
                    }}
                    className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="">Sem vínculo (definir depois)</option>
                    {data.activeSavingsGoals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Descrição
                  </label>
                  <input
                    type="text"
                    required
                    value={allocName}
                    onChange={(e) => setAllocName(e.target.value)}
                    placeholder="Ex.: Longo prazo"
                    className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Valor (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={allocAmount}
                    onChange={(e) => setAllocAmount(e.target.value)}
                    placeholder="500,00"
                    className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 font-mono text-base sm:text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200/80 px-3 py-2.5 text-xs font-medium text-slate-700 dark:border-slate-800 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={allocRecurring}
                  onChange={(e) => setAllocRecurring(e.target.checked)}
                  className="h-4 w-4 rounded accent-brand-600"
                />
                <span>Recorrente (clonar para os próximos meses)</span>
              </label>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Nota (opcional)
                </label>
                <textarea
                  rows={2}
                  maxLength={MONTHLY_ITEM_NOTES_MAX_LENGTH}
                  value={allocNotes}
                  onChange={(e) => setAllocNotes(e.target.value)}
                  placeholder="Ex.: Corretora, regra do aporte mensal ou motivo do resgate"
                  className="w-full min-w-0 resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                {allocRecurring && (
                  <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                    Será copiada automaticamente ao clonar itens recorrentes para um novo mês.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {editingAlloc &&
                !editingAlloc.isExecuted &&
                !editingAlloc.linkedMovementId &&
                !editingAlloc.id.startsWith("off_") ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = editingAlloc;
                      setAllocModalOpen(false);
                      openMoveAllocation(target);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100/70 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-950/60"
                  >
                    <CalendarArrowUp className="h-3.5 w-3.5" />
                    Mover p/ futuro
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAllocModalOpen(false)}
                    className="h-9 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingAlloc}
                    className="h-9 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    {savingAlloc ? "Salvando..." : "Salvar"}
                  </button>
                </div>
              </div>
            </form>
      </Modal>

      {/* MODAL: ASSISTED 1-CLICK EXECUTE TO CAIXINHAS */}
      <Modal
        open={Boolean(executeAlloc)}
        onClose={() => setExecuteAlloc(null)}
        title={
          executeAlloc?.kind === "SAVINGS_WITHDRAWAL"
            ? "Lançar saque na Caixinha"
            : "Lançar aporte na Caixinha"
        }
        icon={<PiggyBank className="h-4 w-4 text-teal-600 dark:text-teal-400" />}
        size="md"
        mobileVariant="sheet"
        preventClose={executingAlloc}
      >
        {executeAlloc && (
            <form
              onSubmit={handleConfirmExecuteToSavings}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Caixinha
                </label>
                <select
                  required
                  value={execGoalId}
                  onChange={(e) => setExecGoalId(e.target.value)}
                  className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="">Selecione...</option>
                  {data.activeSavingsGoals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Produto / título
                  </label>
                  <button
                    type="button"
                    onClick={() => setQuickVehicleOpen((v) => !v)}
                    className="text-[11px] font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    + Novo produto
                  </button>
                </div>

                {quickVehicleOpen && (
                  <div className="mb-2 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={quickVehicleName}
                      onChange={(e) => setQuickVehicleName(e.target.value)}
                      placeholder="Ex.: Tesouro Selic 2031"
                      className="h-9 min-w-0 flex-1 rounded-xl border border-teal-300 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none dark:border-teal-800 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleQuickCreateVehicleInExec}
                      disabled={savingQuickVehicle}
                      className="inline-flex h-9 items-center gap-1 rounded-xl bg-teal-600 px-3 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      Criar
                    </button>
                  </div>
                )}

                <select
                  required
                  value={execVehicleId}
                  onChange={(e) => setExecVehicleId(e.target.value)}
                  className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="">Selecione...</option>
                  {data.activeSavingsVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-2.5">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Valor (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={execAmount}
                    onChange={(e) => setExecAmount(e.target.value)}
                    className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 font-mono text-base sm:text-sm text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Data
                  </label>
                  <input
                    type="date"
                    required
                    value={execDate}
                    onChange={(e) => setExecDate(e.target.value)}
                    className="h-10 w-full min-w-0 max-w-full appearance-none rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Observações (opcional)
                </label>
                <input
                  type="text"
                  value={execNotes}
                  onChange={(e) => setExecNotes(e.target.value)}
                  placeholder={`Via Controle de ${selectedLabelShort}`}
                  className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              {budget &&
                (() => {
                  const parsedExec = parseBrDecimal(execAmount);
                  const effectiveAmount =
                    Number.isFinite(parsedExec) && parsedExec > 0
                      ? parsedExec
                      : executeAlloc.amount;
                  const previewDelta = computeCheckingBalanceDelta({
                    kind: executeAlloc.kind,
                    amount: effectiveAmount,
                    wasCompleted: executeAlloc.isExecuted,
                    nextCompleted: true,
                  });
                  if (previewDelta === 0) return null;
                  const nextBalance = roundMoney(
                    budget.checkingBalance + previewDelta
                  );
                  return (
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                      <label className="flex cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={execAdjustBalance}
                          onChange={(e) =>
                            setExecAdjustBalance(e.target.checked)
                          }
                          className="mt-0.5 h-4 w-4 shrink-0 rounded accent-teal-600"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                              Ajustar dinheiro atual
                            </span>
                            <span
                              className={cn(
                                "shrink-0 font-mono text-xs font-bold tabular-nums",
                                previewDelta > 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              )}
                            >
                              {formatSignedMaskedBRL(previewDelta, isPrivate)}
                            </span>
                          </div>
                          {execAdjustBalance ? (
                            <p className="mt-1 flex flex-wrap items-center gap-1 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                              <span>
                                Conta:{" "}
                                {maskBRL(budget.checkingBalance, isPrivate)}
                              </span>
                              <ArrowRight className="h-3 w-3 shrink-0" />
                              <strong
                                className={cn(
                                  "font-semibold",
                                  nextBalance < 0
                                    ? "text-rose-600 dark:text-rose-400"
                                    : "text-slate-800 dark:text-slate-200"
                                )}
                              >
                                {maskBRL(nextBalance, isPrivate)}
                              </strong>
                            </p>
                          ) : (
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              O saldo da conta corrente não será alterado.
                            </p>
                          )}
                        </div>
                      </label>
                    </div>
                  );
                })()}

              <div className="space-y-2 pt-2">
                <button
                  type="submit"
                  disabled={executingAlloc || !execGoalId || !execVehicleId}
                  className="h-10 w-full rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {executingAlloc
                    ? "Lançando..."
                    : "Confirmar e lançar na Caixinha"}
                </button>
                <button
                  type="button"
                  onClick={handleMarkOnlyExecuted}
                  disabled={executingAlloc}
                  className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {execAdjustBalance
                    ? "Apenas marcar no mês (e ajustar saldo)"
                    : "Apenas marcar como executado no mês"}
                </button>
              </div>
            </form>
        )}
      </Modal>

      {/* MODAL: CONFIRM CHECKING BALANCE ADJUSTMENT */}
      <Modal
        open={Boolean(pendingBalanceConfirm && budget && balanceConfirmPreview)}
        onClose={() => setPendingBalanceConfirm(null)}
        title={
          pendingBalanceConfirm?.nextCompleted
            ? "Ajustar dinheiro atual?"
            : "Reverter ajuste no saldo?"
        }
        icon={
          <Banknote className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        }
        size="md"
        mobileVariant="sheet"
        preventClose={confirmingBalanceAction}
      >
        {pendingBalanceConfirm && budget && balanceConfirmPreview && (
          <>
            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="min-w-0">
                <span className="inline-block rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {getBalanceConfirmKindLabel(pendingBalanceConfirm.kind)}
                </span>
                <p className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {pendingBalanceConfirm.name}
                </p>
              </div>
              <span
                className={cn(
                  "shrink-0 font-mono text-sm font-bold tabular-nums",
                  balanceConfirmPreview.isAddition
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                )}
              >
                {formatSignedMaskedBRL(balanceConfirmPreview.delta, isPrivate)}
              </span>
            </div>

            <div className="mt-3 space-y-2 rounded-xl border border-slate-200/80 bg-white px-3.5 py-3 text-xs dark:border-slate-800 dark:bg-slate-900/60">
              <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                <span>Dinheiro atual (conta corrente)</span>
                <span className="font-mono font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                  {maskBRL(budget.checkingBalance, isPrivate)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                <span>
                  {getBalanceDeltaDirectionLabel(
                    balanceConfirmPreview.delta,
                    pendingBalanceConfirm.nextCompleted
                  )}
                </span>
                <span
                  className={cn(
                    "font-mono font-semibold tabular-nums",
                    balanceConfirmPreview.isAddition
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {formatSignedMaskedBRL(balanceConfirmPreview.delta, isPrivate)}
                </span>
              </div>
              <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    Novo saldo estimado
                  </span>
                  <span
                    className={cn(
                      "font-mono text-sm font-bold tabular-nums",
                      balanceConfirmPreview.nextBalance < 0
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-700 dark:text-emerald-400"
                    )}
                  >
                    {maskBRL(balanceConfirmPreview.nextBalance, isPrivate)}
                  </span>
                </div>
              </div>
            </div>

            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              {pendingBalanceConfirm.nextCompleted
                ? "Confirma o ajuste automático do dinheiro atual (conta corrente) ao concluir este lançamento?"
                : "Deseja também reverter este valor no dinheiro atual (conta corrente) ao desmarcar?"}
            </p>

            <div className="mt-4 space-y-2">
              <button
                type="button"
                disabled={confirmingBalanceAction}
                onClick={() =>
                  void submitBalanceConfirmAction(pendingBalanceConfirm, true)
                }
                className="h-10 w-full rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {confirmingBalanceAction
                  ? "Atualizando..."
                  : "Confirmar e ajustar dinheiro atual"}
              </button>
              <button
                type="button"
                disabled={confirmingBalanceAction}
                onClick={() =>
                  void submitBalanceConfirmAction(pendingBalanceConfirm, false)
                }
                className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {getSkipAdjustButtonLabel(pendingBalanceConfirm)}
              </button>
              <button
                type="button"
                disabled={confirmingBalanceAction}
                onClick={() => setPendingBalanceConfirm(null)}
                className="h-8 w-full rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-700 disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Cancelar
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* MODAL: MOVE OPEN ITEM TO FUTURE MONTH */}
      <Modal
        open={Boolean(moveItem && budget && selectedFutureOption)}
        onClose={() => {
          setMoveItem(null);
          setMoveCreateStep(false);
          setMoveError(null);
        }}
        title={
          moveCreateStep && selectedFutureOption
            ? `Criar ${selectedFutureOption.labelShort}?`
            : "Mover para mês futuro"
        }
        icon={
          moveCreateStep ? (
            <CalendarPlus className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          ) : (
            <CalendarArrowUp className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          )
        }
        size="md"
        mobileVariant="sheet"
        preventClose={movingItem}
      >
        {moveItem && budget && selectedFutureOption && (
          <div className="space-y-3.5">
            {/* Item Summary Card */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-block rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {moveItem.kindLabel}
                  </span>
                  <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                    De {selectedLabelShort}
                  </span>
                </div>
                <p className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {moveItem.name}
                </p>
              </div>
              <span
                className={cn(
                  "shrink-0 font-mono text-sm font-bold tabular-nums",
                  moveItem.isInflow
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-slate-900 dark:text-slate-100"
                )}
              >
                {maskBRL(moveItem.amount, isPrivate)}
              </span>
            </div>

            {moveError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 dark:border-rose-900/80 dark:bg-rose-950/40 dark:text-rose-300">
                {moveError}
              </div>
            )}

            {!moveCreateStep ? (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Mês de destino
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={movingItem || selectedFutureIndex <= 0}
                      onClick={() => {
                        const prevOpt =
                          futureMonthOptions[selectedFutureIndex - 1];
                        if (prevOpt) {
                          setMoveTargetYear(prevOpt.year);
                          setMoveTargetMonth(prevOpt.month);
                          setMoveError(null);
                        }
                      }}
                      aria-label="Mês futuro anterior"
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>

                    <select
                      aria-label="Mês de destino"
                      value={`${selectedFutureOption.year}-${selectedFutureOption.month}`}
                      onChange={(e) => {
                        const [y, m] = e.target.value.split("-").map(Number);
                        if (Number.isInteger(y) && Number.isInteger(m)) {
                          setMoveTargetYear(y);
                          setMoveTargetMonth(m);
                          setMoveError(null);
                        }
                      }}
                      className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm font-semibold text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {futureMonthOptions.map((opt) => (
                        <option
                          key={`${opt.year}-${opt.month}`}
                          value={`${opt.year}-${opt.month}`}
                        >
                          {opt.labelShort}{" "}
                          {opt.existingBudgetId
                            ? "· Já existe"
                            : "· Ainda não existe"}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={
                        movingItem ||
                        selectedFutureIndex < 0 ||
                        selectedFutureIndex >= futureMonthOptions.length - 1
                      }
                      onClick={() => {
                        const nextOpt =
                          futureMonthOptions[selectedFutureIndex + 1];
                        if (nextOpt) {
                          setMoveTargetYear(nextOpt.year);
                          setMoveTargetMonth(nextOpt.month);
                          setMoveError(null);
                        }
                      }}
                      aria-label="Próximo mês futuro"
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {selectedFutureOption.existingBudgetId ? (
                  <p className="rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-3 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                    <strong>{selectedFutureOption.labelLong}</strong> já existe
                    no seu Controle do Mês. Este lançamento será removido de{" "}
                    {selectedLabelShort} e movido para lá em aberto.
                  </p>
                ) : (
                  <p className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <strong>{selectedFutureOption.labelLong}</strong> ainda não
                    existe no seu Controle do Mês. No próximo passo você poderá
                    confirmar se deseja criá-lo.
                  </p>
                )}

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={movingItem}
                    onClick={handleMovePrimaryAction}
                    className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    {movingItem ? (
                      "Movendo..."
                    ) : selectedFutureOption.existingBudgetId ? (
                      <>
                        <span>Mover para {selectedFutureOption.labelShort}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        <span>
                          Continuar para {selectedFutureOption.labelShort}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={movingItem}
                    onClick={() => {
                      setMoveItem(null);
                      setMoveCreateStep(false);
                      setMoveError(null);
                    }}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Cancelar
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-3 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  <p className="font-semibold">
                    {selectedFutureOption.labelLong} ainda não existe no seu
                    Controle do Mês.
                  </p>
                  <p className="mt-1 text-amber-900/90 dark:text-amber-200/90">
                    Deseja criar{" "}
                    <strong>{selectedFutureOption.labelShort}</strong> agora
                    para receber &ldquo;{moveItem.name}&rdquo;?
                  </p>
                </div>

                {data.availableMonths.length > 0 && (
                  <div className="space-y-2">
                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs transition",
                        moveCreateMode === "CLONE"
                          ? "border-brand-400 bg-brand-50/50 dark:border-brand-700 dark:bg-brand-950/30"
                          : "border-slate-200/80 dark:border-slate-800"
                      )}
                    >
                      <input
                        type="radio"
                        name="moveCreateMode"
                        checked={moveCreateMode === "CLONE"}
                        onChange={() => setMoveCreateMode("CLONE")}
                        className="mt-0.5 h-4 w-4 accent-brand-600"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          Criar clonando itens recorrentes
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Copia suas receitas, despesas e aportes recorrentes
                          (sem extras nem duplicar este item) e move o
                          lançamento para {selectedFutureOption.labelShort}.
                        </p>
                        {moveCreateMode === "CLONE" &&
                          data.availableMonths.length > 1 && (
                            <select
                              aria-label="Mês de origem para clonagem"
                              value={
                                moveCloneSourceId ||
                                budget.id ||
                                data.availableMonths[0].id
                              }
                              onChange={(e) =>
                                setMoveCloneSourceId(e.target.value)
                              }
                              className="mt-2 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-base sm:text-xs font-semibold text-slate-700 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              {data.availableMonths.map((m) => (
                                <option key={m.id} value={m.id}>
                                  Clonar recorrentes de {m.labelShort}
                                </option>
                              ))}
                            </select>
                          )}
                      </div>
                    </label>

                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs transition",
                        moveCreateMode === "BLANK"
                          ? "border-brand-400 bg-brand-50/50 dark:border-brand-700 dark:bg-brand-950/30"
                          : "border-slate-200/80 dark:border-slate-800"
                      )}
                    >
                      <input
                        type="radio"
                        name="moveCreateMode"
                        checked={moveCreateMode === "BLANK"}
                        onChange={() => setMoveCreateMode("BLANK")}
                        className="mt-0.5 h-4 w-4 accent-brand-600"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          Criar mês em branco
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Cria {selectedFutureOption.labelShort} vazio e move
                          apenas este lançamento para lá.
                        </p>
                      </div>
                    </label>
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={movingItem}
                    onClick={handleConfirmCreateAndMove}
                    className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" />
                    <span>
                      {movingItem
                        ? "Criando e movendo..."
                        : `Sim, criar ${selectedFutureOption.labelShort} e mover`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={movingItem}
                    onClick={() => {
                      setMoveCreateStep(false);
                      setMoveError(null);
                    }}
                    className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    disabled={movingItem}
                    onClick={() => {
                      setMoveItem(null);
                      setMoveCreateStep(false);
                      setMoveError(null);
                    }}
                    className="h-8 w-full rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-700 disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    Cancelar
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDeleteItem)}
        onClose={() => setConfirmDeleteItem(null)}
        onConfirm={() => {
          if (confirmDeleteItem) {
            void executeDeleteMonthlyItem(confirmDeleteItem);
          }
        }}
        title={
          confirmDeleteItem?.kind === "income"
            ? "Excluir receita?"
            : confirmDeleteItem?.kind === "expense"
              ? "Excluir despesa?"
              : "Excluir item do plano?"
        }
        description={
          confirmDeleteItem
            ? confirmDeleteItem.kind === "income"
              ? `Excluir a receita "${confirmDeleteItem.name}"?`
              : confirmDeleteItem.kind === "expense"
                ? `Excluir a despesa "${confirmDeleteItem.name}"?`
                : `Excluir "${confirmDeleteItem.name}" do plano do mês?`
            : ""
        }
        confirmLabel="Excluir"
        tone="danger"
        loading={deletingMonthlyItem}
      />
    </div>
  );
}
