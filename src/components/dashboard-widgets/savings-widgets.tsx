"use client";

import Link from "next/link";
import { PiggyBank, Shield, Target } from "lucide-react";
import {
  selectSavingsGoalsForWidget,
  type SavingsGoalsWidgetOptions,
  type SavingsSummaryWidgetOptions,
} from "@/lib/domain/dashboard-config";
import type { SavingsHomeSummary } from "@/lib/savings-loader";
import { formatPct } from "@/lib/domain/types";
import { maskBRL } from "@/lib/privacy";
import { CopyableValue } from "@/components/copyable-value";
import { WidgetCard } from "@/components/dashboard-widgets/widget-card";

interface SavingsSummaryWidgetProps {
  savingsSummary: SavingsHomeSummary;
  options: SavingsSummaryWidgetOptions;
  isPrivate: boolean;
  spanFull?: boolean;
}

export function SavingsSummaryWidget({
  savingsSummary,
  options,
  isPrivate,
  spanFull = false,
}: SavingsSummaryWidgetProps) {
  const reserveGoal = savingsSummary.emergencyReserveGoal;

  return (
    <WidgetCard
      pillar="TOMORROW"
      title="Caixinhas"
      icon={<PiggyBank className="h-4 w-4" />}
      href="/caixinhas"
      linkLabel="Ver caixinhas"
      spanFull={spanFull}
    >
      {savingsSummary.activeGoals.length > 0 ? (
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total guardado ({savingsSummary.activeGoals.length}{" "}
                {savingsSummary.activeGoals.length === 1 ? "ativa" : "ativas"})
              </p>
              <p className="mt-0.5 truncate font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
                <CopyableValue
                  value={savingsSummary.totalActiveBalanceBRL}
                  display={maskBRL(
                    savingsSummary.totalActiveBalanceBRL,
                    isPrivate
                  )}
                  isPrivate={isPrivate}
                  label="Total guardado"
                />
              </p>
            </div>

            {options.showMonthlyTarget &&
              savingsSummary.totalRequiredMonthlyBRL > 0 && (
                <div className="shrink-0 text-right">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Meta / mês
                  </p>
                  <p className="mt-0.5 font-mono text-xs font-bold text-teal-700 tabular-nums dark:text-teal-400">
                    <CopyableValue
                      value={savingsSummary.totalRequiredMonthlyBRL}
                      display={maskBRL(
                        savingsSummary.totalRequiredMonthlyBRL,
                        isPrivate
                      )}
                      isPrivate={isPrivate}
                      label="Meta mensal das caixinhas"
                    />
                  </p>
                </div>
              )}
          </div>

          {options.showEmergencyReserveBar && reserveGoal && (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                <span className="inline-flex min-w-0 items-center gap-1 font-medium">
                  <Shield className="h-3 w-3 shrink-0 text-teal-600 dark:text-teal-400" />
                  <span className="truncate">{reserveGoal.name}</span>
                </span>
                <span className="shrink-0 font-mono font-semibold text-slate-700 dark:text-slate-300">
                  {reserveGoal.targetAmount !== null ? (
                    <>
                      {formatPct(reserveGoal.progressPct ?? 0, 0)} (
                      <CopyableValue
                        value={reserveGoal.currentBalanceBRL}
                        display={maskBRL(
                          reserveGoal.currentBalanceBRL,
                          isPrivate
                        )}
                        isPrivate={isPrivate}
                        label={reserveGoal.name}
                      />
                      )
                    </>
                  ) : (
                    <CopyableValue
                      value={reserveGoal.currentBalanceBRL}
                      display={maskBRL(
                        reserveGoal.currentBalanceBRL,
                        isPrivate
                      )}
                      isPrivate={isPrivate}
                      label={reserveGoal.name}
                    />
                  )}
                </span>
              </div>
              {reserveGoal.targetAmount !== null && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-teal-500 transition-[width]"
                    style={{
                      width: `${Math.min(100, Math.max(0, reserveGoal.progressPct ?? 0))}%`,
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Nenhuma caixinha criada ainda.</span>
          <Link
            href="/caixinhas"
            className="shrink-0 font-semibold text-teal-700 hover:underline dark:text-teal-400"
          >
            Criar →
          </Link>
        </div>
      )}
    </WidgetCard>
  );
}

interface SavingsGoalsWidgetProps {
  savingsSummary: SavingsHomeSummary;
  options: SavingsGoalsWidgetOptions;
  isPrivate: boolean;
  spanFull?: boolean;
}

export function SavingsGoalsWidget({
  savingsSummary,
  options,
  isPrivate,
  spanFull = false,
}: SavingsGoalsWidgetProps) {
  const selection = selectSavingsGoalsForWidget(
    savingsSummary.activeGoals,
    options
  );

  return (
    <WidgetCard
      pillar="TOMORROW"
      title="Progresso das Caixinhas"
      icon={<Target className="h-4 w-4" />}
      href="/caixinhas"
      linkLabel="Ver caixinhas"
      spanFull={spanFull}
    >
      {savingsSummary.activeGoals.length === 0 ? (
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Nenhuma caixinha criada ainda.</span>
          <Link
            href="/caixinhas"
            className="shrink-0 font-semibold text-teal-700 hover:underline dark:text-teal-400"
          >
            Criar →
          </Link>
        </div>
      ) : selection.goals.length === 0 ? (
        <p className="py-2 text-xs text-slate-500 dark:text-slate-400">
          Nenhuma caixinha ativa corresponde aos filtros configurados.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="space-y-2.5">
            {selection.goals.map((goal) => {
              const hasTarget =
                goal.targetAmount !== null && goal.progressPct !== null;
              return (
                <div key={goal.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex min-w-0 items-center gap-1 font-medium text-slate-800 dark:text-slate-200">
                      {goal.isEmergencyReserve && (
                        <Shield className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                      )}
                      <span className="truncate">{goal.name}</span>
                    </span>

                    <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
                      <CopyableValue
                        value={goal.currentBalanceBRL}
                        display={maskBRL(goal.currentBalanceBRL, isPrivate)}
                        isPrivate={isPrivate}
                        label={goal.name}
                        className="font-bold text-slate-900 dark:text-slate-100"
                      />
                      {hasTarget ? (
                        <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                          {formatPct(goal.progressPct ?? 0, 0)}
                        </span>
                      ) : (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          Sem meta
                        </span>
                      )}
                    </div>
                  </div>

                  {hasTarget && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-teal-500 transition-[width]"
                        style={{
                          width: `${Math.min(100, Math.max(0, goal.progressPct ?? 0))}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {selection.hiddenCount > 0 && (
            <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
              <Link
                href="/caixinhas"
                className="text-[11px] font-semibold text-slate-500 transition-colors hover:text-teal-700 dark:text-slate-400 dark:hover:text-teal-400"
              >
                +{selection.hiddenCount}{" "}
                {selection.hiddenCount === 1 ? "caixinha" : "caixinhas"} em
                Caixinhas →
              </Link>
            </div>
          )}
        </div>
      )}
    </WidgetCard>
  );
}
