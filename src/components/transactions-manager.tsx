"use client";

import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import {
  ALL_ASSET_CLASSES,
  ASSET_CLASS_LABELS,
  type AssetClassKey,
  type CurrencyCode,
  FIXED_INCOME_INDEX_LABELS,
  type FixedIncomeIndexKey,
  type TransactionTypeKey,
  isFixedIncomeClass,
} from "@/lib/domain/types";
import { getTodayLocalDateISO } from "@/lib/formatters";
import { useNetworkStatus } from "@/components/network-status-provider";
import { CopyableValue } from "@/components/copyable-value";
import { usePrivacy } from "@/components/privacy-provider";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast-provider";
import { generateOfflineId } from "@/lib/offline/outbox";
import {
  getFriendlyNetworkErrorMessage,
  isNetworkUnavailableError,
  resilientFetch,
} from "@/lib/offline/resilient-fetch";
import { maskCurrency, maskQty } from "@/lib/privacy";
import { emitAuditHistoryChanged } from "@/lib/undo-history-bus";
import { cn } from "@/lib/utils";

const INITIAL_VISIBLE_COUNT = 50;

export interface TransactionRow {
  id: string;
  assetId: string;
  date: string;
  type: TransactionTypeKey;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  fixedIncomeRate?: number | null;
  notes: string | null;
  asset: {
    id: string;
    ticker: string;
    assetClass: AssetClassKey;
    currency: CurrencyCode;
    sector: string;
    fixedIncomeIndex?: FixedIncomeIndexKey | null;
    fixedIncomeRate?: number | null;
  };
}

export interface SimpleAssetOption {
  id: string;
  ticker: string;
  assetClass: AssetClassKey;
  currency: CurrencyCode;
  fixedIncomeIndex?: FixedIncomeIndexKey | null;
  fixedIncomeRate?: number | null;
}

interface TransactionsManagerProps {
  initialTransactions: TransactionRow[];
  initialTotalCount?: number;
  initialHasMore?: boolean;
  initialNextCursor?: string | null;
  assets: SimpleAssetOption[];
  openNewByDefault?: boolean;
  pendingLongTermCount?: number;
}

interface TxFormState {
  id?: string;
  assetId: string;
  date: string;
  type: TransactionTypeKey;
  quantity: string;
  unitPrice: string;
  totalAmount: string;
  fixedIncomeRate: string;
  notes: string;
}

interface PaginatedOverrideState {
  base: TransactionRow[];
  value: TransactionRow[];
  hasMore: boolean;
  nextCursor: string | null;
  totalCount: number | null;
}

