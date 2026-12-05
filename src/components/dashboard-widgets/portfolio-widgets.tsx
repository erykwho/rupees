"use client";

import { useMemo } from "react";
import { Calendar, Coins, Compass, PieChart, Shield, Wallet } from "lucide-react";
import { computeNextRebalanceAssets } from "@/lib/domain/calculations";
import type {
  AllocationOverviewWidgetOptions,
  DividendsSummaryWidgetOptions,
  PortfolioSummaryMetricKey,
  PortfolioSummaryWidgetOptions,
  RebalanceNextWidgetOptions,
} from "@/lib/domain/dashboard-config";
import type { DividendHomeSummary } from "@/lib/domain/dividends";
import {
  ASSET_CLASS_LABELS,
  formatPct,
  getAssetClassColor,
  type PortfolioSummary,
} from "@/lib/domain/types";
import { CopyableValue } from "@/components/copyable-value";
import { maskBRL, maskSignedBRL } from "@/lib/privacy";
import type { ThemeId } from "@/lib/themes";
import { cn } from "@/lib/utils";
import { WidgetCard } from "@/components/dashboard-widgets/widget-card";

interface PortfolioSummaryWidgetProps {
  summary: PortfolioSummary;
  options: PortfolioSummaryWidgetOptions;
  isPrivate: boolean;
  spanFull?: boolean;
}

function getPortfolioMetricGridClass(count: number): string {
  if (count === 1) return "grid-cols-1";
  if (count === 3) return "grid-cols-2 sm:grid-cols-3";
  return "grid-cols-2";
}

export function PortfolioSummaryWidget({
  summary,
  options,
  isPrivate,
  spanFull = false,
}: PortfolioSummaryWidgetProps) {
  const hasLegacyReserve = summary.emergencyReserveBRL > 0.005;
  const activeClassCount = summary.classes.filter(
    (c) => c.currentValueBRL > 0
  ).length;
  const activeAssetCount = summary.assets.filter((a) => a.isActive).length;
  const isPositivePl = summary.totalProfitLossBRL >= 0;

  function renderMetric(key: PortfolioSummaryMetricKey) {
    switch (key) {
      case "totalInvested":
        return (
          <div key={key} className="min-w-0">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Investido
            </p>
            <CopyableValue
              value={summary.totalInvestedValueBRL}
              display={maskBRL(summary.totalInvestedValueBRL, isPrivate)}
              isPrivate={isPrivate}
              label="Investido"
              className="mt-0.5 truncate font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100"
            />
          </div>
        );
      case "profitLoss":
        return (
          <div key={key} className="min-w-0">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Lucro / Prejuízo
            </p>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
              <CopyableValue
                value={summary.totalProfitLossBRL}
                display={maskSignedBRL(summary.totalProfitLossBRL, isPrivate)}
                isPrivate={isPrivate}
                label="Lucro / Prejuízo"
                className={cn(
                  "truncate font-mono text-sm font-bold tabular-nums",
                  isPositivePl
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                )}
              />
              <span
                className={cn(
                  "rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums",
                  isPositivePl
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                )}
              >
                {summary.totalProfitLossPct >= 0 ? "+" : ""}
                {formatPct(summary.totalProfitLossPct, 1)}
              </span>
            </div>
          </div>
        );
      case "costBasis":
        return (
          <div key={key} className="min-w-0">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Custo aplicado
            </p>
            <CopyableValue
              value={summary.totalCostBasisBRL}
              display={maskBRL(summary.totalCostBasisBRL, isPrivate)}
              isPrivate={isPrivate}
              label="Custo aplicado"
              className="mt-0.5 truncate font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100"
            />
          </div>
        );
      case "counts":
        return (
          <div key={key} className="min-w-0">
            <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Composição
            </p>
            <p className="mt-0.5 truncate font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
              {activeAssetCount} {activeAssetCount === 1 ? "ativo" : "ativos"} ·{" "}
              {activeClassCount} {activeClassCount === 1 ? "classe" : "classes"}
            </p>
          </div>
        );
    }
  }

  return (
    <WidgetCard
      pillar="LONG_TERM"
      title="Carteira"
      icon={<Wallet className="h-4 w-4" />}
      href="/carteira"
      linkLabel="Carteira"
      spanFull={spanFull}
    >
      <div className="space-y-3">
        <div
          className={cn(
            "grid gap-x-3 gap-y-3",
            getPortfolioMetricGridClass(options.metrics.length)
          )}
        >
          {options.metrics.map((metricKey) => renderMetric(metricKey))}
        </div>

        {/* Decoupled legacy Emergency Reserve row (never mixed into invested target percentages) */}
        {hasLegacyReserve && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] dark:border-slate-800">
            <span className="inline-flex items-center gap-1 font-medium text-slate-500 dark:text-slate-400">
              <Shield className="h-3 w-3 text-slate-400" />
              Reserva (Carteira):{" "}
              <strong className="font-mono text-slate-700 tabular-nums dark:text-slate-300">
                {maskBRL(summary.emergencyReserveBRL, isPrivate)}
              </strong>
            </span>
            <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
              Total + Reserva:{" "}
              <strong className="text-slate-700 dark:text-slate-200">
                {maskBRL(summary.grandTotalBRL, isPrivate)}
              </strong>
            </span>
          </div>
        )}
      </div>
    </WidgetCard>
  );
}

