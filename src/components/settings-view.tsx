"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  EyeOff,
  Info,
  Loader2,
  Moon,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import {
  areDashboardConfigsEqual,
  createDefaultDashboardConfig,
  DASHBOARD_WIDGET_METADATA,
  describeWidgetOptions,
  ITEM_LIMIT_OPTIONS,
  MONTHLY_SUMMARY_METRIC_OPTIONS,
  moveDashboardWidget,
  PORTFOLIO_SUMMARY_METRIC_OPTIONS,
  SAVINGS_GOALS_LIMIT_OPTIONS,
  type AllocationOverviewMode,
  type DashboardConfig,
  type DashboardWidgetConfig,
  type DashboardWidgetId,
  type ItemLimitOption,
  type MonthlySummaryMetricKey,
  type PortfolioSummaryMetricKey,
  type SavingsGoalsLimitOption,
} from "@/lib/domain/dashboard-config";
import { PillarBadge } from "@/components/dashboard-widgets/widget-card";
import { OfflineSettingsSection } from "@/components/offline-settings-section";
import { usePrivacy } from "@/components/privacy-provider";
import { useTheme } from "@/components/theme-provider";
import { THEMES } from "@/lib/themes";
import { cn } from "@/lib/utils";

interface SettingsViewProps {
  initialConfig: DashboardConfig;
  appLockEnabled: boolean;
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50",
        checked
          ? "bg-brand-600 dark:bg-brand-500"
          : "bg-slate-200 dark:bg-slate-700"
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform",
          checked ? "translate-x-5" : "translate-x-0"
        )}
      />
    </button>
  );
}

