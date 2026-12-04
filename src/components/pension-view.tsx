"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  Building2,
  CalendarClock,
  CheckCircle2,
  Landmark,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  aggregatePensionHistorySeries,
  PENSION_PLAN_TYPE_LABELS,
  PENSION_TAX_REGIME_SHORT_LABELS,
  type DueRecurringPeriod,
  type PensionAggregatedChartPoint,
  type PensionDashboardData,
  type PensionHistoryRange,
  type PensionPlanSummary,
} from "@/lib/domain/pension";
import { formatPct } from "@/lib/domain/types";
import { CompactKpiStrip } from "@/components/compact-kpi-strip";
import { PensionImportModal } from "@/components/pension-import-modal";
import { PensionMovementsTab } from "@/components/pension-movements-tab";
import { PensionPlanModal } from "@/components/pension-plan-modal";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import {
  ZoomableChartContainer,
  useChartZoom,
} from "@/components/zoomable-chart";
import { MASKED_COMPACT, maskBRL, maskSignedBRL } from "@/lib/privacy";
import { getThemeDefinition } from "@/lib/themes";
import { emitAuditHistoryChanged } from "@/lib/undo-history-bus";
import { cn } from "@/lib/utils";

const SimulatorLoadingFallback = () => (
  <div className="space-y-4">
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="h-20 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900"
        />
      ))}
    </div>
    <div className="h-72 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900" />
  </div>
);

const PensionSimulatorTab = dynamic(
  () =>
    import("@/components/pension-simulator-tab").then(
      (mod) => mod.PensionSimulatorTab
    ),
  { loading: SimulatorLoadingFallback }
);

type PensionTab = "OVERVIEW" | "MOVEMENTS" | "SIMULATOR";

const RANGE_OPTIONS: ReadonlyArray<{
  value: PensionHistoryRange;
  label: string;
}> = [
  { value: "6M", label: "6M" },
  { value: "1A", label: "1A" },
  { value: "2A", label: "2A" },
  { value: "5A", label: "5A" },
  { value: "ALL", label: "Tudo" },
];

const BRACKET_COLORS = [
  "bg-rose-500",
  "bg-orange-500",
  "bg-amber-500",
  "bg-yellow-500",
  "bg-teal-500",
  "bg-emerald-500",
] as const;

