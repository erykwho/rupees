"use client";

import Link from "next/link";
import { CalendarCheck2, CheckCircle2, ClipboardList } from "lucide-react";
import {
  buildMonthlyPendingSnapshot,
  type MonthlyPendingWidgetOptions,
  type MonthlySummaryMetricKey,
  type MonthlySummaryWidgetOptions,
} from "@/lib/domain/dashboard-config";
import {
  formatMonthShortPtBR,
  type MonthlyBudgetSummary,
} from "@/lib/domain/monthly-budget";
import type { MonthlyBudgetHomeSummary } from "@/lib/monthly-budget-loader";
import { maskBRL } from "@/lib/privacy";
import { cn } from "@/lib/utils";
import { CopyableValue } from "@/components/copyable-value";
import { WidgetCard } from "@/components/dashboard-widgets/widget-card";

import { roundMoney } from "@/lib/domain/savings";

interface MonthlySummaryWidgetProps {
  monthlySummary: MonthlyBudgetHomeSummary;
  options: MonthlySummaryWidgetOptions;
  isPrivate: boolean;
  spanFull?: boolean;
}

function formatSignedMetricBRL(value: number, isPrivate: boolean): string {
  if (isPrivate) return maskBRL(value, true);
  if (value > 0) return `+${maskBRL(value, false)}`;
  if (value < 0) return `−${maskBRL(Math.abs(value), false)}`;
  return maskBRL(0, false);
}

function resolveMonthlyMetric(
  key: MonthlySummaryMetricKey,
  budget: MonthlyBudgetSummary,
  isPrivate: boolean
): { label: string; value: string; rawValue: number; toneClass: string } {
  switch (key) {
    case "monthlyResult": {
      const result =
        typeof budget.totals.monthlyResultBRL === "number"
          ? budget.totals.monthlyResultBRL
          : roundMoney(
              budget.totals.totalIncomeBRL - budget.totals.totalExpensesBRL
            );
      return {
        label: "Resultado do mês",
        value: formatSignedMetricBRL(result, isPrivate),
        rawValue: result,
        toneClass:
          result < 0
            ? "text-rose-600 dark:text-rose-400"
            : result > 0
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-slate-900 dark:text-slate-100",
      };
    }
    case "netSavingsFlow": {
      const netFlow =
        typeof budget.totals.netSavingsFlowBRL === "number"
          ? budget.totals.netSavingsFlowBRL
          : roundMoney(
              budget.totals.plannedInvestmentsBRL -
                budget.totals.totalSavingsWithdrawalsBRL
            );
      return {
        label: "Aporte líquido",
        value: formatSignedMetricBRL(netFlow, isPrivate),
        rawValue: netFlow,
        toneClass:
          netFlow < 0
            ? "text-amber-700 dark:text-amber-400"
            : netFlow > 0
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-slate-900 dark:text-slate-100",
      };
    }
    case "totalExpenses":
      return {
        label: "Despesas do mês",
        value: maskBRL(budget.totals.totalExpensesBRL, isPrivate),
        rawValue: budget.totals.totalExpensesBRL,
        toneClass: "text-slate-900 dark:text-slate-100",
      };
    case "realAvailableCash":
      return {
        label: "Caixa disponível",
        value: maskBRL(budget.totals.realAvailableCashBRL, isPrivate),
        rawValue: budget.totals.realAvailableCashBRL,
        toneClass: "text-slate-900 dark:text-slate-100",
      };
    case "pendingExpenses":
      return {
        label: "Falta pagar",
        value: maskBRL(budget.totals.pendingExpensesBRL, isPrivate),
        rawValue: budget.totals.pendingExpensesBRL,
        toneClass:
          budget.totals.pendingExpensesBRL > 0
            ? "text-rose-600 dark:text-rose-400"
            : "text-slate-900 dark:text-slate-100",
      };
    case "finalSurplus":
      return {
        label: "Saldo projetado",
        value: maskBRL(budget.totals.finalSurplusBRL, isPrivate),
        rawValue: budget.totals.finalSurplusBRL,
        toneClass:
          budget.totals.finalSurplusBRL < 0
            ? "text-rose-600 dark:text-rose-400"
            : "text-emerald-700 dark:text-emerald-400",
      };
    case "checkingBalance":
      return {
        label: "Saldo em conta",
        value: maskBRL(budget.checkingBalance, isPrivate),
        rawValue: budget.checkingBalance,
        toneClass: "text-slate-900 dark:text-slate-100",
      };
    case "netIncome":
      return {
        label: "Receita líquida",
        value: maskBRL(budget.totals.netIncomeBRL, isPrivate),
        rawValue: budget.totals.netIncomeBRL,
        toneClass: "text-slate-900 dark:text-slate-100",
      };
    case "pendingInvestments":
      return {
        label: "Aportes pendentes",
        value: maskBRL(budget.totals.pendingInvestmentsBRL, isPrivate),
        rawValue: budget.totals.pendingInvestmentsBRL,
        toneClass:
          budget.totals.pendingInvestmentsBRL > 0
            ? "text-amber-700 dark:text-amber-400"
            : "text-slate-900 dark:text-slate-100",
      };
    case "surplusBeforeInvestments":
      return {
        label: "Saldo pré-aportes",
        value: maskBRL(budget.totals.surplusBeforeInvestmentsBRL, isPrivate),
        rawValue: budget.totals.surplusBeforeInvestmentsBRL,
        toneClass:
          budget.totals.surplusBeforeInvestmentsBRL < 0
            ? "text-rose-600 dark:text-rose-400"
            : "text-slate-900 dark:text-slate-100",
      };
  }
}