export function SettingsView({
  initialConfig,
  appLockEnabled,
}: SettingsViewProps) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { isPrivate, setIsPrivate } = usePrivacy();

  const [savedConfig, setSavedConfig] = useState<DashboardConfig>(initialConfig);
  const [draft, setDraft] = useState<DashboardConfig>(initialConfig);
  const [expandedId, setExpandedId] = useState<DashboardWidgetId | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const isDirty = useMemo(
    () => !areDashboardConfigsEqual(draft, savedConfig),
    [draft, savedConfig]
  );

  const activeCount = useMemo(
    () => draft.widgets.filter((w) => w.enabled).length,
    [draft.widgets]
  );

  const isDefault = useMemo(
    () => areDashboardConfigsEqual(draft, createDefaultDashboardConfig()),
    [draft]
  );

  function updateWidget(
    widgetId: DashboardWidgetId,
    updater: (widget: DashboardWidgetConfig) => DashboardWidgetConfig
  ) {
    setFeedback(null);
    setDraft((prev) => ({
      ...prev,
      widgets: prev.widgets.map((item) =>
        item.id === widgetId ? updater(item) : item
      ),
    }));
  }

  function handleMove(widgetId: DashboardWidgetId, direction: "up" | "down") {
    setFeedback(null);
    setDraft((prev) => ({
      ...prev,
      widgets: moveDashboardWidget(prev.widgets, widgetId, direction),
    }));
  }

  function handleToggleWidget(widgetId: DashboardWidgetId, enabled: boolean) {
    updateWidget(widgetId, (w) => ({ ...w, enabled }));
    if (!enabled && expandedId === widgetId) {
      setExpandedId(null);
    }
  }

  function handleToggleMonthlyMetric(key: MonthlySummaryMetricKey) {
    updateWidget("monthly_summary", (w) => {
      if (w.id !== "monthly_summary") return w;
      const exists = w.options.metrics.includes(key);
      if (exists) {
        if (w.options.metrics.length <= 1) return w;
        return {
          ...w,
          options: {
            metrics: w.options.metrics.filter((m) => m !== key),
          },
        };
      }
      if (w.options.metrics.length >= 6) return w;
      // Preserve canonical catalog display order when adding a metric
      const nextSet = new Set([...w.options.metrics, key]);
      const ordered = MONTHLY_SUMMARY_METRIC_OPTIONS.map((m) => m.key).filter(
        (m) => nextSet.has(m)
      );
      return {
        ...w,
        options: { metrics: ordered },
      };
    });
  }

  function handleTogglePortfolioMetric(key: PortfolioSummaryMetricKey) {
    updateWidget("portfolio_summary", (w) => {
      if (w.id !== "portfolio_summary") return w;
      const exists = w.options.metrics.includes(key);
      if (exists) {
        if (w.options.metrics.length <= 1) return w;
        return {
          ...w,
          options: {
            metrics: w.options.metrics.filter((m) => m !== key),
          },
        };
      }
      const nextSet = new Set([...w.options.metrics, key]);
      const ordered = PORTFOLIO_SUMMARY_METRIC_OPTIONS.map((m) => m.key).filter(
        (m) => nextSet.has(m)
      );
      return {
        ...w,
        options: { metrics: ordered },
      };
    });
  }

  function handleTogglePendingCategory(
    field: "includeExpenses" | "includeIncomes" | "includeAllocations"
  ) {
    updateWidget("monthly_pending", (w) => {
      if (w.id !== "monthly_pending") return w;
      const nextOptions = {
        ...w.options,
        [field]: !w.options[field],
      };
      if (
        !nextOptions.includeExpenses &&
        !nextOptions.includeIncomes &&
        !nextOptions.includeAllocations
      ) {
        return w;
      }
      return {
        ...w,
        options: nextOptions,
      };
    });
  }

  function handleResetDefault() {
    setFeedback(null);
    setDraft(createDefaultDashboardConfig());
    setExpandedId(null);
  }

  function handleDiscard() {
    setFeedback(null);
    setDraft(savedConfig);
    setExpandedId(null);
  }

  async function handleSave() {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/preferences/dashboard", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });

      const data = (await res.json()) as {
        config?: DashboardConfig;
        error?: string;
      };

      if (!res.ok || !data.config) {
        setFeedback({
          type: "error",
          text: data.error || "Não foi possível salvar as configurações.",
        });
        return;
      }

      setSavedConfig(data.config);
      setDraft(data.config);
      setFeedback({
        type: "success",
        text: "Preferências da Visão Geral salvas com sucesso.",
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        text: "Erro de conexão ao salvar. Tente novamente.",
      });
    } finally {
      setSaving(false);
    }
  }

  function renderWidgetOptions(widget: DashboardWidgetConfig) {
    switch (widget.id) {
      case "monthly_summary":
        return (
          <div className="space-y-2">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Indicadores exibidos (de 1 a 6):
            </p>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {MONTHLY_SUMMARY_METRIC_OPTIONS.map((metric) => {
                const selected = widget.options.metrics.includes(metric.key);
                const disabled =
                  (selected && widget.options.metrics.length <= 1) ||
                  (!selected && widget.options.metrics.length >= 6);
                return (
                  <button
                    key={metric.key}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleToggleMonthlyMetric(metric.key)}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-50",
                      selected
                        ? "border-brand-500/60 bg-brand-50 text-brand-800 dark:border-brand-600/60 dark:bg-brand-950/60 dark:text-brand-300"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    )}
                  >
                    {selected && <Check className="h-3 w-3 shrink-0" />}
                    <span className="truncate">{metric.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );

      case "monthly_pending": {
        const enabledCategoriesCount =
          Number(widget.options.includeExpenses) +
          Number(widget.options.includeIncomes) +
          Number(widget.options.includeAllocations);
        const categoryItems: ReadonlyArray<{
          field: "includeExpenses" | "includeIncomes" | "includeAllocations";
          label: string;
          checked: boolean;
        }> = [
          {
            field: "includeExpenses",
            label: "Despesas",
            checked: widget.options.includeExpenses,
          },
          {
            field: "includeIncomes",
            label: "Receitas",
            checked: widget.options.includeIncomes,
          },
          {
            field: "includeAllocations",
            label: "Aportes/Saques",
            checked: widget.options.includeAllocations,
          },
        ];

        return (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Categorias incluídas (ao menos 1):
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {categoryItems.map((cat) => (
                  <button
                    key={cat.field}
                    type="button"
                    disabled={cat.checked && enabledCategoriesCount <= 1}
                    onClick={() => handleTogglePendingCategory(cat.field)}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-50",
                      cat.checked
                        ? "border-brand-500/60 bg-brand-50 text-brand-800 dark:border-brand-600/60 dark:bg-brand-950/60 dark:text-brand-300"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    )}
                  >
                    {cat.checked && <Check className="h-3 w-3 shrink-0" />}
                    <span className="truncate">{cat.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Limite de itens exibidos:
              </p>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
                {ITEM_LIMIT_OPTIONS.map((limit: ItemLimitOption) => (
                  <button
                    key={limit}
                    type="button"
                    onClick={() =>
                      updateWidget("monthly_pending", (w) =>
                        w.id === "monthly_pending"
                          ? { ...w, options: { ...w.options, limit } }
                          : w
                      )
                    }
                    className={cn(
                      "rounded-lg py-1 text-xs font-semibold whitespace-nowrap transition-colors",
                      widget.options.limit === limit
                        ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                        : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                    )}
                  >
                    Até {limit}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      }

      case "savings_summary":
        return (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Exibir meta mensal necessária
              </span>
              <ToggleSwitch
                checked={widget.options.showMonthlyTarget}
                label="Exibir meta mensal necessária"
                onChange={(next) =>
                  updateWidget("savings_summary", (w) =>
                    w.id === "savings_summary"
                      ? {
                          ...w,
                          options: { ...w.options, showMonthlyTarget: next },
                        }
                      : w
                  )
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Exibir barra da Reserva de Emergência
              </span>
              <ToggleSwitch
                checked={widget.options.showEmergencyReserveBar}
                label="Exibir barra da Reserva de Emergência"
                onChange={(next) =>
                  updateWidget("savings_summary", (w) =>
                    w.id === "savings_summary"
                      ? {
                          ...w,
                          options: {
                            ...w.options,
                            showEmergencyReserveBar: next,
                          },
                        }
                      : w
                  )
                }
              />
            </div>
          </div>
        );

      case "savings_goals":
        return (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Quantidade de caixinhas exibidas:
              </p>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
                {SAVINGS_GOALS_LIMIT_OPTIONS.map(
                  (limit: SavingsGoalsLimitOption) => (
                    <button
                      key={String(limit)}
                      type="button"
                      onClick={() =>
                        updateWidget("savings_goals", (w) =>
                          w.id === "savings_goals"
                            ? { ...w, options: { ...w.options, limit } }
                            : w
                        )
                      }
                      className={cn(
                        "rounded-lg py-1 text-xs font-semibold whitespace-nowrap transition-colors",
                        widget.options.limit === limit
                          ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                          : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      )}
                    >
                      {limit === "all" ? "Todas" : `Até ${limit}`}
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Incluir Reserva de Emergência na lista
              </span>
              <ToggleSwitch
                checked={widget.options.includeEmergencyReserve}
                label="Incluir Reserva de Emergência na lista"
                onChange={(next) =>
                  updateWidget("savings_goals", (w) =>
                    w.id === "savings_goals"
                      ? {
                          ...w,
                          options: {
                            ...w.options,
                            includeEmergencyReserve: next,
                          },
                        }
                      : w
                  )
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Incluir caixinhas sem meta definida
              </span>
              <ToggleSwitch
                checked={widget.options.includeWithoutTarget}
                label="Incluir caixinhas sem meta definida"
                onChange={(next) =>
                  updateWidget("savings_goals", (w) =>
                    w.id === "savings_goals"
                      ? {
                          ...w,
                          options: {
                            ...w.options,
                            includeWithoutTarget: next,
                          },
                        }
                      : w
                  )
                }
              />
            </div>
          </div>
        );

      case "portfolio_summary":
        return (
          <div className="space-y-2">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Indicadores exibidos (ao menos 1):
            </p>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {PORTFOLIO_SUMMARY_METRIC_OPTIONS.map((metric) => {
                const selected = widget.options.metrics.includes(metric.key);
                const disabled =
                  selected && widget.options.metrics.length <= 1;
                return (
                  <button
                    key={metric.key}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleTogglePortfolioMetric(metric.key)}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-50",
                      selected
                        ? "border-brand-500/60 bg-brand-50 text-brand-800 dark:border-brand-600/60 dark:bg-brand-950/60 dark:text-brand-300"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    )}
                  >
                    {selected && <Check className="h-3 w-3 shrink-0" />}
                    <span className="truncate">{metric.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );

      case "rebalance_next":
        return (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Quantidade de ativos no ranking:
            </p>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
              {ITEM_LIMIT_OPTIONS.map((limit: ItemLimitOption) => (
                <button
                  key={limit}
                  type="button"
                  onClick={() =>
                    updateWidget("rebalance_next", (w) =>
                      w.id === "rebalance_next"
                        ? { ...w, options: { limit } }
                        : w
                    )
                  }
                  className={cn(
                    "rounded-lg py-1 text-xs font-semibold whitespace-nowrap transition-colors",
                    widget.options.limit === limit
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  Top {limit}
                </button>
              ))}
            </div>
          </div>
        );

      case "allocation_overview": {
        const modes: ReadonlyArray<{
          value: AllocationOverviewMode;
          label: string;
        }> = [
          { value: "class", label: "Por classe" },
          { value: "macro", label: "Visão macro" },
        ];
        return (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Agrupamento exibido:
            </p>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
              {modes.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() =>
                    updateWidget("allocation_overview", (w) =>
                      w.id === "allocation_overview"
                        ? { ...w, options: { mode: m.value } }
                        : w
                    )
                  }
                  className={cn(
                    "rounded-lg py-1 text-xs font-semibold whitespace-nowrap transition-colors",
                    widget.options.mode === m.value
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        );
      }

      case "dividends_summary":
        return (
          <div className="space-y-2.5">
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Base tributária exibida:
              </p>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
                {(
                  [
                    { value: "NET", label: "Líquido est." },
                    { value: "GROSS", label: "Bruto" },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.value}
                    type="button"
                    onClick={() =>
                      updateWidget("dividends_summary", (w) =>
                        w.id === "dividends_summary"
                          ? {
                              ...w,
                              options: { ...w.options, taxMode: mode.value },
                            }
                          : w
                      )
                    }
                    className={cn(
                      "rounded-lg py-1 text-xs font-semibold whitespace-nowrap transition-colors",
                      widget.options.taxMode === mode.value
                        ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                        : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                    )}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Mostrar barra de progresso da meta mensal
              </span>
              <ToggleSwitch
                checked={widget.options.showGoalProgress}
                label="Mostrar barra de progresso da meta mensal"
                onChange={(next) =>
                  updateWidget("dividends_summary", (w) =>
                    w.id === "dividends_summary"
                      ? {
                          ...w,
                          options: { ...w.options, showGoalProgress: next },
                        }
                      : w
                  )
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Mostrar próximo pagamento / mês recente
              </span>
              <ToggleSwitch
                checked={widget.options.showNextPayment}
                label="Mostrar próximo pagamento ou mês recente"
                onChange={(next) =>
                  updateWidget("dividends_summary", (w) =>
                    w.id === "dividends_summary"
                      ? {
                          ...w,
                          options: { ...w.options, showNextPayment: next },
                        }
                      : w
                  )
                }
              />
            </div>
          </div>
        );

      case "pension_summary":
        return (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Mostrar saldo líquido estimado (após IR)
              </span>
              <ToggleSwitch
                checked={widget.options.showNetValue}
                label="Mostrar saldo líquido estimado"
                onChange={(next) =>
                  updateWidget("pension_summary", (w) =>
                    w.id === "pension_summary"
                      ? {
                          ...w,
                          options: { ...w.options, showNetValue: next },
                        }
                      : w
                  )
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Mostrar barra do teto PGBL (12%)
              </span>
              <ToggleSwitch
                checked={widget.options.showPgblProgress}
                label="Mostrar barra do teto PGBL"
                onChange={(next) =>
                  updateWidget("pension_summary", (w) =>
                    w.id === "pension_summary"
                      ? {
                          ...w,
                          options: { ...w.options, showPgblProgress: next },
                        }
                      : w
                  )
                }
              />
            </div>
          </div>
        );
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 sm:space-y-5">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
            Configurações
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Personalize a Visão Geral e as preferências do aplicativo.
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span className="whitespace-nowrap">Visão Geral</span>
        </Link>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium",
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50/90 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-rose-200 bg-rose-50/90 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          )}
        >
          {feedback.type === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Section 1: Overview Customization */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                  Visão Geral
                </h2>
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
                  {activeCount} de {draft.widgets.length} ativos
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={isDefault || saving}
            onClick={handleResetDefault}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">Padrão</span>
          </button>
        </div>

        {/* Header CTA Option */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/30">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Botão &ldquo;+ Lançamento&rdquo; no cabeçalho
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Exibe o atalho rápido de lançamento no topo da Visão Geral.
            </p>
          </div>
          <ToggleSwitch
            checked={draft.showQuickTransactionButton}
            label="Exibir botão de lançamento no cabeçalho"
            onChange={(next) => {
              setFeedback(null);
              setDraft((prev) => ({
                ...prev,
                showQuickTransactionButton: next,
              }));
            }}
          />
        </div>

        {/* Ordered Widget List */}
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {draft.widgets.map((widget, index) => {
            const meta = DASHBOARD_WIDGET_METADATA[widget.id];
            const isExpanded = expandedId === widget.id && widget.enabled;
            const optionSummary = describeWidgetOptions(widget);

            return (
              <div
                key={widget.id}
                className={cn(
                  "px-4 py-3 transition-opacity",
                  !widget.enabled && "opacity-70"
                )}
              >
                <div className="flex items-center gap-2.5">
                  {/* Reorder Up/Down Controls */}
                  <div className="flex shrink-0 flex-col gap-0.5">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => handleMove(widget.id, "up")}
                      aria-label={`Mover ${meta.title} para cima`}
                      title="Mover para cima"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === draft.widgets.length - 1}
                      onClick={() => handleMove(widget.id, "down")}
                      aria-label={`Mover ${meta.title} para baixo`}
                      title="Mover para baixo"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Widget Identity */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <PillarBadge pillar={meta.pillar} />
                      <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {meta.title}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {meta.description}
                    </p>
                  </div>

                  {/* Enable Switch */}
                  <ToggleSwitch
                    checked={widget.enabled}
                    label={`Exibir ${meta.title}`}
                    onChange={(next) => handleToggleWidget(widget.id, next)}
                  />
                </div>

                {/* Expandable Per-Widget Options (only when enabled) */}
                {widget.enabled && (
                  <div className="mt-2.5 pl-8">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() =>
                        setExpandedId(isExpanded ? null : widget.id)
                      }
                      className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-slate-100/80 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <span className="shrink-0">Opções</span>
                      <span className="shrink-0 text-slate-400 dark:text-slate-500">
                        ·
                      </span>
                      <span className="truncate text-slate-500 dark:text-slate-400">
                        {optionSummary}
                      </span>
                      <ChevronDown
                        className={cn(
                          "h-3 w-3 shrink-0 transition-transform",
                          isExpanded && "rotate-180"
                        )}
                      />
                    </button>

                    {isExpanded && (
                      <div className="mt-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                        {renderWidgetOptions(widget)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Save Action Bar */}
        <div className="flex flex-col gap-2.5 border-t border-slate-100 bg-slate-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-800/30">
          <span
            className={cn(
              "text-xs font-medium",
              isDirty
                ? "text-amber-700 dark:text-amber-400"
                : "text-slate-500 dark:text-slate-400"
            )}
          >
            {isDirty
              ? "Você tem alterações não salvas."
              : "Sincronizado na sua conta."}
          </span>

          <div className="flex items-center justify-end gap-2">
            {isDirty && (
              <button
                type="button"
                disabled={saving}
                onClick={handleDiscard}
                className="inline-flex h-8 items-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Descartar
              </button>
            )}

            <button
              type="button"
              disabled={!isDirty || saving}
              onClick={handleSave}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span className="whitespace-nowrap">Salvar alterações</span>
            </button>
          </div>
        </div>
      </section>

      {/* Section 2: Appearance & Account */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Aparência e Conta
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Preferências locais deste dispositivo e acesso à segurança da conta.
          </p>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {/* Visual 5-Theme Selector */}
          <div className="space-y-3 px-4 py-3.5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tema
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Escolha a paleta de cores para este dispositivo.
              </p>
            </div>

            <div
              role="radiogroup"
              aria-label="Selecionar tema de aparência"
              className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
            >
              {THEMES.map((item) => {
                const isSelected = theme === item.id;
                const ModeIcon = item.mode === "dark" ? Moon : Sun;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setTheme(item.id)}
                    className={cn(
                      "group relative flex flex-col overflow-hidden rounded-xl border p-2 text-left transition-all",
                      isSelected
                        ? "border-brand-500 bg-brand-50/40 ring-2 ring-brand-500/25 dark:border-brand-400 dark:bg-brand-950/30 dark:ring-brand-400/25"
                        : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700"
                    )}
                  >
                    {/* Miniature Schematic UI Preview */}
                    <div
                      aria-hidden="true"
                      className="relative mb-2 h-14 w-full overflow-hidden rounded-lg border p-1.5"
                      style={{
                        backgroundColor: item.preview.background,
                        borderColor: item.preview.border,
                      }}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="h-1.5 w-8 rounded-full"
                          style={{ backgroundColor: item.preview.text, opacity: 0.7 }}
                        />
                        <span
                          className="h-2.5 w-6 rounded-full"
                          style={{ backgroundColor: item.preview.accentFill }}
                        />
                      </div>

                      <div
                        className="mt-1.5 rounded-md border p-1.5"
                        style={{
                          backgroundColor: item.preview.surface,
                          borderColor: item.preview.border,
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="h-1.5 w-10 rounded-full"
                            style={{ backgroundColor: item.preview.accent }}
                          />
                          <span className="flex items-center gap-1">
                            <span
                              className="h-1.5 w-3 rounded-full"
                              style={{ backgroundColor: item.preview.positive }}
                            />
                            <span
                              className="h-1.5 w-2 rounded-full"
                              style={{ backgroundColor: item.preview.negative }}
                            />
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1">
                          <span
                            className="h-1 w-7 rounded-full"
                            style={{
                              backgroundColor: item.preview.mutedText,
                              opacity: 0.6,
                            }}
                          />
                          <span
                            className="h-1 w-4 rounded-full"
                            style={{
                              backgroundColor: item.preview.mutedText,
                              opacity: 0.35,
                            }}
                          />
                        </div>
                      </div>

                      {isSelected && (
                        <span className="absolute right-1 bottom-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-brand-600 text-white shadow-xs">
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                        {item.name}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <ModeIcon className="h-2.5 w-2.5" />
                        <span>{item.mode === "dark" ? "Escuro" : "Claro"}</span>
                      </span>
                    </div>

                    <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {item.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Privacy Mode Toggle */}
          <div className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <EyeOff className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Modo privacidade
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Oculta valores monetários em todas as telas.
                </p>
              </div>
            </div>

            <ToggleSwitch
              checked={isPrivate}
              label="Ativar modo privacidade"
              onChange={(next) => setIsPrivate(next)}
            />
          </div>

          {/* Offline Mode & Local Cache Management */}
          <OfflineSettingsSection />

          {/* Security Shortcut */}
          <Link
            href="/seguranca"
            className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
                <Shield className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Segurança e bloqueio do app
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  PIN de 6 dígitos, tempo de inatividade e biometria.
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                  appLockEnabled
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                )}
              >
                {appLockEnabled ? "Ativado" : "Desativado"}
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </div>
          </Link>

          {/* About / Methodology Shortcut */}
          <Link
            href="/sobre"
            className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Info className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Sobre o Rupees
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Três visões, fundamentos do longo prazo e cálculo de balanceamento.
                </p>
              </div>
            </div>

            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
          </Link>
        </div>
      </section>
    </div>
  );
}
