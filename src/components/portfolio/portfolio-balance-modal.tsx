"use client";

import { AlertCircle, SlidersHorizontal } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { maskBRL } from "@/lib/privacy";

export interface PortfolioBalanceModalProps {
  ticker: string;
  currentValueBRL: number;
  isPrivate: boolean;
  newBalanceValue: string;
  onChangeBalanceValue: (value: string) => void;
  savingBalance: boolean;
  balanceError: string | null;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function PortfolioBalanceModal({
  ticker,
  currentValueBRL,
  isPrivate,
  newBalanceValue,
  onChangeBalanceValue,
  savingBalance,
  balanceError,
  onClose,
  onSubmit,
}: PortfolioBalanceModalProps) {
  return (
    <Modal
      open={true}
      onClose={onClose}
      title={`Saldo — ${ticker}`}
      icon={
        <SlidersHorizontal className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
      }
      size="sm"
      mobileVariant="sheet"
      preventClose={savingBalance}
    >
      <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
        Atual:{" "}
        <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
          {maskBRL(currentValueBRL, isPrivate)}
        </strong>
      </p>
      <form onSubmit={onSubmit} className="space-y-4">
        {balanceError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{balanceError}</span>
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Novo saldo (R$)
          </label>
          <input
            required
            type="number"
            step="0.01"
            min="0"
            value={newBalanceValue}
            onChange={(e) => onChangeBalanceValue(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-base font-semibold text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={savingBalance}
            className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {savingBalance ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
