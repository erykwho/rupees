"use client";

import { useMemo, useState } from "react";
import {
  Loader2,
  Pencil,
  Plus,
  Scale,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  PENSION_MOVEMENT_TYPE_LABELS,
  type PensionMovementComputed,
  type PensionMovementTypeKey,
  type PensionPlanSummary,
} from "@/lib/domain/pension";
import { maskBRL, maskSignedBRL } from "@/lib/privacy";
import { cn } from "@/lib/utils";

interface PensionMovementsTabProps {
  plans: PensionPlanSummary[];
  movements: PensionMovementComputed[];
  todayISO: string;
  isPrivate: boolean;
  onMutated: () => Promise<void> | void;
  onOpenImport?: () => void;
  externalModalRequest?: {
    kind: "new" | "reconcile";
    planId?: string;
    nonce: number;
  } | null;
}

const MOVEMENT_TYPES: PensionMovementTypeKey[] = [
  "EMPLOYEE_CONTRIBUTION",
  "EMPLOYER_CONTRIBUTION",
  "INITIAL_BALANCE",
  "REDEMPTION",
  "PORTABILITY_IN",
  "PORTABILITY_OUT",
  "RECONCILIATION",
];

function parseLocaleNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized =
    trimmed.includes(",") && trimmed.includes(".")
      ? trimmed.replace(/\./g, "").replace(",", ".")
      : trimmed.replace(",", ".");
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function getTypeBadgeClass(type: PensionMovementTypeKey): string {
  switch (type) {
    case "EMPLOYEE_CONTRIBUTION":
      return "bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300";
    case "EMPLOYER_CONTRIBUTION":
      return "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300";
    case "INITIAL_BALANCE":
    case "PORTABILITY_IN":
      return "bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300";
    case "REDEMPTION":
    case "PORTABILITY_OUT":
      return "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300";
    case "RECONCILIATION":
      return "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300";
  }
}

interface MovementModalState {
  mode: "create" | "edit" | "reconcile";
  movement?: PensionMovementComputed;
  planId: string;
}