function formatCompactBRL(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}R$ ${(abs / 1_000).toFixed(0)}k`;
  return `${sign}R$ ${abs.toFixed(0)}`;
}

function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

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

function PensionChartTooltip({
  active,
  payload,
  isPrivate,
}: {
  active?: boolean;
  payload?: Array<{ payload: PensionAggregatedChartPoint }>;
  isPrivate: boolean;
}) {
  if (!active || !payload?.length) return null;
  const pt = payload[0].payload;
  const isGainPositive = pt.fundGainBRL >= 0;

  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 p-3 text-xs shadow-lg backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <p className="font-bold text-slate-900 dark:text-slate-100">
        {pt.tooltipLabel}
      </p>
      <div className="mt-1.5 space-y-1 font-mono text-[11px] tabular-nums">
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">
            Saldo Bruto:
          </span>
          <span className="font-bold text-cyan-700 dark:text-cyan-400">
            {maskBRL(pt.grossBalanceBRL, isPrivate)}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">
            Total Aportado:
          </span>
          <span className="text-slate-700 dark:text-slate-300">
            {maskBRL(pt.investedCostBRL, isPrivate)}
          </span>
        </div>
        <div className="flex justify-between gap-4 border-t border-slate-100 pt-1 dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">Rendimento:</span>
          <span
            className={cn(
              "font-semibold",
              isGainPositive
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            )}
          >
            {maskSignedBRL(pt.fundGainBRL, isPrivate)} (
            {pt.fundGainPct >= 0 ? "+" : ""}
            {formatPct(pt.fundGainPct, 1)})
          </span>
        </div>
      </div>
    </div>
  );
}

function PensionMobileReadout({
  point,
  isPointActive,
  isPrivate,
}: {
  point: PensionAggregatedChartPoint | null;
  isPointActive: boolean;
  isPrivate: boolean;
}) {
  if (!point) return null;
  return (
    <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-1.5 text-[11px] sm:hidden dark:border-slate-800 dark:bg-slate-800/50">
      <span className="truncate font-medium text-slate-500 dark:text-slate-400">
        {isPointActive ? point.tooltipLabel : `Último (${point.label})`}
      </span>
      <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
        <span className="font-bold text-cyan-700 dark:text-cyan-400">
          {maskBRL(point.grossBalanceBRL, isPrivate)}
        </span>
        <span className="text-slate-400">
          / {maskBRL(point.investedCostBRL, isPrivate)}
        </span>
      </div>
    </div>
  );
}

export function PensionView({
  initialData,
}: {
  initialData: PensionDashboardData;
}) {
  const router = useRouter();
  const { isPrivate } = usePrivacy();
  const { theme } = useTheme();
  const themeCfg = getThemeDefinition(theme);

  const [overrideData, setOverrideData] = useState<{
    base: PensionDashboardData;
    value: PensionDashboardData;
  } | null>(null);
  const data =
    overrideData && overrideData.base === initialData
      ? overrideData.value
      : initialData;

  const [activeTab, setActiveTab] = useState<PensionTab>("OVERVIEW");
  const [range, setRange] = useState<PensionHistoryRange>("1A");
  const [showArchived, setShowArchived] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  const [planModal, setPlanModal] = useState<
    { mode: "create" } | { mode: "edit"; plan: PensionPlanSummary } | null
  >(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const [externalMovementRequest, setExternalMovementRequest] = useState<{
    kind: "new" | "reconcile";
    planId?: string;
    nonce: number;
  } | null>(null);

  // PGBL Income Modal
  const [incomeModalOpen, setIncomeModalOpen] = useState(false);
  const [incomeInput, setIncomeInput] = useState("");
  const [savingIncome, setSavingIncome] = useState(false);
  const [incomeError, setIncomeError] = useState<string | null>(null);

  // Recurring confirm
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);

  // Delete / Archive plan
  const [deletePlanTarget, setDeletePlanTarget] =
    useState<PensionPlanSummary | null>(null);
  const [deletePlanError, setDeletePlanError] = useState<string | null>(null);
  const [deletingPlan, setDeletingPlan] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const activePlans = useMemo(
    () => data.plans.filter((p) => !p.isArchived),
    [data.plans]
  );
  const archivedPlans = useMemo(
    () => data.plans.filter((p) => p.isArchived),
    [data.plans]
  );

  const chartSeries = useMemo(
    () => aggregatePensionHistorySeries(data.dailySeries, range),
    [data.dailySeries, range]
  );

  const chartZoom = useChartZoom(chartSeries, {
    resetKey: `${range}-${data.dailySeries.length}`,
    getRangeLabel: (pt) => pt.label,
  });

  async function reloadData(
    forceRefresh = false,
    options?: { emitAudit?: boolean }
  ) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    setRefreshing(true);
    try {
      const { resilientFetch } = await import("@/lib/offline/resilient-fetch");
      const res = await resilientFetch(
        forceRefresh ? "/api/pension?refresh=1" : "/api/pension"
      );
      if (res.ok) {
        const payload = (await res
          .json()
          .catch(() => null)) as { data?: PensionDashboardData } | null;
        if (payload?.data) {
          setOverrideData({ base: initialData, value: payload.data });
        }
      }
      const shouldEmitAudit = options?.emitAudit ?? !forceRefresh;
      if (shouldEmitAudit) {
        emitAuditHistoryChanged();
      }
      router.refresh();
    } catch {
      // Surface via global NetworkStatusBar
    } finally {
      setRefreshing(false);
    }
  }

  function openNewMovement(planId?: string) {
    setActiveTab("MOVEMENTS");
    setExternalMovementRequest((prev) => ({
      kind: "new",
      planId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }

  function openReconcile(planId: string) {
    setActiveTab("MOVEMENTS");
    setExternalMovementRequest((prev) => ({
      kind: "reconcile",
      planId,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }

  async function handleConfirmRecurring(item: DueRecurringPeriod) {
    const key = `${item.planId}:${item.periodKey}`;
    setConfirmingKey(key);
    setActionError(null);
    try {
      const res = await fetch("/api/pension/movements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "RECURRING_CONFIRM",
          planId: item.planId,
          periodKey: item.periodKey,
          date: item.dateISO,
          employeeAmountBRL: item.missingEmployee ? item.employeeAmountBRL : 0,
          employerAmountBRL: item.missingEmployer ? item.employerAmountBRL : 0,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error ?? "Erro ao confirmar aporte recorrente.");
        return;
      }
      await reloadData(false);
    } catch {
      setActionError("Erro de conexão ao confirmar aporte recorrente.");
    } finally {
      setConfirmingKey(null);
    }
  }

  function openIncomeModal() {
    setIncomeError(null);
    setIncomeInput(
      data.pgblBenefit.annualTaxableIncomeBRL !== null
        ? String(data.pgblBenefit.annualTaxableIncomeBRL)
        : ""
    );
    setIncomeModalOpen(true);
  }

  async function handleSaveIncome(e: React.FormEvent) {
    e.preventDefault();
    setIncomeError(null);
    const trimmed = incomeInput.trim();
    const parsed = trimmed ? parseLocaleNumber(trimmed) : null;
    if (trimmed && (parsed === null || parsed <= 0)) {
      setIncomeError("Informe uma renda anual tributável maior que zero.");
      return;
    }

    setSavingIncome(true);
    try {
      const res = await fetch("/api/preferences/pension-income", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ annualTaxableIncomeBRL: parsed }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIncomeError(json.error || "Erro ao salvar renda tributável.");
        return;
      }
      setIncomeModalOpen(false);
      await reloadData(false, { emitAudit: false });
    } catch {
      setIncomeError("Erro de conexão ao salvar.");
    } finally {
      setSavingIncome(false);
    }
  }

  async function handleToggleArchive(plan: PensionPlanSummary) {
    setActionError(null);
    try {
      const res = await fetch(`/api/pension/plans/${plan.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: !plan.isArchived }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error ?? "Erro ao atualizar status do fundo.");
        return;
      }
      await reloadData(false);
    } catch {
      setActionError("Erro de conexão ao atualizar status do fundo.");
    }
  }

  async function handleDeletePlan() {
    if (!deletePlanTarget) return;
    setDeletingPlan(true);
    setDeletePlanError(null);
    try {
      const res = await fetch(`/api/pension/plans/${deletePlanTarget.id}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeletePlanError(json.error || "Não foi possível excluir o fundo.");
        return;
      }
      setDeletePlanTarget(null);
      await reloadData(false);
    } catch {
      setDeletePlanError("Erro de conexão ao excluir o fundo.");
    } finally {
      setDeletingPlan(false);
    }
  }

  const { totals, pgblBenefit } = data;
  const primaryPlan = activePlans[0] ?? data.plans[0] ?? null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
              Previdência
            </h1>
            {totals.latestQuotaDate && (
              <span className="hidden font-mono text-xs text-slate-400 tabular-nums sm:inline dark:text-slate-500">
                CVM {formatDateBR(totals.latestQuotaDate)}
              </span>
            )}
          </div>
          {totals.latestQuotaDate && (
            <p className="font-mono text-[11px] text-slate-400 tabular-nums sm:hidden dark:text-slate-500">
              Cota CVM {formatDateBR(totals.latestQuotaDate)}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => reloadData(true)}
            disabled={refreshing}
            title="Atualizar cotas da CVM"
            aria-label="Atualizar cotas da CVM"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
            />
          </button>

          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            title="Importar extrato (PDF / CSV)"
            aria-label="Importar extrato (PDF / CSV)"
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 sm:px-2.5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Importar</span>
          </button>

          {data.plans.length > 0 && (
            <button
              type="button"
              onClick={() => openNewMovement()}
              className="hidden h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 sm:inline-flex dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Lançamento
            </button>
          )}

          <button
            type="button"
            onClick={() => setPlanModal({ mode: "create" })}
            className="inline-flex h-8 items-center gap-1 rounded-xl bg-brand-600 px-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700 sm:px-3"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">Novo fundo</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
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

      {/* Empty State */}
      {data.plans.length === 0 ? (
        <section className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center shadow-2xs dark:border-slate-700 dark:bg-slate-900">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-400">
            <Landmark className="h-6 w-6" />
          </span>
          <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
            Acompanhe sua Previdência Privada sem distorcer sua carteira
          </h2>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Cadastre seus fundos PGBL ou VGBL pelo CNPJ para atualizar cotas
            automaticamente via Dados Abertos da CVM, importe o histórico direto
            do extrato em PDF ou CSV e acompanhe a dedução fiscal de 12% e a
            tabela regressiva.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setPlanModal({ mode: "create" })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" />
              Cadastrar primeiro fundo
            </button>
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-4 w-4" />
              Importar extrato (PDF / CSV)
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Historical CVM Backfill Progress Pill */}
          {data.pendingBackfillMonthsCount > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-cyan-200 bg-cyan-50/70 px-3.5 py-2 text-xs text-cyan-900 dark:border-cyan-900/60 dark:bg-cyan-950/30 dark:text-cyan-200">
              <span className="min-w-0 truncate">
                Sincronizando histórico da CVM ({data.pendingBackfillMonthsCount}{" "}
                {data.pendingBackfillMonthsCount === 1 ? "mês" : "meses"}{" "}
                restantes).
              </span>
              <button
                type="button"
                disabled={refreshing}
                onClick={() => reloadData(true)}
                className="shrink-0 font-semibold text-cyan-700 hover:underline disabled:opacity-50 dark:text-cyan-300"
              >
                Sincronizar mais
              </button>
            </div>
          )}

          {/* Consolidated KPI Strip */}
          <CompactKpiStrip
            columns={4}
            items={[
              {
                id: "gross",
                label: "Saldo Bruto",
                value: maskBRL(totals.grossBalanceBRL, isPrivate),
                icon: (
                  <Landmark className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />
                ),
                subtext: `Líquido est.: ${maskBRL(totals.netBalanceBRL, isPrivate)}`,
                highlighted: true,
              },
              {
                id: "pocket",
                label: "Seu Bolso",
                value: maskBRL(totals.employeeContributedBRL, isPrivate),
                icon: (
                  <Wallet className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                ),
                subtext:
                  totals.employeeContributedBRL > 0
                    ? `Retorno: ${totals.pocketReturnPct >= 0 ? "+" : ""}${formatPct(totals.pocketReturnPct, 1)}`
                    : "Total aportado por você",
              },
              {
                id: "employer",
                label: "Match Empresa",
                value: maskBRL(totals.employerContributedBRL, isPrivate),
                icon: (
                  <Building2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ),
                subtext:
                  totals.unvestedEmployerBRL > 0
                    ? `Vested: ${maskBRL(totals.vestedBalanceBRL, isPrivate)}`
                    : totals.monthlyAutoEmployerBRL > 0
                      ? `+${maskBRL(totals.monthlyAutoEmployerBRL, isPrivate)}/mês`
                      : "Contrapartida acumulada",
                valueClassName:
                  totals.employerContributedBRL > 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : undefined,
              },
              {
                id: "return",
                label: "Rendimento",
                value: maskSignedBRL(totals.fundReturnBRL, isPrivate),
                icon:
                  totals.fundReturnBRL >= 0 ? (
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <TrendingDown className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  ),
                subtext: `${totals.fundReturnPct >= 0 ? "+" : ""}${formatPct(totals.fundReturnPct, 1)} sobre aportes`,
                valueClassName:
                  totals.fundReturnBRL >= 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400",
              },
            ]}
          />

          {/* Single-Row Mobile Tabs */}
          <div
            role="tablist"
            aria-label="Seções da Previdência"
            className="grid w-full grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:w-96 dark:border-slate-800 dark:bg-slate-900"
          >
            {(
              [
                { id: "OVERVIEW", label: "Visão Geral" },
                { id: "MOVEMENTS", label: "Lançamentos" },
                { id: "SIMULATOR", label: "Simulador" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "rounded-lg px-2 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors",
                  activeTab === tab.id
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* TAB 1: OVERVIEW */}
          {activeTab === "OVERVIEW" && (
            <div className="space-y-4">
              {/* Pending Manual-Confirm Recurring Banner */}
              {data.pendingRecurring.length > 0 && (
                <div className="rounded-2xl border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-900/60 dark:bg-brand-950/30">
                  <div className="flex items-center gap-2 text-xs font-bold text-brand-900 dark:text-brand-200">
                    <CalendarClock className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                    Aportes recorrentes aguardando confirmação
                  </div>
                  <div className="mt-2.5 space-y-2">
                    {data.pendingRecurring.map((item) => {
                      const key = `${item.planId}:${item.periodKey}`;
                      const isBusy = confirmingKey === key;
                      return (
                        <div
                          key={key}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200/70 bg-white px-3 py-2 text-xs dark:border-brand-900/40 dark:bg-slate-900"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {item.planName} ·{" "}
                              <span className="font-mono">{item.periodKey}</span>
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                              {item.missingEmployee &&
                                `Você: ${maskBRL(item.employeeAmountBRL, isPrivate)}`}
                              {item.missingEmployee &&
                                item.missingEmployer &&
                                " · "}
                              {item.missingEmployer &&
                                `Empresa: ${maskBRL(item.employerAmountBRL, isPrivate)}`}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleConfirmRecurring(item)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            Confirmar
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* PGBL 12% Deduction Thermometer */}
              {pgblBenefit.hasPgblPlans && (
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Termômetro PGBL {pgblBenefit.year} (teto de 12%)
                      </h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Considera apenas seus aportes próprios (o match da
                        empresa não entra na dedução de IR).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openIncomeModal}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Pencil className="h-3 w-3" />
                      {pgblBenefit.annualTaxableIncomeBRL !== null
                        ? "Editar renda anual"
                        : "Informar renda anual"}
                    </button>
                  </div>

                  {pgblBenefit.deductibleCapBRL !== null ? (
                    <div className="mt-3 space-y-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          Aportado em {pgblBenefit.year}:{" "}
                          <strong className="font-bold text-slate-900 dark:text-slate-100">
                            {maskBRL(
                              pgblBenefit.employeeContributedYtdBRL,
                              isPrivate
                            )}
                          </strong>{" "}
                          de{" "}
                          <strong>
                            {maskBRL(pgblBenefit.deductibleCapBRL, isPrivate)}
                          </strong>
                        </span>
                        <span className="font-mono text-xs font-bold text-cyan-700 tabular-nums dark:text-cyan-400">
                          {formatPct(pgblBenefit.currentCoveragePct ?? 0, 1)}
                          {pgblBenefit.projectedCoveragePct !== null &&
                            pgblBenefit.scheduledRemainingThisYearBRL > 0 && (
                              <span className="ml-1.5 font-normal text-slate-400">
                                (proj. dez:{" "}
                                {formatPct(pgblBenefit.projectedCoveragePct, 0)})
                              </span>
                            )}
                        </span>
                      </div>

                      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        {pgblBenefit.projectedCoveragePct !== null && (
                          <div
                            className="absolute inset-y-0 left-0 rounded-full bg-cyan-300/70 dark:bg-cyan-700/60"
                            style={{
                              width: `${Math.min(100, Math.max(0, pgblBenefit.projectedCoveragePct))}%`,
                            }}
                          />
                        )}
                        <div
                          className="relative h-full rounded-full bg-cyan-600 transition-[width] dark:bg-cyan-400"
                          style={{
                            width: `${Math.min(100, Math.max(0, pgblBenefit.currentCoveragePct ?? 0))}%`,
                          }}
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2 pt-1 text-[11px] sm:grid-cols-3">
                        <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
                          <span className="block text-slate-500 dark:text-slate-400">
                            Projetado até 31/12
                          </span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums dark:text-slate-100">
                            {maskBRL(
                              pgblBenefit.projectedYearEndEmployeeBRL,
                              isPrivate
                            )}
                          </span>
                        </div>
                        <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
                          <span className="block text-slate-500 dark:text-slate-400">
                            Falta p/ completar 12%
                          </span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums dark:text-slate-100">
                            {pgblBenefit.projectedGapToCapBRL !== null &&
                            pgblBenefit.projectedGapToCapBRL > 0
                              ? maskBRL(
                                  pgblBenefit.projectedGapToCapBRL,
                                  isPrivate
                                )
                              : "Teto atingido"}
                          </span>
                        </div>
                        <div className="rounded-xl bg-emerald-50/70 px-3 py-2 dark:bg-emerald-950/30">
                          <span className="block text-emerald-700 dark:text-emerald-400">
                            Economia est. IR (27,5%)
                          </span>
                          <span className="font-mono font-bold text-emerald-800 tabular-nums dark:text-emerald-300">
                            {maskBRL(
                              pgblBenefit.estimatedIrSavingsProjectedBRL ?? 0,
                              isPrivate
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs dark:bg-slate-800/50">
                      <span className="text-slate-600 dark:text-slate-300">
                        Você já aportou{" "}
                        <strong className="font-mono tabular-nums">
                          {maskBRL(
                            pgblBenefit.employeeContributedYtdBRL,
                            isPrivate
                          )}
                        </strong>{" "}
                        em PGBL neste ano. Informe sua renda anual tributável
                        para calcular o teto de 12% e a economia de IR.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Historical Evolution Chart */}
              {chartSeries.length > 0 && (
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Evolução da Previdência
                    </h2>
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold dark:bg-slate-800">
                      {RANGE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setRange(opt.value)}
                          className={cn(
                            "rounded-md px-2 py-1 transition-colors",
                            range === opt.value
                              ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100"
                              : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <ZoomableChartContainer
                    containerRef={chartZoom.containerRef}
                    isZoomed={chartZoom.isZoomed}
                    isInteracting={chartZoom.isInteracting}
                    rangeLabel={chartZoom.rangeLabel}
                    onResetZoom={chartZoom.resetZoom}
                    mobileReadout={
                      <PensionMobileReadout
                        point={chartZoom.displayPoint}
                        isPointActive={chartZoom.isPointActive}
                        isPrivate={isPrivate}
                      />
                    }
                    className="h-60 sm:h-68"
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={chartZoom.visibleData}
                        margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                        {...chartZoom.chartEventHandlers}
                      >
                        <defs>
                          <linearGradient
                            id="pensionEvoGrad"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="5%"
                              stopColor={themeCfg.chartPalette.pension}
                              stopOpacity={0.28}
                            />
                            <stop
                              offset="95%"
                              stopColor={themeCfg.chartPalette.pension}
                              stopOpacity={0.02}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke={themeCfg.chartPalette.grid}
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{
                            fontSize: 11,
                            fill: themeCfg.chartPalette.axisTick,
                          }}
                          tickLine={false}
                          axisLine={{ stroke: themeCfg.chartPalette.grid }}
                          minTickGap={22}
                        />
                        <YAxis
                          tick={{
                            fontSize: 11,
                            fill: themeCfg.chartPalette.axisTick,
                          }}
                          tickLine={false}
                          axisLine={false}
                          width={64}
                          tickFormatter={(val: number) =>
                            isPrivate ? MASKED_COMPACT : formatCompactBRL(val)
                          }
                        />
                        <Tooltip
                          wrapperStyle={{
                            pointerEvents: "none",
                            ...(chartZoom.isInteracting
                              ? { display: "none" }
                              : {}),
                          }}
                          content={
                            <PensionChartTooltip isPrivate={isPrivate} />
                          }
                        />
                        <Area
                          type="monotone"
                          dataKey="grossBalanceBRL"
                          name="Saldo Bruto"
                          stroke={themeCfg.chartPalette.pension}
                          strokeWidth={2.2}
                          fill="url(#pensionEvoGrad)"
                          dot={false}
                          isAnimationActive={
                            !chartZoom.isInteracting && !chartZoom.isZoomed
                          }
                        />
                        <Area
                          type="monotone"
                          dataKey="investedCostBRL"
                          name="Total Aportado"
                          stroke={themeCfg.chartPalette.cost}
                          strokeWidth={1.6}
                          strokeDasharray="5 4"
                          fill="none"
                          dot={false}
                          isAnimationActive={
                            !chartZoom.isInteracting && !chartZoom.isZoomed
                          }
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </ZoomableChartContainer>
                </div>
              )}

              {/* Fund Cards */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Meus Fundos ({activePlans.length})
                  </h2>
                  {archivedPlans.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowArchived((prev) => !prev)}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                    >
                      {showArchived
                        ? "Ocultar arquivados"
                        : `Mostrar arquivados (${archivedPlans.length})`}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                  {[
                    ...activePlans,
                    ...(showArchived ? archivedPlans : []),
                  ].map((plan) => (
                    <PensionFundCard
                      key={plan.id}
                      plan={plan}
                      isPrivate={isPrivate}
                      onEdit={() => setPlanModal({ mode: "edit", plan })}
                      onReconcile={() => openReconcile(plan.id)}
                      onAddMovement={() => openNewMovement(plan.id)}
                      onToggleArchive={() => handleToggleArchive(plan)}
                      onDelete={() => {
                        setDeletePlanError(null);
                        setDeletePlanTarget(plan);
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: MOVEMENTS */}
          {activeTab === "MOVEMENTS" && (
            <PensionMovementsTab
              plans={data.plans}
              movements={data.movements}
              todayISO={data.todayISO}
              isPrivate={isPrivate}
              onMutated={() => reloadData(false)}
              onOpenImport={() => setImportModalOpen(true)}
              externalModalRequest={externalMovementRequest}
            />
          )}

          {/* TAB 3: SIMULATOR */}
          {activeTab === "SIMULATOR" && (
            <PensionSimulatorTab
              initialBalanceBRL={totals.grossBalanceBRL}
              initialCostBasisBRL={totals.totalContributedBRL}
              defaultEmployeeMonthlyBRL={totals.monthlyAutoEmployeeBRL}
              defaultEmployerMonthlyBRL={totals.monthlyAutoEmployerBRL}
              defaultIpcaPct={data.ipcaAnnualPct}
              defaultPlanType={primaryPlan?.planType ?? "PGBL"}
              defaultTaxRegime={primaryPlan?.taxRegime ?? "REGRESSIVE"}
              isPrivate={isPrivate}
            />
          )}
        </>
      )}

      {/* Create / Edit Plan Modal */}
      {planModal && (
        <PensionPlanModal
          mode={planModal.mode}
          plan={planModal.mode === "edit" ? planModal.plan : null}
          todayISO={data.todayISO}
          onClose={() => setPlanModal(null)}
          onSaved={() => reloadData(true)}
        />
      )}

      {/* Statement Importer Modal */}
      {importModalOpen && (
        <PensionImportModal
          existingPlans={data.plans}
          isPrivate={isPrivate}
          onClose={() => setImportModalOpen(false)}
          onImported={() => reloadData(true)}
        />
      )}

      {/* PGBL Annual Income Modal */}
      {incomeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Renda Bruta Tributável Anual
              </h3>
              <button
                type="button"
                onClick={() => setIncomeModalOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Usada apenas para calcular o teto de dedução de 12% do PGBL (não
              inclua 13º salário nem PLR, pois têm tributação exclusiva).
            </p>
            <form onSubmit={handleSaveIncome} className="mt-3 space-y-3">
              {incomeError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {incomeError}
                </p>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Renda anual tributável (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={incomeInput}
                  onChange={(e) => setIncomeInput(e.target.value)}
                  placeholder="Ex.: 180000"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIncomeModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingIncome}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                >
                  {savingIncome && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Plan Confirmation Modal */}
      {deletePlanTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Excluir fundo?
            </h3>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Deseja excluir <strong>{deletePlanTarget.name}</strong>? Fundos
              que já possuem lançamentos devem ser arquivados para preservar o
              histórico.
            </p>
            {deletePlanError && (
              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {deletePlanError}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletePlanTarget(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingPlan}
                onClick={handleDeletePlan}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deletingPlan && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PensionFundCard({
  plan,
  isPrivate,
  onEdit,
  onReconcile,
  onAddMovement,
  onToggleArchive,
  onDelete,
}: {
  plan: PensionPlanSummary;
  isPrivate: boolean;
  onEdit: () => void;
  onReconcile: () => void;
  onAddMovement: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
}) {
  const isGainPositive = plan.fundReturnBRL >= 0;

  return (
    <article
      className={cn(
        "rounded-2xl border bg-white p-4 shadow-2xs dark:bg-slate-900",
        plan.isArchived
          ? "border-dashed border-slate-300 opacity-75 dark:border-slate-700"
          : "border-slate-200/80 dark:border-slate-800"
      )}
    >
      {/* Top Row: Name + Badges */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
              {plan.name}
            </h3>
            <span className="rounded-md bg-cyan-50 px-1.5 py-0.5 text-[10px] font-bold text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300">
              {PENSION_PLAN_TYPE_LABELS[plan.planType]}
            </span>
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {PENSION_TAX_REGIME_SHORT_LABELS[plan.taxRegime]}
            </span>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {plan.institution && <span>{plan.institution}</span>}
            {plan.isCorporate && (
              <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                <Building2 className="h-3 w-3" />
                {plan.employerName || "Empresarial"}
              </span>
            )}
            {plan.fundCnpjFormatted && (
              <span className="font-mono text-[10px] text-slate-400">
                {plan.fundCnpjFormatted}
              </span>
            )}
          </div>
        </div>

        {/* Auto vs Accumulated status badge */}
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
            plan.autoContributionEnabled
              ? "bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300"
              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
          )}
        >
          {plan.autoContributionEnabled ? (
            <>
              <Sparkles className="h-3 w-3" />
              Auto dia {plan.autoContributionDay}
            </>
          ) : (
            "Saldo acumulado"
          )}
        </span>
      </div>

      {/* Sync error warning */}
      {plan.quotaSyncError && (
        <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{plan.quotaSyncError}</span>
        </div>
      )}

      {/* Main Figures */}
      <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-3 dark:border-slate-800">
        <div>
          <span className="block text-[10px] font-medium text-slate-400 uppercase">
            Saldo Bruto
          </span>
          <span className="font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {maskBRL(plan.grossBalanceBRL, isPrivate)}
          </span>
          <span className="block font-mono text-[10px] text-slate-400 tabular-nums">
            Líq. {maskBRL(plan.netBalanceBRL, isPrivate)} (IR{" "}
            {formatPct(plan.effectiveIrRatePct, 0)})
          </span>
        </div>

        <div>
          <span className="block text-[10px] font-medium text-slate-400 uppercase">
            Rendimento
          </span>
          <span
            className={cn(
              "font-mono text-sm font-bold tabular-nums",
              isGainPositive
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            )}
          >
            {maskSignedBRL(plan.fundReturnBRL, isPrivate)}
          </span>
          <span className="block font-mono text-[10px] text-slate-400 tabular-nums">
            {plan.fundReturnPct >= 0 ? "+" : ""}
            {formatPct(plan.fundReturnPct, 1)}
            {plan.quotaReturn12mPct !== null &&
              ` · 12M ${plan.quotaReturn12mPct >= 0 ? "+" : ""}${formatPct(plan.quotaReturn12mPct, 1)}`}
          </span>
        </div>

        <div className="col-span-2 sm:col-span-1">
          <span className="block text-[10px] font-medium text-slate-400 uppercase">
            Cotas & Cota
          </span>
          <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums dark:text-slate-300">
            {isPrivate
              ? "••• cotas"
              : `${plan.totalShares.toLocaleString("pt-BR", { maximumFractionDigits: 4 })} cotas`}
          </span>
          <span className="block font-mono text-[10px] text-slate-400 tabular-nums">
            R${" "}
            {plan.latestQuota.toLocaleString("pt-BR", {
              minimumFractionDigits: 4,
              maximumFractionDigits: 6,
            })}
            {plan.latestQuotaDate && ` (${formatDateBR(plan.latestQuotaDate)})`}
          </span>
        </div>
      </div>

      {/* Pocket vs Employer line */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
        <span>
          Bolso:{" "}
          <strong className="text-slate-800 dark:text-slate-200">
            {maskBRL(plan.employeeContributedBRL, isPrivate)}
          </strong>
        </span>
        {plan.employerContributedBRL > 0 && (
          <span>
            Empresa:{" "}
            <strong className="text-emerald-700 dark:text-emerald-400">
              {maskBRL(plan.employerContributedBRL, isPrivate)}
            </strong>
            {plan.vestingPct < 100 && ` (vesting ${plan.vestingPct}%)`}
          </span>
        )}
      </div>

      {/* Regressive IR Ladder */}
      {plan.taxRegime === "REGRESSIVE" && plan.taxBuckets.length > 0 && (
        <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <span className="font-semibold text-slate-500 uppercase dark:text-slate-400">
              Escada IR Regressivo
            </span>
            {plan.nextStepDown && (
              <span className="font-mono text-cyan-700 tabular-nums dark:text-cyan-400">
                Cai p/ {Math.round(plan.nextStepDown.nextRate * 100)}% em{" "}
                {formatDateBR(plan.nextStepDown.date)}
              </span>
            )}
          </div>
          <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            {plan.taxBuckets.map((bucket, idx) => (
              <div
                key={bucket.label}
                className={cn(
                  "h-full",
                  BRACKET_COLORS[idx % BRACKET_COLORS.length]
                )}
                style={{ width: `${Math.max(2, bucket.sharePct)}%` }}
                title={`${bucket.label}: ${formatPct(bucket.sharePct, 1)}`}
              />
            ))}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] font-mono text-slate-500 tabular-nums dark:text-slate-400">
            {plan.taxBuckets.map((bucket) => (
              <span key={bucket.label}>
                {Math.round(bucket.rate * 100)}%:{" "}
                {formatPct(bucket.sharePct, 0)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Action Footer */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onAddMovement}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-slate-100 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Plus className="h-3 w-3" />
            Aporte
          </button>
          <button
            type="button"
            onClick={onReconcile}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-slate-100 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Scale className="h-3 w-3" />
            Conciliar
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onEdit}
            title="Editar fundo"
            aria-label={`Editar ${plan.name}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleArchive}
            title={plan.isArchived ? "Reativar fundo" : "Arquivar fundo"}
            aria-label={
              plan.isArchived
                ? `Reativar ${plan.name}`
                : `Arquivar ${plan.name}`
            }
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <Archive className="h-3.5 w-3.5" />
          </button>
          {plan.movementCount === 0 && (
            <button
              type="button"
              onClick={onDelete}
              title="Excluir fundo"
              aria-label={`Excluir ${plan.name}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