interface RebalanceNextWidgetProps {
  summary: PortfolioSummary;
  options: RebalanceNextWidgetOptions;
  isPrivate: boolean;
  theme: ThemeId;
  spanFull?: boolean;
}

export function RebalanceNextWidget({
  summary,
  options,
  isPrivate,
  theme,
  spanFull = false,
}: RebalanceNextWidgetProps) {
  const nextAssets = useMemo(
    () => computeNextRebalanceAssets(summary, options.limit),
    [summary, options.limit]
  );

  return (
    <WidgetCard
      pillar="LONG_TERM"
      title="Próximos para balancear"
      icon={<Compass className="h-4 w-4" />}
      href="/aporte"
      linkLabel="Aporte"
      spanFull={spanFull}
    >
      {nextAssets.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
          Carteira alinhada com as metas.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {nextAssets.map((asset, index) => (
            <div
              key={asset.id}
              className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 font-mono text-xs font-bold text-brand-700 dark:bg-brand-950/60 dark:text-brand-400">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                      {asset.ticker}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor: getAssetClassColor(
                            asset.assetClass,
                            theme
                          ),
                        }}
                      />
                      {ASSET_CLASS_LABELS[asset.assetClass]}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    {formatPct(asset.actualPct)}{" "}
                    <span className="text-slate-400 dark:text-slate-500">
                      / alvo {formatPct(asset.globalTargetPct)}
                    </span>
                  </p>
                </div>
              </div>

              <CopyableValue
                value={asset.balanceNeededBRL}
                display={`+${maskBRL(asset.balanceNeededBRL, isPrivate)}`}
                isPrivate={isPrivate}
                label={`Aporte ${asset.ticker}`}
                className="shrink-0 font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400"
              />
            </div>
          ))}
        </div>
      )}
    </WidgetCard>
  );
}

interface AllocationOverviewWidgetProps {
  summary: PortfolioSummary;
  options: AllocationOverviewWidgetOptions;
  theme: ThemeId;
  spanFull?: boolean;
}

function formatDiffPp(diffPct: number): string {
  const sign = diffPct > 0.05 ? "+" : "";
  return `${sign}${diffPct.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} pp`;
}

