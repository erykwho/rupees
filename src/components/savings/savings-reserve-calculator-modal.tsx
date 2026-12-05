"use client";

import { Plus, Shield, Sparkles, Trash2, Wallet } from "lucide-react";
import {
  evaluateEmergencyReserveCalculator,
  type EmergencyReserveScenario,
} from "@/lib/domain/savings";
import { CopyableValue } from "@/components/copyable-value";
import { Modal } from "@/components/ui/modal";
import { maskBRL } from "@/lib/privacy";

function parseBrDecimal(raw: string): number {
  const cleaned = raw.trim().replace(/\./g, "").replace(",", ".");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export interface SavingsReserveCalculatorModalProps {
  open: boolean;
  onClose: () => void;
  savingCalc: boolean;
  calcMonthlyExpense: string;
  onChangeMonthlyExpense: (value: string) => void;
  calcScenarios: EmergencyReserveScenario[];
  onChangeScenarios: React.Dispatch<
    React.SetStateAction<EmergencyReserveScenario[]>
  >;
  hasEmergencyReserveGoal: boolean;
  isPrivate: boolean;
  onSave: (applyToReserveGoal: boolean) => void;
}

export function SavingsReserveCalculatorModal({
  open,
  onClose,
  savingCalc,
  calcMonthlyExpense,
  onChangeMonthlyExpense,
  calcScenarios,
  onChangeScenarios,
  hasEmergencyReserveGoal,
  isPrivate,
  onSave,
}: SavingsReserveCalculatorModalProps) {
  const expense = parseBrDecimal(calcMonthlyExpense);
  const liveCalcPreview = evaluateEmergencyReserveCalculator({
    monthlyExpenseBRL: Number.isFinite(expense) ? expense : 0,
    scenarios: calcScenarios,
  });

  function addCalculatorScenario() {
    onChangeScenarios((prev) => [
      ...prev,
      {
        id: `scenario-${Date.now()}`,
        label: "Novo evento",
        mode: "FIXED",
        months: null,
        fixedAmount: 0,
      },
    ]);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Calculadora da Reserva de Emergência"
      icon={<Shield className="h-4 w-4 text-teal-600 dark:text-teal-400" />}
      size="lg"
      mobileVariant="sheet"
      preventClose={savingCalc}
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
            Gasto mensal médio (R$)
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={calcMonthlyExpense}
            onChange={(e) => onChangeMonthlyExpense(e.target.value)}
            placeholder="20000"
            className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 font-mono text-base sm:text-sm text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Eventos para proteger (meta = maior cenário)
            </span>
            <button
              type="button"
              onClick={addCalculatorScenario}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              <Plus className="h-3.5 w-3.5" />
              Cenário
            </button>
          </div>

          {calcScenarios.map((scenario, idx) => {
            const evaluated = liveCalcPreview.scenarios[idx];
            return (
              <div
                key={scenario.id}
                className="space-y-2 rounded-xl border border-slate-200/80 p-3 dark:border-slate-800"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={scenario.label}
                    onChange={(e) =>
                      onChangeScenarios((prev) =>
                        prev.map((s, i) =>
                          i === idx ? { ...s, label: e.target.value } : s
                        )
                      )
                    }
                    className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-base sm:text-sm font-medium text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  {calcScenarios.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeScenarios((prev) =>
                          prev.filter((_, i) => i !== idx)
                        )
                      }
                      aria-label="Remover cenário"
                      className="rounded-lg p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={scenario.mode}
                    onChange={(e) => {
                      const nextMode = e.target.value as "MONTHS" | "FIXED";
                      onChangeScenarios((prev) =>
                        prev.map((s, i) =>
                          i === idx
                            ? {
                                ...s,
                                mode: nextMode,
                                months:
                                  nextMode === "MONTHS" ? (s.months ?? 6) : null,
                                fixedAmount:
                                  nextMode === "FIXED"
                                    ? (s.fixedAmount ?? 0)
                                    : null,
                              }
                            : s
                        )
                      );
                    }}
                    className="h-8 min-w-0 rounded-lg border border-slate-200 bg-white px-2 text-base sm:text-sm text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="MONTHS">Meses de gasto</option>
                    <option value="FIXED">Valor fixo (R$)</option>
                  </select>

                  {scenario.mode === "MONTHS" ? (
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={scenario.months ?? 0}
                      onChange={(e) =>
                        onChangeScenarios((prev) =>
                          prev.map((s, i) =>
                            i === idx
                              ? { ...s, months: Number(e.target.value) || 0 }
                              : s
                          )
                        )
                      }
                      className="h-8 w-20 min-w-0 rounded-lg border border-slate-200 bg-white px-2 font-mono text-base sm:text-sm text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  ) : (
                    <input
                      type="number"
                      min={0}
                      step="100"
                      value={scenario.fixedAmount ?? 0}
                      onChange={(e) =>
                        onChangeScenarios((prev) =>
                          prev.map((s, i) =>
                            i === idx
                              ? {
                                  ...s,
                                  fixedAmount: Number(e.target.value) || 0,
                                }
                              : s
                          )
                        )
                      }
                      className="h-8 w-28 min-w-0 rounded-lg border border-slate-200 bg-white px-2 font-mono text-base sm:text-sm text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  )}

                  <CopyableValue
                    value={evaluated?.computedAmountBRL ?? 0}
                    display={maskBRL(
                      evaluated?.computedAmountBRL ?? 0,
                      isPrivate
                    )}
                    isPrivate={isPrivate}
                    label={scenario.label || "Cenário da reserva"}
                    className="ml-auto font-mono text-xs font-bold text-slate-800 tabular-nums dark:text-slate-200"
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-3 dark:border-teal-900/60 dark:bg-teal-950/30">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span className="text-xs font-semibold text-teal-900 dark:text-teal-200">
              Valor máximo da reserva
            </span>
          </div>
          <CopyableValue
            value={liveCalcPreview.recommendedTargetBRL}
            display={maskBRL(liveCalcPreview.recommendedTargetBRL, isPrivate)}
            isPrivate={isPrivate}
            label="Valor máximo da reserva"
            className="font-mono text-base font-bold text-teal-800 tabular-nums dark:text-teal-300"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => onSave(false)}
            disabled={savingCalc}
            className="h-9 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Salvar cálculo
          </button>
          {hasEmergencyReserveGoal && (
            <button
              type="button"
              onClick={() => onSave(true)}
              disabled={
                savingCalc || liveCalcPreview.recommendedTargetBRL <= 0
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              <Wallet className="h-3.5 w-3.5" />
              Aplicar na Reserva
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