export function TransactionsManager({
  initialTransactions,
  initialTotalCount,
  initialHasMore = false,
  initialNextCursor = null,
  assets,
  openNewByDefault = false,
  pendingLongTermCount = 0,
}: TransactionsManagerProps) {
  const router = useRouter();
  const [, startRefreshTransition] = useTransition();
  const { isPrivate } = usePrivacy();
  const { isOffline, enqueueOfflineMutation } = useNetworkStatus();
  const [overrideTransactions, setOverrideTransactions] =
    useState<PaginatedOverrideState | null>(null);

  const isOverrideActive =
    overrideTransactions !== null &&
    overrideTransactions.base === initialTransactions;
  const transactions = isOverrideActive
    ? overrideTransactions.value
    : initialTransactions;
  const hasMoreServer = isOverrideActive
    ? overrideTransactions.hasMore
    : initialHasMore;
  const nextCursorServer = isOverrideActive
    ? overrideTransactions.nextCursor
    : initialNextCursor;
  const totalCount =
    isOverrideActive && overrideTransactions.totalCount !== null
      ? overrideTransactions.totalCount
      : (initialTotalCount ?? transactions.length);

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TransactionTypeKey | "ALL">(
    "ALL"
  );
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);
  const [expandedTxId, setExpandedTxId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [serverFilterState, setServerFilterState] = useState<{
    key: string;
    items: TransactionRow[];
    hasMore: boolean;
    nextCursor: string | null;
  } | null>(null);
  const [searchingServer, setSearchingServer] = useState(false);

  const hasActiveFilter = query.trim().length > 0 || typeFilter !== "ALL";
  const shouldUseServerFilter =
    hasActiveFilter && initialHasMore && !isOffline;
  const activeFilterKey = `${typeFilter}::${query.trim().toLowerCase()}`;

  useEffect(() => {
    if (!shouldUseServerFilter) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearchingServer(true);
      const params = new URLSearchParams({
        limit: String(INITIAL_VISIBLE_COUNT),
      });
      if (typeFilter !== "ALL") {
        params.set("type", typeFilter);
      }
      if (query.trim()) {
        params.set("q", query.trim());
      }

      void resilientFetch(`/api/transactions?${params.toString()}`, {
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as {
            transactions: TransactionRow[];
            hasMore?: boolean;
            nextCursor?: string | null;
          };
          if (controller.signal.aborted) return;
          setServerFilterState({
            key: activeFilterKey,
            items: data.transactions,
            hasMore: Boolean(data.hasMore),
            nextCursor: data.nextCursor ?? null,
          });
        })
        .catch(() => {
          // Ignore aborted or transient search errors; local filter stays visible
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSearchingServer(false);
          }
        });
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [shouldUseServerFilter, typeFilter, query, activeFilterKey]);

  const [modalOpen, setModalOpen] = useState(
    openNewByDefault && assets.length > 0
  );
  const [launchMode, setLaunchMode] = useState<"CONFIRMED" | "PENDING">(
    "CONFIRMED"
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [assetClassFilter, setAssetClassFilter] = useState<
    AssetClassKey | "ALL"
  >("ALL");

  const [form, setForm] = useState<TxFormState>({
    assetId: "",
    date: getTodayLocalDateISO(),
    type: "BUY",
    quantity: "",
    unitPrice: "",
    totalAmount: "",
    fixedIncomeRate: "",
    notes: "",
  });

  const availableClasses = useMemo(
    () =>
      ALL_ASSET_CLASSES.filter((cls) =>
        assets.some((a) => a.assetClass === cls)
      ),
    [assets]
  );

  const filteredAssets = useMemo(
    () =>
      assetClassFilter === "ALL"
        ? assets
        : assets.filter((a) => a.assetClass === assetClassFilter),
    [assets, assetClassFilter]
  );

  const selectedAsset = assets.find((a) => a.id === form.assetId);
  const showFixedIncomeRateInput =
    form.type === "BUY" &&
    selectedAsset !== undefined &&
    isFixedIncomeClass(selectedAsset.assetClass);

  const isServerFilterMatched =
    shouldUseServerFilter &&
    serverFilterState !== null &&
    serverFilterState.key === activeFilterKey;

  const filtered = useMemo(() => {
    if (isServerFilterMatched && serverFilterState) {
      return serverFilterState.items;
    }
    const q = query.trim().toLowerCase();
    return transactions.filter((t) => {
      if (typeFilter !== "ALL" && t.type !== typeFilter) return false;
      if (
        q &&
        !t.asset.ticker.toLowerCase().includes(q) &&
        !(t.notes ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    isServerFilterMatched,
    serverFilterState,
    transactions,
    query,
    typeFilter,
  ]);

  const visibleTransactions = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );
  const localRemainingCount = Math.max(
    0,
    filtered.length - visibleTransactions.length
  );
  const activeHasMoreServer = isServerFilterMatched
    ? Boolean(serverFilterState?.hasMore)
    : !hasActiveFilter && hasMoreServer;
  const activeNextCursor = isServerFilterMatched
    ? (serverFilterState?.nextCursor ?? null)
    : nextCursorServer;
  const canLoadMore =
    localRemainingCount > 0 || (activeHasMoreServer && !isOffline);

  async function handleLoadMore() {
    if (localRemainingCount > 0) {
      setVisibleCount((prev) => prev + INITIAL_VISIBLE_COUNT);
      return;
    }
    if (!activeHasMoreServer || !activeNextCursor || loadingMore || isOffline) {
      return;
    }

    setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        limit: String(INITIAL_VISIBLE_COUNT),
        cursor: activeNextCursor,
      });
      if (isServerFilterMatched) {
        if (typeFilter !== "ALL") params.set("type", typeFilter);
        if (query.trim()) params.set("q", query.trim());
      }
      const res = await resilientFetch(`/api/transactions?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        transactions: TransactionRow[];
        hasMore?: boolean;
        nextCursor?: string | null;
      };
      if (isServerFilterMatched && serverFilterState) {
        const seenIds = new Set(serverFilterState.items.map((t) => t.id));
        const merged = [
          ...serverFilterState.items,
          ...data.transactions.filter((t) => !seenIds.has(t.id)),
        ];
        setServerFilterState({
          key: serverFilterState.key,
          items: merged,
          hasMore: Boolean(data.hasMore),
          nextCursor: data.nextCursor ?? null,
        });
      } else {
        const seenIds = new Set(transactions.map((t) => t.id));
        const merged = [
          ...transactions,
          ...data.transactions.filter((t) => !seenIds.has(t.id)),
        ];
        setOverrideTransactions({
          base: initialTransactions,
          value: merged,
          hasMore: Boolean(data.hasMore),
          nextCursor: data.nextCursor ?? null,
          totalCount: initialTotalCount ?? null,
        });
      }
      setVisibleCount((prev) => prev + INITIAL_VISIBLE_COUNT);
    } catch {
      // Ignore transient pagination errors
    } finally {
      setLoadingMore(false);
    }
  }

  // A single router.refresh() re-renders the first SSR page; the prop-synced
  // override is discarded automatically when initialTransactions changes.
  function reloadTransactions() {
    emitAuditHistoryChanged();
    startRefreshTransition(() => {
      router.refresh();
    });
  }

  function openCreateModal() {
    setError(null);
    setLaunchMode("CONFIRMED");
    setAssetClassFilter("ALL");
    setForm({
      assetId: "",
      date: getTodayLocalDateISO(),
      type: "BUY",
      quantity: "",
      unitPrice: "",
      totalAmount: "",
      fixedIncomeRate: "",
      notes: "",
    });
    setModalOpen(true);
  }

  function openEditModal(tx: TransactionRow) {
    setError(null);
    setLaunchMode("CONFIRMED");
    setAssetClassFilter(tx.asset.assetClass);
    setForm({
      id: tx.id,
      assetId: tx.assetId,
      date: tx.date.slice(0, 10),
      type: tx.type,
      quantity: String(tx.quantity),
      unitPrice: String(tx.unitPrice),
      totalAmount: String(tx.totalAmount),
      fixedIncomeRate:
        tx.fixedIncomeRate !== undefined && tx.fixedIncomeRate !== null
          ? String(tx.fixedIncomeRate)
          : "",
      notes: tx.notes ?? "",
    });
    setModalOpen(true);
  }

  function handleQtyOrPriceChange(field: "quantity" | "unitPrice", value: string) {
    const next = { ...form, [field]: value };
    const q = Number(next.quantity.replace(",", "."));
    const p = Number(next.unitPrice.replace(",", "."));
    if (Number.isFinite(q) && Number.isFinite(p) && q !== 0 && p > 0) {
      next.totalAmount = (q * p).toFixed(2);
    }
    setForm(next);
  }

  function handleTotalChange(value: string) {
    const next = { ...form, totalAmount: value };
    const q = Number(next.quantity.replace(",", "."));
    const t = Number(value.replace(",", "."));
    if (Number.isFinite(q) && Number.isFinite(t) && q !== 0 && t > 0) {
      next.unitPrice = (t / Math.abs(q)).toFixed(4);
    }
    setForm(next);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsedLotRate = form.fixedIncomeRate.trim()
      ? Number(form.fixedIncomeRate.replace(",", "."))
      : null;

    const isPendingMode = !form.id && launchMode === "PENDING";

    if (isPendingMode) {
      const pendingPayload = {
        pillar: "LONG_TERM" as const,
        assetId: form.assetId,
        type: form.type,
        quantity: Number(form.quantity.replace(",", ".")),
        unitPrice: Number(form.unitPrice.replace(",", ".")) || 0,
        totalAmount: Number(form.totalAmount.replace(",", ".")) || 0,
        fixedIncomeRate:
          showFixedIncomeRateInput &&
          parsedLotRate !== null &&
          Number.isFinite(parsedLotRate)
            ? parsedLotRate
            : null,
        scheduledDate: form.date.trim() || null,
        source: "MANUAL" as const,
        notes: form.notes.trim() || null,
      };

      const queuePendingOffline = async () => {
        const targetAsset = assets.find((a) => a.id === form.assetId);
        if (!targetAsset) {
          setError("Selecione um ativo válido.");
          return;
        }
        const totalAmt =
          pendingPayload.totalAmount ||
          pendingPayload.quantity * pendingPayload.unitPrice;
        await enqueueOfflineMutation({
          pillar: "LONG_TERM",
          kind: "PENDING_LAUNCH_CREATE",
          endpoint: "/api/pending-launches",
          method: "POST",
          payload: pendingPayload,
          displayMeta: {
            actionLabel: "Agendar lançamento",
            entityLabel: targetAsset.ticker,
            ...(targetAsset.currency === "USD"
              ? { amountUSD: Math.abs(totalAmt) }
              : { amountBRL: Math.abs(totalAmt) }),
          },
        });
        setModalOpen(false);
        showToast({
          channel: "mutation",
          kind: "info",
          title: "Pendência salva na fila offline",
          detail: "Será sincronizada automaticamente ao reconectar.",
        });
      };

      if (isOffline) {
        await queuePendingOffline();
        return;
      }

      setSaving(true);
      try {
        const res = await resilientFetch("/api/pending-launches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pendingPayload),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error ?? "Erro ao agendar lançamento.");
          return;
        }
        setModalOpen(false);
        showToast({
          channel: "mutation",
          kind: "success",
          title: "Lançamento agendado em Pendentes",
          detail: "Confirme quando o lançamento for executado.",
        });
        startRefreshTransition(() => {
          router.refresh();
        });
      } catch (err) {
        if (isNetworkUnavailableError(err)) {
          await queuePendingOffline();
        } else {
          setError(getFriendlyNetworkErrorMessage(err));
        }
      } finally {
        setSaving(false);
      }
      return;
    }

    const payload = {
      assetId: form.assetId,
      date: form.date,
      type: form.type,
      quantity: Number(form.quantity.replace(",", ".")),
      unitPrice: Number(form.unitPrice.replace(",", ".")) || 0,
      totalAmount: Number(form.totalAmount.replace(",", ".")) || 0,
      fixedIncomeRate:
        showFixedIncomeRateInput &&
        parsedLotRate !== null &&
        Number.isFinite(parsedLotRate)
          ? parsedLotRate
          : null,
      notes: form.notes.trim() || null,
    };

    const queueCreateOffline = async () => {
      const targetAsset = assets.find((a) => a.id === form.assetId);
      if (!targetAsset) {
        setError("Selecione um ativo válido.");
        return;
      }
      const localTempId = generateOfflineId("off");
      const actionLabel =
        form.type === "BUY"
          ? "Compra de ativo"
          : form.type === "SELL"
            ? "Venda de ativo"
            : "Ajuste de saldo";
      const totalAmt =
        payload.totalAmount || payload.quantity * payload.unitPrice;

      await enqueueOfflineMutation({
        pillar: "LONG_TERM",
        kind: "TRANSACTION_CREATE",
        endpoint: "/api/transactions",
        method: "POST",
        payload,
        localTempId,
        displayMeta: {
          actionLabel,
          entityLabel: targetAsset.ticker,
          ...(targetAsset.currency === "USD"
            ? { amountUSD: Math.abs(totalAmt) }
            : { amountBRL: Math.abs(totalAmt) }),
          contextLabel: form.date,
        },
      });

      const optimisticRow: TransactionRow = {
        id: localTempId,
        assetId: targetAsset.id,
        date: `${form.date}T12:00:00.000Z`,
        type: form.type,
        quantity: payload.quantity,
        unitPrice: payload.unitPrice,
        totalAmount: totalAmt,
        fixedIncomeRate: payload.fixedIncomeRate,
        notes: payload.notes
          ? `${payload.notes} (pendente de sincronização)`
          : "Pendente de sincronização",
        asset: {
          id: targetAsset.id,
          ticker: targetAsset.ticker,
          assetClass: targetAsset.assetClass,
          currency: targetAsset.currency,
          sector: "",
          fixedIncomeIndex: targetAsset.fixedIncomeIndex,
          fixedIncomeRate: targetAsset.fixedIncomeRate,
        },
      };

      setOverrideTransactions({
        base: initialTransactions,
        value: [optimisticRow, ...transactions],
        hasMore: hasMoreServer,
        nextCursor: nextCursorServer,
        totalCount: totalCount + 1,
      });
      setModalOpen(false);
    };

    if (isOffline) {
      if (form.id) {
        setError(
          "Editar lançamentos existentes requer conexão com a internet."
        );
        return;
      }
      await queueCreateOffline();
      return;
    }

    setSaving(true);
    try {
      const url = form.id
        ? `/api/transactions/${form.id}`
        : "/api/transactions";
      const method = form.id ? "PATCH" : "POST";

      const res = await resilientFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Erro ao salvar lançamento.");
        return;
      }

      setModalOpen(false);
      await reloadTransactions();
    } catch (err) {
      if (!form.id && isNetworkUnavailableError(err)) {
        await queueCreateOffline();
      } else {
        setError(getFriendlyNetworkErrorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  }

  const { showToast } = useToast();
  const [confirmDeleteTx, setConfirmDeleteTx] = useState<TransactionRow | null>(
    null
  );
  const [deletingTx, setDeletingTx] = useState(false);

  function handleDelete(tx: TransactionRow) {
    if (isOffline || tx.id.startsWith("off_")) {
      showToast({
        channel: "mutation",
        kind: "info",
        title: "Remover lançamentos requer internet",
        detail: "Para itens criados offline, descarte pela fila offline.",
      });
      return;
    }
    setConfirmDeleteTx(tx);
  }

  async function executeDelete(tx: TransactionRow) {
    setDeletingTx(true);
    try {
      const res = await resilientFetch(`/api/transactions/${tx.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setOverrideTransactions({
          base: initialTransactions,
          value: transactions.filter((item) => item.id !== tx.id),
          hasMore: hasMoreServer,
          nextCursor: nextCursorServer,
          totalCount: Math.max(0, totalCount - 1),
        });
        setConfirmDeleteTx(null);
        emitAuditHistoryChanged();
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        showToast({
          channel: "mutation",
          kind: "error",
          title: data.error || "Erro ao remover lançamento.",
        });
      }
    } catch (err) {
      showToast({
        channel: "mutation",
        kind: "error",
        title: getFriendlyNetworkErrorMessage(err),
      });
    } finally {
      setDeletingTx(false);
    }
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-baseline gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
              Lançamentos
            </h1>
            <span className="font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-slate-500">
              {hasActiveFilter ? filtered.length : totalCount}
              {searchingServer ? "…" : ""}
            </span>
          </div>
          {pendingLongTermCount > 0 && (
            <Link
              href="/pendentes"
              className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200/80 transition-colors hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-900/60 dark:hover:bg-amber-950"
            >
              <CalendarClock className="h-3 w-3" />
              {pendingLongTermCount}{" "}
              {pendingLongTermCount === 1 ? "pendente" : "pendentes"}
            </Link>
          )}
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          disabled={assets.length === 0}
          className="inline-flex h-8 items-center gap-1 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Novo</span>
        </button>
      </div>

      {/* Compact Filters */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid w-full grid-cols-4 rounded-xl bg-slate-100 p-0.5 sm:inline-flex sm:w-auto dark:bg-slate-800">
          {(
            [
              ["ALL", "Todos"],
              ["BUY", "Compras"],
              ["SELL", "Vendas"],
              ["BALANCE_ADJUSTMENT", "Ajustes"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTypeFilter(key);
                setVisibleCount(INITIAL_VISIBLE_COUNT);
              }}
              className={cn(
                "whitespace-nowrap rounded-lg px-2 py-1.5 text-center text-xs font-semibold transition-colors sm:px-3",
                typeFilter === key
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-60">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(INITIAL_VISIBLE_COUNT);
            }}
            placeholder="Buscar ticker ou nota..."
            className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>
      </div>

      {/* Transactions List */}
      <div className="-mx-4 overflow-hidden border-y border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:-mx-6 md:mx-0 md:rounded-2xl md:border">
        {/* Mobile Compact 3-Column Accordion Table */}
        <div className="md:hidden">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs font-semibold uppercase tracking-wider text-slate-400 dark:border-slate-800 dark:text-slate-500">
                <th className="py-3 pl-3 pr-1.5">Ativo / Data</th>
                <th className="px-1.5 py-3">Tipo</th>
                <th className="py-3 pl-1.5 pr-3 text-right">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleTransactions.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="px-4 py-10 text-center text-sm text-slate-400 dark:text-slate-500"
                  >
                    Nenhum lançamento encontrado.
                  </td>
                </tr>
              ) : (
                visibleTransactions.map((tx) => {
                  const isExpanded = expandedTxId === tx.id;
                  const toggleExpanded = () =>
                    setExpandedTxId((prev) => (prev === tx.id ? null : tx.id));
                  const formattedDate = new Date(tx.date).toLocaleDateString(
                    "pt-BR",
                    { timeZone: "UTC" }
                  );
                  const isFixedOrAdjustment =
                    isFixedIncomeClass(tx.asset.assetClass) ||
                    tx.type === "BALANCE_ADJUSTMENT";

                  return (
                    <Fragment key={tx.id}>
                      <tr
                        onClick={toggleExpanded}
                        className={cn(
                          "cursor-pointer transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50",
                          isExpanded && "bg-slate-50/60 dark:bg-slate-800/40"
                        )}
                      >
                        <td className="py-3 pl-3 pr-1.5 align-top">
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            aria-label={`${isExpanded ? "Recolher" : "Expandir"} detalhes do lançamento de ${tx.asset.ticker}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleExpanded();
                            }}
                            className="inline-flex items-center gap-1 text-left font-mono font-bold text-slate-900 focus-visible:ring-2 focus-visible:ring-brand-500/40 focus:outline-none dark:text-slate-100"
                          >
                            <span>{tx.asset.ticker}</span>
                            <ChevronDown
                              className={cn(
                                "h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 dark:text-slate-500",
                                isExpanded &&
                                  "rotate-180 text-brand-600 dark:text-brand-400"
                              )}
                            />
                          </button>
                          <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                            {formattedDate}
                          </p>
                        </td>

                        <td className="whitespace-nowrap px-1.5 py-3 align-top">
                          {tx.type === "BUY" && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                              <ArrowDownLeft className="h-3 w-3" />
                              Compra
                            </span>
                          )}
                          {tx.type === "SELL" && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                              <ArrowUpRight className="h-3 w-3" />
                              Venda
                            </span>
                          )}
                          {tx.type === "BALANCE_ADJUSTMENT" && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                              <SlidersHorizontal className="h-3 w-3" />
                              Ajuste
                            </span>
                          )}
                        </td>

                        <td className="whitespace-nowrap py-3 pl-1.5 pr-3 text-right align-top font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                          <CopyableValue
                            value={tx.totalAmount}
                            currency={tx.asset.currency}
                            isPrivate={isPrivate}
                            label={`Total ${tx.asset.ticker}`}
                          />
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/90 dark:bg-slate-800/40">
                          <td colSpan={3} className="px-3 py-3">
                            {!isFixedOrAdjustment && (
                              <div className="mb-3 grid grid-cols-2 gap-3 font-mono tabular-nums">
                                <div>
                                  <p className="font-sans text-xs text-slate-500 dark:text-slate-400">
                                    Quantidade
                                  </p>
                                  <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    {maskQty(
                                      tx.quantity,
                                      isPrivate,
                                      tx.asset.assetClass
                                    )}
                                  </p>
                                </div>
                                <div>
                                  <p className="font-sans text-xs text-slate-500 dark:text-slate-400">
                                    Preço Unit.
                                  </p>
                                  <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    {maskCurrency(
                                      tx.unitPrice,
                                      tx.asset.currency,
                                      isPrivate
                                    )}
                                  </p>
                                </div>
                              </div>
                            )}

                            {tx.notes && (
                              <p className="mb-3 text-xs text-slate-600 dark:text-slate-300">
                                <span className="font-medium text-slate-500 dark:text-slate-400">
                                  Nota:{" "}
                                </span>
                                {tx.notes}
                              </p>
                            )}

                            <div
                              className={cn(
                                "flex flex-wrap items-center justify-between gap-2",
                                (!isFixedOrAdjustment || Boolean(tx.notes)) &&
                                  "border-t border-slate-200/70 pt-2.5 dark:border-slate-700/70"
                              )}
                            >
                              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                {ASSET_CLASS_LABELS[tx.asset.assetClass]}
                              </span>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditModal(tx);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDelete(tx);
                                  }}
                                  aria-label={`Remover lançamento de ${tx.asset.ticker}`}
                                  title="Remover lançamento"
                                  className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500 dark:hover:border-rose-900/60 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Desktop / Tablet 6-Column Table */}
        <div className="hidden md:block">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs font-semibold uppercase tracking-wider text-slate-400 dark:border-slate-800 dark:text-slate-500">
                <th className="py-3 pl-4 pr-2 xl:pl-5 xl:pr-3">Data</th>
                <th className="px-2 py-3 xl:px-3">Ativo</th>
                <th className="px-2 py-3 xl:px-3">Tipo</th>
                <th className="px-2 py-3 text-right xl:px-3">Qtd / Preço</th>
                <th className="px-2 py-3 text-right xl:px-3">Total</th>
                <th className="py-3 pl-2 pr-4 text-right xl:pl-3 xl:pr-5">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleTransactions.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-10 text-center text-sm text-slate-400 dark:text-slate-500"
                  >
                    Nenhum lançamento encontrado.
                  </td>
                </tr>
              ) : (
                visibleTransactions.map((tx) => {
                  const isFixedOrAdjustment =
                    isFixedIncomeClass(tx.asset.assetClass) ||
                    tx.type === "BALANCE_ADJUSTMENT";

                  return (
                    <tr
                      key={tx.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                    >
                      <td className="whitespace-nowrap py-3.5 pl-4 pr-2 font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400 xl:pl-5 xl:pr-3">
                        {new Date(tx.date).toLocaleDateString("pt-BR", {
                          timeZone: "UTC",
                        })}
                      </td>
                      <td className="px-2 py-3.5 xl:px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {tx.asset.ticker}
                          </span>
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {ASSET_CLASS_LABELS[tx.asset.assetClass]}
                          </span>
                        </div>
                        {tx.notes && (
                          <p
                            title={tx.notes}
                            className="mt-0.5 max-w-[170px] truncate text-xs text-slate-400 dark:text-slate-500 xl:max-w-[260px]"
                          >
                            {tx.notes}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3.5 xl:px-3">
                        {tx.type === "BUY" && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            <ArrowDownLeft className="h-3 w-3" />
                            Compra
                          </span>
                        )}
                        {tx.type === "SELL" && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            <ArrowUpRight className="h-3 w-3" />
                            Venda
                          </span>
                        )}
                        {tx.type === "BALANCE_ADJUSTMENT" && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                            <SlidersHorizontal className="h-3 w-3" />
                            Ajuste
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3.5 text-right font-mono tabular-nums xl:px-3">
                        <div className="text-slate-700 dark:text-slate-300">
                          {maskQty(tx.quantity, isPrivate, tx.asset.assetClass)}
                        </div>
                        {!isFixedOrAdjustment && (
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {maskCurrency(
                              tx.unitPrice,
                              tx.asset.currency,
                              isPrivate
                            )}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3.5 text-right font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100 xl:px-3">
                        <CopyableValue
                          value={tx.totalAmount}
                          currency={tx.asset.currency}
                          isPrivate={isPrivate}
                          label={`Total ${tx.asset.ticker}`}
                        />
                      </td>
                      <td className="whitespace-nowrap py-3.5 pl-2 pr-4 text-right xl:pl-3 xl:pr-5">
                        <div className="inline-flex items-center gap-0.5 xl:gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(tx)}
                            title="Editar lançamento"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(tx)}
                            title="Remover lançamento"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {canLoadMore && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span className="tabular-nums">
              {hasActiveFilter
                ? `Exibindo ${visibleTransactions.length} lançamentos`
                : `Exibindo ${visibleTransactions.length} de ${totalCount} lançamentos`}
            </span>
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {loadingMore
                ? "Carregando..."
                : localRemainingCount > 0
                  ? `Mostrar mais (${Math.min(INITIAL_VISIBLE_COUNT, localRemainingCount)})`
                  : "Mostrar mais"}
            </button>
          </div>
        )}
      </div>

      {/* Create / Edit Transaction Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          form.id
            ? "Editar lançamento"
            : launchMode === "PENDING"
              ? "Agendar lançamento"
              : "Novo lançamento"
        }
        size="md"
        mobileVariant="sheet"
        preventClose={saving}
      >
        {error && (
          <div className="mb-4 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
              {!form.id && (
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
                  <button
                    type="button"
                    onClick={() => {
                      setLaunchMode("CONFIRMED");
                      setForm((prev) => ({
                        ...prev,
                        date: prev.date || getTodayLocalDateISO(),
                      }));
                    }}
                    className={cn(
                      "rounded-lg px-2.5 py-1.5 text-xs font-semibold transition",
                      launchMode === "CONFIRMED"
                        ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                    )}
                  >
                    Já executado
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLaunchMode("PENDING");
                      setForm((prev) => ({ ...prev, date: "" }));
                    }}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition",
                      launchMode === "PENDING"
                        ? "bg-white text-amber-800 shadow-2xs dark:bg-slate-800 dark:text-amber-300"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                    )}
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    Agendar pendência
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Classe
                  </label>
                  <select
                    value={assetClassFilter}
                    onChange={(e) => {
                      const nextClass = e.target.value as
                        | AssetClassKey
                        | "ALL";
                      setAssetClassFilter(nextClass);
                      setForm((prev) => ({
                        ...prev,
                        assetId: "",
                      }));
                    }}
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
                    value={form.assetId}
                    onChange={(e) => {
                      const nextAsset = assets.find(
                        (a) => a.id === e.target.value
                      );
                      const isFixed = nextAsset
                        ? isFixedIncomeClass(nextAsset.assetClass)
                        : false;
                      setForm((prev) => ({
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
                    {filteredAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {assetClassFilter === "ALL"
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
                    value={form.type}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        type: e.target.value as TransactionTypeKey,
                      })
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
                    {!form.id && launchMode === "PENDING"
                      ? "Data prevista (opcional)"
                      : "Data"}
                  </label>
                  <input
                    required={Boolean(form.id) || launchMode === "CONFIRMED"}
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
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
                    value={form.quantity}
                    onChange={(e) =>
                      handleQtyOrPriceChange("quantity", e.target.value)
                    }
                    placeholder="10"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Preço ({selectedAsset?.currency ?? "BRL"})
                  </label>
                  <input
                    required
                    type="number"
                    step="any"
                    min="0"
                    value={form.unitPrice}
                    onChange={(e) =>
                      handleQtyOrPriceChange("unitPrice", e.target.value)
                    }
                    placeholder="50.00"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Total ({selectedAsset?.currency ?? "BRL"})
                  </label>
                  <input
                    required
                    type="number"
                    step="any"
                    value={form.totalAmount}
                    onChange={(e) => handleTotalChange(e.target.value)}
                    placeholder="500.00"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                </div>
              </div>

              {showFixedIncomeRateInput && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Taxa do lote (%)
                    {selectedAsset?.fixedIncomeIndex
                      ? ` · ${FIXED_INCOME_INDEX_LABELS[selectedAsset.fixedIncomeIndex]}`
                      : ""}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.fixedIncomeRate}
                    onChange={(e) =>
                      setForm({ ...form, fixedIncomeRate: e.target.value })
                    }
                    placeholder={
                      selectedAsset?.fixedIncomeRate != null
                        ? `Padrão: ${selectedAsset.fixedIncomeRate}%`
                        : "Opcional"
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Observação
                </label>
                <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Opcional"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                >
                  {saving
                    ? "Salvando..."
                    : !form.id && launchMode === "PENDING"
                      ? "Agendar pendência"
                      : "Salvar"}
                </button>
              </div>
            </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDeleteTx)}
        onClose={() => setConfirmDeleteTx(null)}
        onConfirm={() => {
          if (confirmDeleteTx) {
            void executeDelete(confirmDeleteTx);
          }
        }}
        title="Remover lançamento?"
        description={
          confirmDeleteTx
            ? `Remover lançamento de ${confirmDeleteTx.asset.ticker} em ${new Date(confirmDeleteTx.date).toLocaleDateString("pt-BR")}?`
            : ""
        }
        confirmLabel="Remover"
        tone="danger"
        loading={deletingTx}
      />
    </div>
  );
}