export function AllocationOverviewWidget({
  summary,
  options,
  theme,
  spanFull = false,
}: AllocationOverviewWidgetProps) {
  const visibleClasses = useMemo(
    () =>
      summary.classes.filter((c) => c.targetPct > 0 || c.currentValueBRL > 0),
    [summary.classes]
  );

  const macroRows = useMemo(
    () => summary.hierarchy.filter((row) => row.group === "MACRO"),
    [summary.hierarchy]
  );

  const regionRows = useMemo(
    () => summary.hierarchy.filter((row) => row.group === "REGION"),
    [summary.hierarchy]
  );

  return (
    <WidgetCard
      pillar="LONG_TERM"
      title={
        options.mode === "class" ? "Alocação por classe" : "Alocação macro"
      }
      icon={<PieChart className="h-4 w-4" />}
      href="/objetivos"
      linkLabel="Alocação"
      spanFull={spanFull}
    >
      {options.mode === "class" ? (
        visibleClasses.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-400 dark:text-slate-500">
            Defina suas metas em Alocação para acompanhar desvios.
          </p>
        ) : (
          <div className="space-y-2.5">
            {visibleClasses.map((cls) => {
              const color = getAssetClassColor(cls.assetClass, theme);
              const actualWidth = Math.min(100, Math.max(0, cls.actualPct));
              const targetPos = Math.min(100, Math.max(0, cls.targetPct));
              const hasBandRange =
                Number.isFinite(cls.lowerBandPct) &&
                Number.isFinite(cls.upperBandPct);
              const bandLeft = hasBandRange
                ? Math.max(0, Math.min(100, cls.lowerBandPct))
                : 0;
              const bandWidth = hasBandRange
                ? Math.max(0, Math.min(100, cls.upperBandPct) - bandLeft)
                : 0;
              const isOverBand = cls.bandStatus === "OVER_BAND";
              const isUnderBand = cls.bandStatus === "UNDER_BAND";
              const isUnder = cls.diffPct < -0.5;
              const isOver = cls.diffPct > 0.5;

              return (
                <div key={cls.assetClass} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <span className="truncate">{cls.label}</span>
                      {isOverBand && (
                        <span
                          title={`Acima da banda (${formatPct(cls.lowerBandPct, 1)}–${formatPct(cls.upperBandPct, 1)})`}
                          className="shrink-0 rounded bg-rose-50 px-1 py-0.5 text-[9px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                        >
                          Banda ↑
                        </span>
                      )}
                      {isUnderBand && (
                        <span
                          title={`Abaixo da banda (${formatPct(cls.lowerBandPct, 1)}–${formatPct(cls.upperBandPct, 1)})`}
                          className="shrink-0 rounded bg-amber-50 px-1 py-0.5 text-[9px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                        >
                          Banda ↓
                        </span>
                      )}
                    </span>

                    <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {formatPct(cls.actualPct, 1)}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500">
                        / {formatPct(cls.targetPct, 0)}
                      </span>
                      <span
                        className={cn(
                          "min-w-[46px] text-right text-[10px] font-semibold",
                          isOverBand && "text-rose-600 dark:text-rose-400",
                          !isOverBand &&
                            isUnder &&
                            "text-amber-700 dark:text-amber-400",
                          !isOverBand &&
                            isOver &&
                            "text-sky-700 dark:text-sky-400",
                          !isOverBand &&
                            !isUnder &&
                            !isOver &&
                            "text-emerald-700 dark:text-emerald-400"
                        )}
                      >
                        {formatDiffPp(cls.diffPct)}
                      </span>
                    </div>
                  </div>

                  <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    {bandWidth > 0 && (
                      <div
                        aria-hidden="true"
                        title={`Faixa: ${formatPct(cls.lowerBandPct, 1)}–${formatPct(cls.upperBandPct, 1)}`}
                        className="absolute inset-y-0 bg-slate-300/65 dark:bg-slate-600/50"
                        style={{
                          left: `${bandLeft}%`,
                          width: `${bandWidth}%`,
                        }}
                      />
                    )}
                    <div
                      className="relative h-full rounded-full transition-[width]"
                      style={{
                        width: `${actualWidth}%`,
                        backgroundColor: color,
                      }}
                    />
                    {targetPos > 0 && targetPos < 100 && (
                      <span
                        aria-hidden="true"
                        title={`Meta: ${formatPct(cls.targetPct, 1)}`}
                        className="absolute inset-y-0 w-0.5 bg-slate-900/70 dark:bg-slate-100/80"
                        style={{ left: `${targetPos}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-3.5">
          {[
            { title: "Renda Fixa vs Variável", rows: macroRows },
            { title: "Brasil vs EUA (Renda Variável)", rows: regionRows },
          ].map((group) => (
            <div key={group.title} className="space-y-2">
              <p className="text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                {group.title}
              </p>
              <div className="space-y-2">
                {group.rows.map((row) => {
                  const actualWidth = Math.min(100, Math.max(0, row.actualPct));
                  const targetPos = Math.min(100, Math.max(0, row.targetPct));
                  const hasBandRange =
                    Number.isFinite(row.lowerBandPct) &&
                    Number.isFinite(row.upperBandPct);
                  const bandLeft = hasBandRange
                    ? Math.max(0, Math.min(100, row.lowerBandPct))
                    : 0;
                  const bandWidth = hasBandRange
                    ? Math.max(0, Math.min(100, row.upperBandPct) - bandLeft)
                    : 0;
                  const isOverBand = row.bandStatus === "OVER_BAND";
                  const isUnderBand = row.bandStatus === "UNDER_BAND";
                  const isUnder = row.diffPct < -0.5;
                  const isOver = row.diffPct > 0.5;
                  const barColor =
                    row.key === "FIXED_INCOME"
                      ? getAssetClassColor("FIXED_INCOME", theme)
                      : row.key === "USA"
                        ? getAssetClassColor("US_STOCK", theme)
                        : getAssetClassColor("BR_STOCK", theme);

                  return (
                    <div key={row.key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                          <span className="truncate">{row.label}</span>
                          {isOverBand && (
                            <span
                              title={`Acima da banda (${formatPct(row.lowerBandPct, 1)}–${formatPct(row.upperBandPct, 1)})`}
                              className="shrink-0 rounded bg-rose-50 px-1 py-0.5 text-[9px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                            >
                              Banda ↑
                            </span>
                          )}
                          {isUnderBand && (
                            <span
                              title={`Abaixo da banda (${formatPct(row.lowerBandPct, 1)}–${formatPct(row.upperBandPct, 1)})`}
                              className="shrink-0 rounded bg-amber-50 px-1 py-0.5 text-[9px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                            >
                              Banda ↓
                            </span>
                          )}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {formatPct(row.actualPct, 1)}
                          </span>
                          <span className="text-slate-400 dark:text-slate-500">
                            / {formatPct(row.targetPct, 0)}
                          </span>
                          <span
                            className={cn(
                              "min-w-[46px] text-right text-[10px] font-semibold",
                              isUnderBand || isUnder
                                ? "text-amber-700 dark:text-amber-400"
                                : isOverBand || isOver
                                  ? "text-sky-700 dark:text-sky-400"
                                  : "text-emerald-700 dark:text-emerald-400"
                            )}
                          >
                            {formatDiffPp(row.diffPct)}
                          </span>
                        </div>
                      </div>
                      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        {hasBandRange && bandWidth > 0 && (
                          <div
                            aria-hidden="true"
                            className="absolute inset-y-0 bg-slate-300/60 dark:bg-slate-600/50"
                            style={{
                              left: `${bandLeft}%`,
                              width: `${bandWidth}%`,
                            }}
                          />
                        )}
                        <div
                          className="relative h-full rounded-full transition-[width]"
                          style={{
                            width: `${actualWidth}%`,
                            backgroundColor: barColor,
                          }}
                        />
                        {targetPos > 0 && targetPos < 100 && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-0 w-0.5 bg-slate-900/70 dark:bg-slate-100/80"
                            style={{ left: `${targetPos}%` }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </WidgetCard>
  );
}

interface DividendsSummaryWidgetProps {
  summary: DividendHomeSummary;
  options: DividendsSummaryWidgetOptions;
  isPrivate: boolean;
  theme: ThemeId;
  spanFull?: boolean;
}

function formatShortDateBR(iso: string): string {
  const [, m, d] = iso.split("-");
  if (!m || !d) return iso;
  return `${d}/${m}`;
}

export function DividendsSummaryWidget({
  summary,
  options,
  isPrivate,
  theme,
  spanFull = false,
}: DividendsSummaryWidgetProps) {
  const isNet = options.taxMode === "NET";
  const estMonthly = isNet
    ? summary.estimatedMonthlyNetBRL
    : summary.estimatedMonthlyGrossBRL;
  const estAnnual = isNet
    ? summary.estimatedAnnualNetBRL
    : summary.estimatedAnnualGrossBRL;
  const dy12m = isNet ? summary.dy12mNetPct : summary.dy12mGrossPct;
  const yoc12m = isNet ? summary.yoc12mNetPct : summary.yoc12mGrossPct;
  const lastMonthVal = isNet
    ? summary.lastClosedMonthNetBRL
    : summary.lastClosedMonthGrossBRL;

  const hasGoal =
    options.showGoalProgress &&
    summary.monthlyGoalBRL !== null &&
    summary.monthlyGoalBRL > 0;
  const goalPct = hasGoal
    ? Math.min(100, (estMonthly / summary.monthlyGoalBRL!) * 100)
    : 0;

  return (
    <WidgetCard
      pillar="LONG_TERM"
      title="Proventos Estimados"
      icon={<Coins className="h-4 w-4" />}
      href="/proventos"
      linkLabel="Proventos"
      spanFull={spanFull}
    >
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Média/mês (12M)
          </p>
          <CopyableValue
            value={estMonthly}
            display={maskBRL(estMonthly, isPrivate)}
            isPrivate={isPrivate}
            label="Média Mensal de Proventos"
            className="mt-0.5 truncate font-mono text-base font-bold text-emerald-700 tabular-nums dark:text-emerald-400"
          />
          <p className="truncate font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
            {maskBRL(estAnnual, isPrivate)}/ano
          </p>
        </div>

        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
            DY 12M
          </p>
          <p className="mt-0.5 truncate font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatPct(dy12m, 2)}
          </p>
          <p className="truncate font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
            Sobre valor RV
          </p>
        </div>

        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Yield on Cost
          </p>
          <p className="mt-0.5 truncate font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatPct(yoc12m, 2)}
          </p>
          <p className="truncate font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
            Sobre custo RV
          </p>
        </div>
      </div>

      {hasGoal && (
        <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-slate-500 dark:text-slate-400">
              Meta mensal: {maskBRL(summary.monthlyGoalBRL!, isPrivate)}
            </span>
            <span className="shrink-0 font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
              {formatPct((estMonthly / summary.monthlyGoalBRL!) * 100, 1)}
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width] dark:bg-emerald-400"
              style={{ width: `${Math.max(2, goalPct)}%` }}
            />
          </div>
        </div>
      )}

      {options.showNextPayment && (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
          {summary.nextPayment ? (
            <>
              <span className="flex min-w-0 items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">
                  Próx.:{" "}
                  <strong className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {summary.nextPayment.ticker}
                  </strong>{" "}
                  <span className="text-slate-400">
                    ({formatShortDateBR(summary.nextPayment.paymentDate)})
                  </span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: getAssetClassColor(
                      summary.nextPayment.assetClass,
                      theme
                    ),
                  }}
                />
                {maskBRL(
                  isNet
                    ? summary.nextPayment.netBRL
                    : summary.nextPayment.grossBRL,
                  isPrivate
                )}
              </span>
            </>
          ) : (
            <>
              <span className="truncate text-slate-500 dark:text-slate-400">
                Último mês ({summary.lastClosedMonthLabel ?? "—"})
              </span>
              <span className="shrink-0 font-mono font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                {maskBRL(lastMonthVal, isPrivate)}
              </span>
            </>
          )}
        </div>
      )}
    </WidgetCard>
  );
}
