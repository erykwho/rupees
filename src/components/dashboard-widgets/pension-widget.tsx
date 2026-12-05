"use client";

import Link from "next/link";
import { Landmark, Plus } from "lucide-react";
import type { PensionSummaryWidgetOptions } from "@/lib/domain/dashboard-config";
import type { PensionHomeSummary } from "@/lib/domain/pension";
import { formatPct } from "@/lib/domain/types";
import { WidgetCard } from "@/components/dashboard-widgets/widget-card";
import { CopyableValue } from "@/components/copyable-value";
import { maskBRL, maskSignedBRL } from "@/lib/privacy";
import { cn } from "@/lib/utils";

interface PensionSummaryWidgetProps {
  summary: PensionHomeSummary;
  options: PensionSummaryWidgetOptions;
  isPrivate: boolean;
  spanFull?: boolean;
}

function formatShortDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function PensionSummaryWidget({
  summary,
  options,
  isPrivate,
  spanFull = false,
}: PensionSummaryWidgetProps) {
  if (summary.activePlansCount === 0) {
    return (
      <WidgetCard
        pillar="LONG_TERM"
        title="Previdência"
        icon={<Landmark className="h-4 w-4" />}
        href="/previdencia"
        linkLabel="Abrir"
        spanFull={spanFull}
      >
        <div className="flex flex-col items-start justify-between gap-3 py-1 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Nenhum plano cadastrado
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Cadastre seus fundos PGBL/VGBL para acompanhar cotas da CVM,
              match empresarial e dedução fiscal.
            </p>
          </div>
          <Link
            href="/previdencia"
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Configurar
          </Link>
        </div>
      </WidgetCard>
    );
  }

  const hasPgblBar =
    options.showPgblProgress &&
    summary.pgblBenefit.hasPgblPlans &&
    summary.pgblBenefit.deductibleCapBRL !== null &&
    summary.pgblBenefit.deductibleCapBRL > 0;

  const pgblCurrentPct = Math.min(
    100,
    Math.max(0, summary.pgblBenefit.currentCoveragePct ?? 0)
  );
  const pgblProjectedPct = Math.min(
    100,
    Math.max(pgblCurrentPct, summary.pgblBenefit.projectedCoveragePct ?? 0)
  );
  const isGainPositive = summary.fundReturnBRL >= 0;

  return (
    <WidgetCard
      pillar="LONG_TERM"
      title="Previdência"
      icon={<Landmark className="h-4 w-4" />}
      href="/previdencia"
      linkLabel="Abrir"
      spanFull={spanFull}
    >
      <div
        className={cn(
          "grid grid-cols-2 gap-x-3 gap-y-3",
          options.showNetValue && "sm:grid-cols-3"
        )}
      >
        <div
          className={cn(
            "min-w-0",
            options.showNetValue && "col-span-2 sm:col-span-1"
          )}
        >
          <div className="flex items-baseline justify-between gap-2 sm:block">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Saldo Bruto
            </p>
            {options.showNetValue && (
              <p className="shrink-0 font-mono text-[10px] text-slate-400 tabular-nums sm:hidden dark:text-slate-500">
                {summary.activePlansCount}{" "}
                {summary.activePlansCount === 1 ? "fundo" : "fundos"}
              </p>
            )}
          </div>
          <CopyableValue
            value={summary.grossBalanceBRL}
            display={maskBRL(summary.grossBalanceBRL, isPrivate)}
            isPrivate={isPrivate}
            label="Saldo Bruto Previdência"
            className={cn(
              "mt-0.5 font-mono font-bold tracking-tight text-slate-900 tabular-nums dark:text-slate-100",
              options.showNetValue ? "text-lg sm:text-base" : "text-base"
            )}
          />
          <p
            className={cn(
              "truncate font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500",
              options.showNetValue && "hidden sm:block"
            )}
          >
            {summary.activePlansCount}{" "}
            {summary.activePlansCount === 1 ? "fundo" : "fundos"}
          </p>
        </div>

        {options.showNetValue && (
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Líquido est.
            </p>
            <CopyableValue
              value={summary.netBalanceBRL}
              display={maskBRL(summary.netBalanceBRL, isPrivate)}
              isPrivate={isPrivate}
              label="Saldo Líquido Previdência"
              className="mt-0.5 font-mono text-sm font-bold text-pension-700 tabular-nums dark:text-pension-400"
            />
            <p className="truncate font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
              Após IR estimado
            </p>
          </div>
        )}

        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Rendimento
          </p>
          <p
            className={cn(
              "mt-0.5 font-mono text-sm font-bold tabular-nums",
              isGainPositive
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            )}
          >
            {maskSignedBRL(summary.fundReturnBRL, isPrivate)}
          </p>
          <p className="truncate font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
            {summary.fundReturnPct >= 0 ? "+" : ""}
            {formatPct(summary.fundReturnPct, 1)} fundo
          </p>
        </div>
      </div>

      {/* Pocket vs Employer breakdown strip */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
          <span className="text-slate-500 dark:text-slate-400">
            Bolso:{" "}
            <strong className="font-semibold text-slate-800 dark:text-slate-200">
              {maskBRL(summary.employeeContributedBRL, isPrivate)}
            </strong>
          </span>
          {summary.employerContributedBRL > 0 && (
            <span className="text-slate-500 dark:text-slate-400">
              Empresa:{" "}
              <strong className="font-semibold text-emerald-700 dark:text-emerald-400">
                {maskBRL(summary.employerContributedBRL, isPrivate)}
              </strong>
            </span>
          )}
        </div>
        {summary.latestQuotaDate && (
          <span className="font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
            Cota {formatShortDateBR(summary.latestQuotaDate)}
          </span>
        )}
      </div>

      {hasPgblBar && (
        <div className="mt-2.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-slate-500 dark:text-slate-400">
              PGBL {summary.pgblBenefit.year} (12%):{" "}
              <strong className="font-mono font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                {maskBRL(summary.pgblBenefit.employeeContributedYtdBRL, isPrivate)}
              </strong>{" "}
              / {maskBRL(summary.pgblBenefit.deductibleCapBRL!, isPrivate)}
            </span>
            <span className="shrink-0 font-mono font-semibold text-pension-700 tabular-nums dark:text-pension-400">
              {formatPct(summary.pgblBenefit.currentCoveragePct ?? 0, 0)}
            </span>
          </div>
          <div className="relative mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            {pgblProjectedPct > pgblCurrentPct && (
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-pension-300/60 dark:bg-pension-700/50"
                style={{ width: `${pgblProjectedPct}%` }}
              />
            )}
            <div
              className="relative h-full rounded-full bg-pension-600 transition-[width] dark:bg-pension-400"
              style={{ width: `${Math.max(2, pgblCurrentPct)}%` }}
            />
          </div>
        </div>
      )}
    </WidgetCard>
  );
}