function getMetricGridClass(count: number): string {
  if (count === 1) return "grid-cols-1";
  if (count === 2 || count === 4) return "grid-cols-2";
  if (count === 3) return "grid-cols-3";
  return "grid-cols-2 sm:grid-cols-3";
}

export function MonthlySummaryWidget({
  monthlySummary,
  options,
  isPrivate,
  spanFull = false,
}: MonthlySummaryWidgetProps) {
  const activeBudget = monthlySummary.budget;
  const monthLabel = activeBudget
    ? activeBudget.labelShort
    : formatMonthShortPtBR(
        monthlySummary.currentYear,
        monthlySummary.currentMonth
      );

  return (
    <WidgetCard
      pillar="TODAY"
      title={monthLabel}
      icon={<CalendarCheck2 className="h-4 w-4" />}
      href="/mes"
      linkLabel="Abrir mês"
      spanFull={spanFull}
    >
      {activeBudget ? (
        <div
          className={cn(
            "grid gap-x-2.5 gap-y-3",
            getMetricGridClass(options.metrics.length)
          )}
        >
          {options.metrics.map((metricKey) => {
            const metric = resolveMonthlyMetric(
              metricKey,
              activeBudget,
              isPrivate
            );
            return (
              <div key={metricKey} className="min-w-0">
                <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {metric.label}
                </p>
                <p
                  className={cn(
                    "mt-0.5 truncate font-mono text-sm font-bold tabular-nums",
                    metric.toneClass
                  )}
                >
                  <CopyableValue
                    value={metric.rawValue}
                    display={metric.value}
                    isPrivate={isPrivate}
                    label={metric.label}
                  />
                </p>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Nenhum controle mensal iniciado ainda.</span>
          <Link
            href="/mes"
            className="shrink-0 font-semibold text-brand-700 hover:underline dark:text-brand-400"
          >
            Iniciar →
          </Link>
        </div>
      )}
    </WidgetCard>
  );
}

interface MonthlyPendingWidgetProps {
  monthlySummary: MonthlyBudgetHomeSummary;
  options: MonthlyPendingWidgetOptions;
  isPrivate: boolean;
  spanFull?: boolean;
}

export function MonthlyPendingWidget({
  monthlySummary,
  options,
  isPrivate,
  spanFull = false,
}: MonthlyPendingWidgetProps) {
  const activeBudget = monthlySummary.budget;
  const snapshot = activeBudget
    ? buildMonthlyPendingSnapshot(activeBudget, options)
    : null;

  return (
    <WidgetCard
      pillar="TODAY"
      title="Pendências do Mês"
      icon={<ClipboardList className="h-4 w-4" />}
      href="/mes"
      linkLabel="Abrir mês"
      spanFull={spanFull}
    >
      {!activeBudget ? (
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Nenhum controle mensal iniciado ainda.</span>
          <Link
            href="/mes"
            className="shrink-0 font-semibold text-brand-700 hover:underline dark:text-brand-400"
          >
            Iniciar →
          </Link>
        </div>
      ) : snapshot && snapshot.totalCount === 0 ? (
        <div className="flex items-center gap-2 py-2 text-xs text-slate-500 dark:text-slate-400">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>Tudo em dia em {activeBudget.labelShort}.</span>
        </div>
      ) : snapshot ? (
        <div className="space-y-3">
          {/* Separated category totals (never summing expenses + incomes together) */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {options.includeExpenses && snapshot.counts.expenses > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 font-medium text-rose-700 tabular-nums dark:bg-rose-950/50 dark:text-rose-300">
                <span>
                  {snapshot.counts.expenses}{" "}
                  {snapshot.counts.expenses === 1 ? "despesa" : "despesas"}
                </span>
                <span className="opacity-60">·</span>
                <CopyableValue
                  value={snapshot.totals.expensesBRL}
                  display={maskBRL(snapshot.totals.expensesBRL, isPrivate)}
                  isPrivate={isPrivate}
                  label="Despesas pendentes"
                  className="font-mono font-semibold"
                />
              </span>
            )}
            {options.includeIncomes && snapshot.counts.incomes > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 tabular-nums dark:bg-emerald-950/50 dark:text-emerald-300">
                <span>
                  {snapshot.counts.incomes}{" "}
                  {snapshot.counts.incomes === 1 ? "receita" : "receitas"}
                </span>
                <span className="opacity-60">·</span>
                <CopyableValue
                  value={snapshot.totals.incomesBRL}
                  display={maskBRL(snapshot.totals.incomesBRL, isPrivate)}
                  isPrivate={isPrivate}
                  label="Receitas pendentes"
                  className="font-mono font-semibold"
                />
              </span>
            )}
            {options.includeAllocations && snapshot.counts.allocations > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-700 tabular-nums dark:bg-amber-950/50 dark:text-amber-300">
                <span>
                  {snapshot.counts.allocations}{" "}
                  {snapshot.counts.allocations === 1
                    ? "alocação"
                    : "alocações"}
                </span>
                {snapshot.totals.allocationsBRL > 0 && (
                  <>
                    <span className="opacity-60">·</span>
                    <CopyableValue
                      value={snapshot.totals.allocationsBRL}
                      display={maskBRL(
                        snapshot.totals.allocationsBRL,
                        isPrivate
                      )}
                      isPrivate={isPrivate}
                      label="Alocações pendentes"
                      className="font-mono font-semibold"
                    />
                  </>
                )}
              </span>
            )}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {snapshot.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2.5 py-2 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
                      item.kind === "EXPENSE" &&
                        "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
                      item.kind === "INCOME" &&
                        "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
                      item.kind === "ALLOCATION" &&
                        (item.isWithdrawal
                          ? "bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300")
                    )}
                  >
                    {item.badgeLabel}
                  </span>
                  <span className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                    {item.name}
                  </span>
                </div>

                <CopyableValue
                  value={item.amountBRL}
                  display={maskBRL(item.amountBRL, isPrivate)}
                  isPrivate={isPrivate}
                  label={item.name}
                  className={cn(
                    "shrink-0 font-mono text-xs font-bold tabular-nums",
                    item.kind === "EXPENSE" &&
                      "text-rose-600 dark:text-rose-400",
                    item.kind === "INCOME" &&
                      "text-emerald-700 dark:text-emerald-400",
                    item.kind === "ALLOCATION" &&
                      "text-slate-800 dark:text-slate-200"
                  )}
                />
              </div>
            ))}
          </div>

          {snapshot.hiddenCount > 0 && (
            <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
              <Link
                href="/mes"
                className="text-[11px] font-semibold text-slate-500 transition-colors hover:text-brand-700 dark:text-slate-400 dark:hover:text-brand-400"
              >
                +{snapshot.hiddenCount}{" "}
                {snapshot.hiddenCount === 1 ? "pendência" : "pendências"} em
                Controle do Mês →
              </Link>
            </div>
          )}
        </div>
      ) : null}
    </WidgetCard>
  );
}