export function PensionMovementsTab({
  plans,
  movements,
  todayISO,
  isPrivate,
  onMutated,
  onOpenImport,
  externalModalRequest = null,
}: PensionMovementsTabProps) {
  const [filterPlanId, setFilterPlanId] = useState<string>("ALL");
  const [filterType, setFilterType] = useState<string>("ALL");
  const [filterYear, setFilterYear] = useState<string>("ALL");

  const [handledNonce, setHandledNonce] = useState<number>(0);
  const [modalState, setModalState] = useState<MovementModalState | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<PensionMovementComputed | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Sync external request (from parent header buttons) without synchronous setState in useEffect
  const activeModalState = useMemo(() => {
    if (
      externalModalRequest &&
      externalModalRequest.nonce !== handledNonce &&
      plans.length > 0
    ) {
      return {
        mode: externalModalRequest.kind === "reconcile" ? "reconcile" : "create",
        planId: externalModalRequest.planId || plans[0].id,
      } as MovementModalState;
    }
    return modalState;
  }, [externalModalRequest, handledNonce, modalState, plans]);

  const closeModal = () => {
    if (externalModalRequest) {
      setHandledNonce(externalModalRequest.nonce);
    }
    setModalState(null);
  };

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const m of movements) {
      years.add(m.date.slice(0, 4));
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [movements]);

  const filtered = useMemo(() => {
    return movements.filter((m) => {
      if (filterPlanId !== "ALL" && m.planId !== filterPlanId) return false;
      if (filterType !== "ALL" && m.type !== filterType) return false;
      if (filterYear !== "ALL" && m.date.slice(0, 4) !== filterYear) {
        return false;
      }
      return true;
    });
  }, [movements, filterPlanId, filterType, filterYear]);

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/pension/movements/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteError(data.error ?? "Erro ao excluir lançamento.");
        return;
      }
      setDeleteTarget(null);
      await onMutated();
    } catch {
      setDeleteError("Erro de conexão ao excluir lançamento.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-3.5">
      {/* Filter + Action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar por fundo"
            value={filterPlanId}
            onChange={(e) => setFilterPlanId(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="ALL">Todos os fundos</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por tipo"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="ALL">Todos os tipos</option>
            {MOVEMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {PENSION_MOVEMENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por ano"
            value={filterYear}
            onChange={(e) => setFilterYear(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="ALL">Todos os anos</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onOpenImport && (
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-3.5 w-3.5" />
              Importar
            </button>
          )}
          {plans.length > 0 && (
            <>
              <button
                type="button"
                onClick={() =>
                  setModalState({
                    mode: "reconcile",
                    planId:
                      filterPlanId !== "ALL" ? filterPlanId : plans[0].id,
                  })
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Scale className="h-3.5 w-3.5" />
                Conciliar
              </button>
              <button
                type="button"
                onClick={() =>
                  setModalState({
                    mode: "create",
                    planId:
                      filterPlanId !== "ALL" ? filterPlanId : plans[0].id,
                  })
                }
                className="inline-flex h-8 items-center gap-1 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Lançamento
              </button>
            </>
          )}
        </div>
      </div>

      {/* Movements List */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Nenhum lançamento encontrado com os filtros atuais.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((m) => {
              const isOutflow =
                m.type === "REDEMPTION" || m.type === "PORTABILITY_OUT";
              const isReconcile = m.type === "RECONCILIATION";
              const displayAmount = isReconcile
                ? maskSignedBRL(m.amountBRL, isPrivate)
                : isOutflow
                  ? `-${maskBRL(Math.abs(m.amountBRL), isPrivate)}`
                  : maskBRL(m.amountBRL, isPrivate);

              return (
                <div
                  key={m.id}
                  className="flex items-start justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold",
                          getTypeBadgeClass(m.type)
                        )}
                      >
                        {PENSION_MOVEMENT_TYPE_LABELS[m.type]}
                      </span>
                      <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {m.planName}
                      </span>
                      {m.recurringPeriodKey && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          Auto {m.recurringPeriodKey}
                        </span>
                      )}
                      {m.currentIrRate !== null && (
                        <span className="rounded bg-cyan-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300">
                          IR {Math.round(m.currentIrRate * 100)}%
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        {formatDateBR(m.date)}
                      </span>
                      {m.resolvedShares !== 0 && (
                        <span className="font-mono tabular-nums">
                          {isPrivate
                            ? "••• cotas"
                            : `${Math.abs(m.resolvedShares).toLocaleString("pt-BR", {
                                maximumFractionDigits: 4,
                              })} cotas`}
                        </span>
                      )}
                      {m.resolvedQuotaPrice > 0 && (
                        <span className="font-mono tabular-nums">
                          Cota R${" "}
                          {m.resolvedQuotaPrice.toLocaleString("pt-BR", {
                            minimumFractionDigits: 4,
                            maximumFractionDigits: 6,
                          })}
                        </span>
                      )}
                    </div>

                    {m.notes && (
                      <p className="mt-1 truncate text-[11px] text-slate-400 dark:text-slate-500">
                        {m.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={cn(
                        "font-mono text-sm font-bold tabular-nums",
                        isOutflow || (isReconcile && m.amountBRL < 0)
                          ? "text-rose-600 dark:text-rose-400"
                          : m.type === "EMPLOYER_CONTRIBUTION"
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-slate-900 dark:text-slate-100"
                      )}
                    >
                      {displayAmount}
                    </span>

                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        aria-label="Editar lançamento"
                        onClick={() =>
                          setModalState({
                            mode: "edit",
                            movement: m,
                            planId: m.planId,
                          })
                        }
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Excluir lançamento"
                        onClick={() => setDeleteTarget(m)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit / Reconcile Modal */}
      {activeModalState && (
        <PensionMovementModal
          key={`${activeModalState.mode}-${activeModalState.movement?.id ?? activeModalState.planId}`}
          state={activeModalState}
          plans={plans}
          todayISO={todayISO}
          isPrivate={isPrivate}
          onClose={closeModal}
          onSaved={onMutated}
        />
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Excluir lançamento?
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Esta ação removerá{" "}
              <strong>{PENSION_MOVEMENT_TYPE_LABELS[deleteTarget.type]}</strong>{" "}
              em <strong>{deleteTarget.planName}</strong> (
              {formatDateBR(deleteTarget.date)}). Você poderá reverter pela tela
              de Eventos.
            </p>
            {deleteError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              >
                {deleteError}
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteTarget(null);
                }}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PensionMovementModal({
  state,
  plans,
  todayISO,
  isPrivate,
  onClose,
  onSaved,
}: {
  state: MovementModalState;
  plans: PensionPlanSummary[];
  todayISO: string;
  isPrivate: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const isEdit = state.mode === "edit" && Boolean(state.movement);
  const [isReconcile, setIsReconcile] = useState(state.mode === "reconcile");
  const [planId, setPlanId] = useState(state.planId);
  const [type, setType] = useState<PensionMovementTypeKey>(
    state.movement?.type ?? "EMPLOYEE_CONTRIBUTION"
  );
  const [date, setDate] = useState(state.movement?.date ?? todayISO);
  const [taxDate, setTaxDate] = useState(
    state.movement?.taxDate && state.movement.taxDate !== state.movement.date
      ? state.movement.taxDate
      : ""
  );
  const [amountBRL, setAmountBRL] = useState(
    state.movement ? String(state.movement.amountBRL) : ""
  );
  const [shares, setShares] = useState(
    state.movement?.shares !== null && state.movement?.shares !== undefined
      ? String(state.movement.shares)
      : ""
  );
  const [employeeCostBRL, setEmployeeCostBRL] = useState(
    state.movement?.employeeCostBRL !== null &&
      state.movement?.employeeCostBRL !== undefined
      ? String(state.movement.employeeCostBRL)
      : ""
  );
  const [employerCostBRL, setEmployerCostBRL] = useState(
    state.movement?.employerCostBRL !== null &&
      state.movement?.employerCostBRL !== undefined
      ? String(state.movement.employerCostBRL)
      : ""
  );
  const [notes, setNotes] = useState(state.movement?.notes ?? "");

  // Reconciliation helpers
  const [reconcileMode, setReconcileMode] = useState<"BALANCE" | "SHARES">(
    "BALANCE"
  );
  const [targetBalanceBRL, setTargetBalanceBRL] = useState("");
  const [targetShares, setTargetShares] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === planId) ?? plans[0],
    [plans, planId]
  );

  const reconcileDelta = useMemo(() => {
    if (!selectedPlan) return null;
    if (reconcileMode === "BALANCE") {
      const target = parseLocaleNumber(targetBalanceBRL);
      if (target === null || target < 0) return null;
      const diffBRL = Number((target - selectedPlan.grossBalanceBRL).toFixed(2));
      const diffShares =
        selectedPlan.latestQuota > 0
          ? diffBRL / selectedPlan.latestQuota
          : diffBRL;
      return { diffBRL, diffShares };
    }
    const targetSh = parseLocaleNumber(targetShares);
    if (targetSh === null || targetSh < 0) return null;
    const diffShares = targetSh - selectedPlan.totalShares;
    const diffBRL = Number(
      (diffShares * (selectedPlan.latestQuota || 1)).toFixed(2)
    );
    return { diffBRL, diffShares };
  }, [reconcileMode, selectedPlan, targetBalanceBRL, targetShares]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (isReconcile && !isEdit) {
      if (
        !reconcileDelta ||
        (Math.abs(reconcileDelta.diffBRL) < 0.005 &&
          Math.abs(reconcileDelta.diffShares) < 1e-6)
      ) {
        setError(
          "O valor informado já coincide com o saldo atual calculado."
        );
        return;
      }

      setSubmitting(true);
      try {
        const res = await fetch("/api/pension/movements", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "SINGLE",
            planId,
            date,
            type: "RECONCILIATION",
            amountBRL: reconcileDelta.diffBRL,
            shares:
              reconcileMode === "SHARES" ? reconcileDelta.diffShares : null,
            sharesSource:
              reconcileMode === "SHARES"
                ? "USER_EXACT"
                : selectedPlan?.priceMode === "MANUAL"
                  ? "MANUAL_BALANCE"
                  : "AUTO_CVM",
            notes:
              notes.trim() ||
              (reconcileMode === "SHARES"
                ? "Conciliação de cotas com extrato"
                : "Conciliação de saldo com extrato"),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "Erro ao registrar conciliação.");
          return;
        }
        await onSaved();
        onClose();
      } catch {
        setError("Erro de conexão ao registrar conciliação.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const parsedAmount = parseLocaleNumber(amountBRL);
    if (parsedAmount === null) {
      setError("Informe um valor numérico válido.");
      return;
    }
    if (type !== "RECONCILIATION" && parsedAmount <= 0) {
      setError("O valor precisa ser maior que zero.");
      return;
    }

    const parsedShares = parseLocaleNumber(shares);
    const parsedEmpCost = parseLocaleNumber(employeeCostBRL);
    const parsedErCost = parseLocaleNumber(employerCostBRL);

    setSubmitting(true);
    try {
      const url = isEdit
        ? `/api/pension/movements/${state.movement!.id}`
        : "/api/pension/movements";
      const method = isEdit ? "PATCH" : "POST";

      const payload: Record<string, unknown> = {
        planId,
        date,
        taxDate: taxDate.trim() || null,
        type,
        amountBRL: parsedAmount,
        shares: parsedShares !== null && parsedShares !== 0 ? parsedShares : null,
        employeeCostBRL:
          type === "INITIAL_BALANCE" ? parsedEmpCost : null,
        employerCostBRL:
          type === "INITIAL_BALANCE" ? parsedErCost : null,
        notes: notes.trim() || null,
      };
      if (!isEdit) {
        payload.mode = "SINGLE";
      }

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Erro ao salvar lançamento.");
        return;
      }

      await onSaved();
      onClose();
    } catch {
      setError("Erro de conexão ao salvar lançamento.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? "Editar lançamento" : "Novo lançamento"}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {isEdit
              ? "Editar Lançamento"
              : isReconcile
                ? "Conciliar com Extrato"
                : "Novo Lançamento"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          id="pension-movement-form"
          onSubmit={handleSubmit}
          className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4 sm:px-5"
        >
          {!isEdit && (
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setIsReconcile(false)}
                className={cn(
                  "rounded-lg py-1.5 text-xs font-semibold transition-colors",
                  !isReconcile
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                )}
              >
                Lançamento padrão
              </button>
              <button
                type="button"
                onClick={() => setIsReconcile(true)}
                className={cn(
                  "rounded-lg py-1.5 text-xs font-semibold transition-colors",
                  isReconcile
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                )}
              >
                Conciliar saldo / cotas
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Fundo
            </label>
            <select
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {isReconcile && !isEdit ? (
            <div className="space-y-3">
              {selectedPlan && (
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <p className="font-semibold text-slate-700 dark:text-slate-200">
                    Posição atual no Rupees
                  </p>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    <span>
                      Saldo:{" "}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {maskBRL(selectedPlan.grossBalanceBRL, isPrivate)}
                      </strong>
                    </span>
                    <span>
                      Cotas:{" "}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {isPrivate
                          ? "•••"
                          : selectedPlan.totalShares.toLocaleString("pt-BR", {
                              maximumFractionDigits: 4,
                            })}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setReconcileMode("BALANCE")}
                  className={cn(
                    "rounded-lg py-1.5 text-xs font-semibold transition-colors",
                    reconcileMode === "BALANCE"
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                      : "text-slate-500 dark:text-slate-400"
                  )}
                >
                  Informar saldo (R$)
                </button>
                <button
                  type="button"
                  onClick={() => setReconcileMode("SHARES")}
                  className={cn(
                    "rounded-lg py-1.5 text-xs font-semibold transition-colors",
                    reconcileMode === "SHARES"
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                      : "text-slate-500 dark:text-slate-400"
                  )}
                >
                  Informar cotas exatas
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {reconcileMode === "BALANCE"
                      ? "Saldo exato no extrato (R$)"
                      : "Total exato de cotas"}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={
                      reconcileMode === "BALANCE"
                        ? targetBalanceBRL
                        : targetShares
                    }
                    onChange={(e) =>
                      reconcileMode === "BALANCE"
                        ? setTargetBalanceBRL(e.target.value)
                        : setTargetShares(e.target.value)
                    }
                    placeholder={
                      reconcileMode === "BALANCE" ? "Ex.: 48210,45" : "Ex.: 12450,8321"
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Data
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              {reconcileDelta && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  Ajuste a ser lançado:{" "}
                  <strong className="font-mono tabular-nums">
                    {maskSignedBRL(reconcileDelta.diffBRL, isPrivate)}
                  </strong>{" "}
                  (não altera seu custo aportado nem o teto PGBL).
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Tipo
                  </label>
                  <select
                    value={type}
                    onChange={(e) =>
                      setType(e.target.value as PensionMovementTypeKey)
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {MOVEMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {PENSION_MOVEMENT_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Data
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Valor (R$) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={amountBRL}
                    onChange={(e) => setAmountBRL(e.target.value)}
                    placeholder="Ex.: 1000,00"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Cotas exatas (opcional)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={shares}
                    onChange={(e) => setShares(e.target.value)}
                    placeholder="Auto via CVM"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              {type === "INITIAL_BALANCE" && (
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Custo seu bolso (R$)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={employeeCostBRL}
                      onChange={(e) => setEmployeeCostBRL(e.target.value)}
                      placeholder="Opcional"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Custo match empresa (R$)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={employerCostBRL}
                      onChange={(e) => setEmployerCostBRL(e.target.value)}
                      placeholder="Opcional"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Data fiscal para IR regressivo (opcional)
                </label>
                <input
                  type="date"
                  value={taxDate}
                  onChange={(e) => setTaxDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <p className="mt-0.5 text-[10px] text-slate-400">
                  Útil em portabilidades ou saldos iniciais cuja data de aporte
                  original é anterior.
                </p>
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Observações (opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Ajuste 13º salário / PLR"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </form>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3 sm:px-5 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="pension-movement-form"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isEdit
              ? "Salvar alterações"
              : isReconcile
                ? "Aplicar conciliação"
                : "Registrar"}
          </button>
        </div>
      </div>
    </div>
  );
}
