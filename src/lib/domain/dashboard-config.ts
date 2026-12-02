import { z } from "zod";
import type { MonthlyBudgetSummary } from "@/lib/domain/monthly-budget";
import type { SavingsGoalSummary } from "@/lib/domain/savings";

export type DashboardPillarKey = "TODAY" | "TOMORROW" | "LONG_TERM";

export type DashboardWidgetId =
  | "monthly_summary"
  | "monthly_pending"
  | "savings_summary"
  | "savings_goals"
  | "portfolio_summary"
  | "rebalance_next"
  | "allocation_overview"
  | "dividends_summary"
  | "pension_summary";

export type MonthlySummaryMetricKey =
  | "monthlyResult"
  | "netSavingsFlow"
  | "totalExpenses"
  | "realAvailableCash"
  | "pendingExpenses"
  | "finalSurplus"
  | "checkingBalance"
  | "netIncome"
  | "pendingInvestments"
  | "surplusBeforeInvestments";

export type PortfolioSummaryMetricKey =
  | "totalInvested"
  | "profitLoss"
  | "costBasis"
  | "counts";

export type ItemLimitOption = 3 | 5 | 8;
export type SavingsGoalsLimitOption = 3 | 5 | "all";
export type AllocationOverviewMode = "class" | "macro";
export type DividendsWidgetTaxMode = "NET" | "GROSS";

export interface MonthlySummaryWidgetOptions {
  metrics: MonthlySummaryMetricKey[];
}

export interface MonthlyPendingWidgetOptions {
  includeExpenses: boolean;
  includeIncomes: boolean;
  includeAllocations: boolean;
  limit: ItemLimitOption;
}

export interface SavingsSummaryWidgetOptions {
  showMonthlyTarget: boolean;
  showEmergencyReserveBar: boolean;
}

export interface SavingsGoalsWidgetOptions {
  limit: SavingsGoalsLimitOption;
  includeEmergencyReserve: boolean;
  includeWithoutTarget: boolean;
}

export interface PortfolioSummaryWidgetOptions {
  metrics: PortfolioSummaryMetricKey[];
}

export interface RebalanceNextWidgetOptions {
  limit: ItemLimitOption;
}

export interface AllocationOverviewWidgetOptions {
  mode: AllocationOverviewMode;
}

export interface DividendsSummaryWidgetOptions {
  showGoalProgress: boolean;
  showNextPayment: boolean;
  taxMode: DividendsWidgetTaxMode;
}

export interface PensionSummaryWidgetOptions {
  showPgblProgress: boolean;
  showNetValue: boolean;
}

export type DashboardWidgetConfig =
  | {
      id: "monthly_summary";
      enabled: boolean;
      options: MonthlySummaryWidgetOptions;
    }
  | {
      id: "monthly_pending";
      enabled: boolean;
      options: MonthlyPendingWidgetOptions;
    }
  | {
      id: "savings_summary";
      enabled: boolean;
      options: SavingsSummaryWidgetOptions;
    }
  | {
      id: "savings_goals";
      enabled: boolean;
      options: SavingsGoalsWidgetOptions;
    }
  | {
      id: "portfolio_summary";
      enabled: boolean;
      options: PortfolioSummaryWidgetOptions;
    }
  | {
      id: "rebalance_next";
      enabled: boolean;
      options: RebalanceNextWidgetOptions;
    }
  | {
      id: "allocation_overview";
      enabled: boolean;
      options: AllocationOverviewWidgetOptions;
    }
  | {
      id: "dividends_summary";
      enabled: boolean;
      options: DividendsSummaryWidgetOptions;
    }
  | {
      id: "pension_summary";
      enabled: boolean;
      options: PensionSummaryWidgetOptions;
    };

export interface DashboardConfig {
  version: 1;
  showQuickTransactionButton: boolean;
  widgets: DashboardWidgetConfig[];
}

export interface RequiredDashboardPillars {
  today: boolean;
  tomorrow: boolean;
  longTerm: boolean;
  dividends: boolean;
  pension: boolean;
}

export interface DashboardWidgetMetadata {
  id: DashboardWidgetId;
  pillar: DashboardPillarKey;
  title: string;
  description: string;
  href: string;
  linkLabel: string;
}

export const DASHBOARD_PILLAR_LABELS: Record<DashboardPillarKey, string> = {
  TODAY: "Hoje",
  TOMORROW: "Amanhã",
  LONG_TERM: "Longo Prazo",
};

export const MONTHLY_SUMMARY_METRIC_OPTIONS: ReadonlyArray<{
  key: MonthlySummaryMetricKey;
  label: string;
}> = [
  { key: "monthlyResult", label: "Resultado do mês" },
  { key: "netSavingsFlow", label: "Aporte líquido" },
  { key: "totalExpenses", label: "Despesas do mês" },
  { key: "netIncome", label: "Receita líquida" },
  { key: "realAvailableCash", label: "Caixa disponível" },
  { key: "pendingExpenses", label: "Falta pagar" },
  { key: "surplusBeforeInvestments", label: "Saldo pré-aportes" },
  { key: "finalSurplus", label: "Saldo projetado" },
  { key: "checkingBalance", label: "Saldo em conta" },
  { key: "pendingInvestments", label: "Aportes pendentes" },
];

export const PORTFOLIO_SUMMARY_METRIC_OPTIONS: ReadonlyArray<{
  key: PortfolioSummaryMetricKey;
  label: string;
}> = [
  { key: "totalInvested", label: "Investido" },
  { key: "profitLoss", label: "Lucro / Prejuízo" },
  { key: "costBasis", label: "Custo aplicado" },
  { key: "counts", label: "Classes e ativos" },
];

export const ITEM_LIMIT_OPTIONS: readonly ItemLimitOption[] = [3, 5, 8];
export const SAVINGS_GOALS_LIMIT_OPTIONS: readonly SavingsGoalsLimitOption[] = [
  3,
  5,
  "all",
];

export const DASHBOARD_WIDGET_METADATA: Record<
  DashboardWidgetId,
  DashboardWidgetMetadata
> = {
  monthly_summary: {
    id: "monthly_summary",
    pillar: "TODAY",
    title: "Resumo do Mês",
    description: "Indicadores principais do controle financeiro do mês atual.",
    href: "/mes",
    linkLabel: "Abrir mês",
  },
  monthly_pending: {
    id: "monthly_pending",
    pillar: "TODAY",
    title: "Pendências do Mês",
    description: "Contas a pagar, receitas a receber e aportes pendentes.",
    href: "/mes",
    linkLabel: "Abrir mês",
  },
  savings_summary: {
    id: "savings_summary",
    pillar: "TOMORROW",
    title: "Resumo das Caixinhas",
    description: "Total guardado, meta mensal e barra da Reserva de Emergência.",
    href: "/caixinhas",
    linkLabel: "Ver caixinhas",
  },
  savings_goals: {
    id: "savings_goals",
    pillar: "TOMORROW",
    title: "Progresso das Caixinhas",
    description: "Lista individual das caixinhas ativas com barra de progresso.",
    href: "/caixinhas",
    linkLabel: "Ver caixinhas",
  },
  portfolio_summary: {
    id: "portfolio_summary",
    pillar: "LONG_TERM",
    title: "Resumo da Carteira",
    description: "Patrimônio investido, lucro/prejuízo e contagem de ativos.",
    href: "/carteira",
    linkLabel: "Carteira",
  },
  rebalance_next: {
    id: "rebalance_next",
    pillar: "LONG_TERM",
    title: "Próximos para Balancear",
    description: "Ranking dos ativos mais defasados em relação às metas.",
    href: "/aporte",
    linkLabel: "Aporte",
  },
  allocation_overview: {
    id: "allocation_overview",
    pillar: "LONG_TERM",
    title: "Alocação Atual vs Meta",
    description: "Comparativo de distribuição atual frente aos alvos definidos.",
    href: "/objetivos",
    linkLabel: "Alocação",
  },
  dividends_summary: {
    id: "dividends_summary",
    pillar: "LONG_TERM",
    title: "Proventos Estimados",
    description:
      "Renda mensal estimada 12M, DY, progresso da meta e próximo pagamento.",
    href: "/proventos",
    linkLabel: "Proventos",
  },
  pension_summary: {
    id: "pension_summary",
    pillar: "LONG_TERM",
    title: "Previdência Privada",
    description:
      "Saldo bruto/líquido estimado, seu bolso vs. match da empresa e teto PGBL 12%.",
    href: "/previdencia",
    linkLabel: "Previdência",
  },
};

export const ALL_DASHBOARD_WIDGET_IDS: readonly DashboardWidgetId[] = [
  "monthly_summary",
  "savings_summary",
  "portfolio_summary",
  "rebalance_next",
  "monthly_pending",
  "savings_goals",
  "allocation_overview",
  "dividends_summary",
  "pension_summary",
];

const MONTHLY_SUMMARY_METRIC_KEYS = new Set<MonthlySummaryMetricKey>(
  MONTHLY_SUMMARY_METRIC_OPTIONS.map((item) => item.key)
);

const PORTFOLIO_SUMMARY_METRIC_KEYS = new Set<PortfolioSummaryMetricKey>(
  PORTFOLIO_SUMMARY_METRIC_OPTIONS.map((item) => item.key)
);

export function createDefaultWidgetConfig(
  id: DashboardWidgetId,
  enabledOverride?: boolean
): DashboardWidgetConfig {
  switch (id) {
    case "monthly_summary":
      return {
        id: "monthly_summary",
        enabled: enabledOverride ?? true,
        options: {
          metrics: ["monthlyResult", "pendingExpenses", "finalSurplus"],
        },
      };
    case "monthly_pending":
      return {
        id: "monthly_pending",
        enabled: enabledOverride ?? false,
        options: {
          includeExpenses: true,
          includeIncomes: true,
          includeAllocations: true,
          limit: 5,
        },
      };
    case "savings_summary":
      return {
        id: "savings_summary",
        enabled: enabledOverride ?? true,
        options: {
          showMonthlyTarget: true,
          showEmergencyReserveBar: true,
        },
      };
    case "savings_goals":
      return {
        id: "savings_goals",
        enabled: enabledOverride ?? false,
        options: {
          limit: 5,
          includeEmergencyReserve: false,
          includeWithoutTarget: true,
        },
      };
    case "portfolio_summary":
      return {
        id: "portfolio_summary",
        enabled: enabledOverride ?? true,
        options: {
          metrics: ["totalInvested", "profitLoss", "counts"],
        },
      };
    case "rebalance_next":
      return {
        id: "rebalance_next",
        enabled: enabledOverride ?? true,
        options: {
          limit: 3,
        },
      };
    case "allocation_overview":
      return {
        id: "allocation_overview",
        enabled: enabledOverride ?? false,
        options: {
          mode: "class",
        },
      };
    case "dividends_summary":
      return {
        id: "dividends_summary",
        enabled: enabledOverride ?? false,
        options: {
          showGoalProgress: true,
          showNextPayment: true,
          taxMode: "NET",
        },
      };
    case "pension_summary":
      return {
        id: "pension_summary",
        enabled: enabledOverride ?? false,
        options: {
          showPgblProgress: true,
          showNetValue: true,
        },
      };
  }
}

export function createDefaultDashboardConfig(): DashboardConfig {
  return {
    version: 1,
    showQuickTransactionButton: true,
    widgets: ALL_DASHBOARD_WIDGET_IDS.map((id) =>
      createDefaultWidgetConfig(id)
    ),
  };
}

export const DEFAULT_DASHBOARD_CONFIG: DashboardConfig =
  createDefaultDashboardConfig();

const monthlySummaryMetricEnum = z.enum([
  "monthlyResult",
  "netSavingsFlow",
  "totalExpenses",
  "realAvailableCash",
  "pendingExpenses",
  "finalSurplus",
  "checkingBalance",
  "netIncome",
  "pendingInvestments",
  "surplusBeforeInvestments",
]);

const portfolioSummaryMetricEnum = z.enum([
  "totalInvested",
  "profitLoss",
  "costBasis",
  "counts",
]);

const itemLimitSchema = z.union([z.literal(3), z.literal(5), z.literal(8)]);
const savingsGoalsLimitSchema = z.union([
  z.literal(3),
  z.literal(5),
  z.literal("all"),
]);

const monthlySummaryWidgetSchema = z.object({
  id: z.literal("monthly_summary"),
  enabled: z.boolean(),
  options: z.object({
    metrics: z
      .array(monthlySummaryMetricEnum)
      .min(1, "Selecione pelo menos uma métrica para o Resumo do Mês.")
      .max(6, "Selecione no máximo 6 métricas para o Resumo do Mês.")
      .refine((arr) => new Set(arr).size === arr.length, {
        message: "Métricas duplicadas não são permitidas.",
      }),
  }),
});

const monthlyPendingWidgetSchema = z.object({
  id: z.literal("monthly_pending"),
  enabled: z.boolean(),
  options: z
    .object({
      includeExpenses: z.boolean(),
      includeIncomes: z.boolean(),
      includeAllocations: z.boolean(),
      limit: itemLimitSchema,
    })
    .refine(
      (opts) =>
        opts.includeExpenses || opts.includeIncomes || opts.includeAllocations,
      {
        message: "Selecione ao menos um tipo de pendência do mês.",
      }
    ),
});

const savingsSummaryWidgetSchema = z.object({
  id: z.literal("savings_summary"),
  enabled: z.boolean(),
  options: z.object({
    showMonthlyTarget: z.boolean(),
    showEmergencyReserveBar: z.boolean(),
  }),
});

const savingsGoalsWidgetSchema = z.object({
  id: z.literal("savings_goals"),
  enabled: z.boolean(),
  options: z.object({
    limit: savingsGoalsLimitSchema,
    includeEmergencyReserve: z.boolean(),
    includeWithoutTarget: z.boolean(),
  }),
});

const portfolioSummaryWidgetSchema = z.object({
  id: z.literal("portfolio_summary"),
  enabled: z.boolean(),
  options: z.object({
    metrics: z
      .array(portfolioSummaryMetricEnum)
      .min(1, "Selecione pelo menos uma métrica para o Resumo da Carteira.")
      .max(4, "Selecione no máximo 4 métricas para o Resumo da Carteira.")
      .refine((arr) => new Set(arr).size === arr.length, {
        message: "Métricas duplicadas não são permitidas.",
      }),
  }),
});

const rebalanceNextWidgetSchema = z.object({
  id: z.literal("rebalance_next"),
  enabled: z.boolean(),
  options: z.object({
    limit: itemLimitSchema,
  }),
});

const allocationOverviewWidgetSchema = z.object({
  id: z.literal("allocation_overview"),
  enabled: z.boolean(),
  options: z.object({
    mode: z.enum(["class", "macro"]),
  }),
});

const dividendsSummaryWidgetSchema = z.object({
  id: z.literal("dividends_summary"),
  enabled: z.boolean(),
  options: z.object({
    showGoalProgress: z.boolean(),
    showNextPayment: z.boolean(),
    taxMode: z.enum(["NET", "GROSS"]),
  }),
});

const pensionSummaryWidgetSchema = z.object({
  id: z.literal("pension_summary"),
  enabled: z.boolean(),
  options: z.object({
    showPgblProgress: z.boolean(),
    showNetValue: z.boolean(),
  }),
});

export const dashboardWidgetConfigSchema = z.discriminatedUnion("id", [
  monthlySummaryWidgetSchema,
  monthlyPendingWidgetSchema,
  savingsSummaryWidgetSchema,
  savingsGoalsWidgetSchema,
  portfolioSummaryWidgetSchema,
  rebalanceNextWidgetSchema,
  allocationOverviewWidgetSchema,
  dividendsSummaryWidgetSchema,
  pensionSummaryWidgetSchema,
]);

/**
 * Strict input schema for PUT /api/preferences/dashboard.
 * Rejects unknown widgets, duplicate widget IDs, and invalid per-widget options.
 */
export const dashboardConfigInputSchema = z.object({
  version: z.literal(1).optional().default(1),
  showQuickTransactionButton: z.boolean(),
  widgets: z
    .array(dashboardWidgetConfigSchema)
    .min(1)
    .max(ALL_DASHBOARD_WIDGET_IDS.length)
    .refine(
      (items) => new Set(items.map((item) => item.id)).size === items.length,
      {
        message: "Blocos duplicados não são permitidos.",
      }
    ),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeItemLimit(
  value: unknown,
  fallback: ItemLimitOption
): ItemLimitOption {
  return value === 3 || value === 5 || value === 8 ? value : fallback;
}

function normalizeSavingsGoalsLimit(
  value: unknown,
  fallback: SavingsGoalsLimitOption
): SavingsGoalsLimitOption {
  return value === 3 || value === 5 || value === "all" ? value : fallback;
}

function sanitizeUniqueEnumArray<T extends string>(
  value: unknown,
  allowed: Set<T>,
  fallback: T[],
  maxLength: number
): T[] {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set<T>();
  const result: T[] = [];
  for (const entry of value) {
    if (
      typeof entry === "string" &&
      allowed.has(entry as T) &&
      !seen.has(entry as T)
    ) {
      seen.add(entry as T);
      result.push(entry as T);
      if (result.length >= maxLength) break;
    }
  }
  return result.length > 0 ? result : [...fallback];
}

function normalizeSingleWidget(raw: unknown): DashboardWidgetConfig | null {
  if (!isRecord(raw) || typeof raw.id !== "string") return null;
  const id = raw.id as DashboardWidgetId;
  if (!(id in DASHBOARD_WIDGET_METADATA)) return null;

  const fallback = createDefaultWidgetConfig(id);
  const enabled =
    typeof raw.enabled === "boolean" ? raw.enabled : fallback.enabled;
  const rawOptions = isRecord(raw.options) ? raw.options : {};

  switch (id) {
    case "monthly_summary": {
      const def = createDefaultWidgetConfig("monthly_summary");
      if (def.id !== "monthly_summary") return def;
      return {
        id: "monthly_summary",
        enabled,
        options: {
          metrics: sanitizeUniqueEnumArray(
            rawOptions.metrics,
            MONTHLY_SUMMARY_METRIC_KEYS,
            def.options.metrics,
            6
          ),
        },
      };
    }
    case "monthly_pending": {
      const def = createDefaultWidgetConfig("monthly_pending");
      if (def.id !== "monthly_pending") return def;
      let includeExpenses =
        typeof rawOptions.includeExpenses === "boolean"
          ? rawOptions.includeExpenses
          : def.options.includeExpenses;
      let includeIncomes =
        typeof rawOptions.includeIncomes === "boolean"
          ? rawOptions.includeIncomes
          : def.options.includeIncomes;
      let includeAllocations =
        typeof rawOptions.includeAllocations === "boolean"
          ? rawOptions.includeAllocations
          : def.options.includeAllocations;

      if (!includeExpenses && !includeIncomes && !includeAllocations) {
        includeExpenses = true;
        includeIncomes = true;
        includeAllocations = true;
      }

      return {
        id: "monthly_pending",
        enabled,
        options: {
          includeExpenses,
          includeIncomes,
          includeAllocations,
          limit: normalizeItemLimit(rawOptions.limit, def.options.limit),
        },
      };
    }
    case "savings_summary": {
      const def = createDefaultWidgetConfig("savings_summary");
      if (def.id !== "savings_summary") return def;
      return {
        id: "savings_summary",
        enabled,
        options: {
          showMonthlyTarget:
            typeof rawOptions.showMonthlyTarget === "boolean"
              ? rawOptions.showMonthlyTarget
              : def.options.showMonthlyTarget,
          showEmergencyReserveBar:
            typeof rawOptions.showEmergencyReserveBar === "boolean"
              ? rawOptions.showEmergencyReserveBar
              : def.options.showEmergencyReserveBar,
        },
      };
    }
    case "savings_goals": {
      const def = createDefaultWidgetConfig("savings_goals");
      if (def.id !== "savings_goals") return def;
      return {
        id: "savings_goals",
        enabled,
        options: {
          limit: normalizeSavingsGoalsLimit(
            rawOptions.limit,
            def.options.limit
          ),
          includeEmergencyReserve:
            typeof rawOptions.includeEmergencyReserve === "boolean"
              ? rawOptions.includeEmergencyReserve
              : def.options.includeEmergencyReserve,
          includeWithoutTarget:
            typeof rawOptions.includeWithoutTarget === "boolean"
              ? rawOptions.includeWithoutTarget
              : def.options.includeWithoutTarget,
        },
      };
    }
    case "portfolio_summary": {
      const def = createDefaultWidgetConfig("portfolio_summary");
      if (def.id !== "portfolio_summary") return def;
      return {
        id: "portfolio_summary",
        enabled,
        options: {
          metrics: sanitizeUniqueEnumArray(
            rawOptions.metrics,
            PORTFOLIO_SUMMARY_METRIC_KEYS,
            def.options.metrics,
            4
          ),
        },
      };
    }
    case "rebalance_next": {
      const def = createDefaultWidgetConfig("rebalance_next");
      if (def.id !== "rebalance_next") return def;
      return {
        id: "rebalance_next",
        enabled,
        options: {
          limit: normalizeItemLimit(rawOptions.limit, def.options.limit),
        },
      };
    }
    case "allocation_overview": {
      const def = createDefaultWidgetConfig("allocation_overview");
      if (def.id !== "allocation_overview") return def;
      const mode: AllocationOverviewMode =
        rawOptions.mode === "class" || rawOptions.mode === "macro"
          ? rawOptions.mode
          : def.options.mode;
      return {
        id: "allocation_overview",
        enabled,
        options: { mode },
      };
    }
    case "dividends_summary": {
      const def = createDefaultWidgetConfig("dividends_summary");
      if (def.id !== "dividends_summary") return def;
      const taxMode: DividendsWidgetTaxMode =
        rawOptions.taxMode === "NET" || rawOptions.taxMode === "GROSS"
          ? rawOptions.taxMode
          : def.options.taxMode;
      return {
        id: "dividends_summary",
        enabled,
        options: {
          showGoalProgress:
            typeof rawOptions.showGoalProgress === "boolean"
              ? rawOptions.showGoalProgress
              : def.options.showGoalProgress,
          showNextPayment:
            typeof rawOptions.showNextPayment === "boolean"
              ? rawOptions.showNextPayment
              : def.options.showNextPayment,
          taxMode,
        },
      };
    }
    case "pension_summary": {
      const def = createDefaultWidgetConfig("pension_summary");
      if (def.id !== "pension_summary") return def;
      return {
        id: "pension_summary",
        enabled,
        options: {
          showPgblProgress:
            typeof rawOptions.showPgblProgress === "boolean"
              ? rawOptions.showPgblProgress
              : def.options.showPgblProgress,
          showNetValue:
            typeof rawOptions.showNetValue === "boolean"
              ? rawOptions.showNetValue
              : def.options.showNetValue,
        },
      };
    }
  }
}

/**
 * Forward- and backward-compatible normalizer for persisted User.dashboardConfigJson.
 * - Falls back to DEFAULT_DASHBOARD_CONFIG when missing or corrupted.
 * - Drops unknown or duplicate widget IDs.
 * - Appends any newly introduced catalog widgets at the end with enabled: false.
 */
export function normalizeDashboardConfig(raw: unknown): DashboardConfig {
  if (!isRecord(raw) || !Array.isArray(raw.widgets)) {
    return createDefaultDashboardConfig();
  }

  const seen = new Set<DashboardWidgetId>();
  const normalizedWidgets: DashboardWidgetConfig[] = [];

  for (const item of raw.widgets) {
    const normalized = normalizeSingleWidget(item);
    if (!normalized || seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    normalizedWidgets.push(normalized);
  }

  if (normalizedWidgets.length === 0) {
    return createDefaultDashboardConfig();
  }

  // Append newly added catalog widgets disabled so user preferences are never unexpectedly expanded
  for (const widgetId of ALL_DASHBOARD_WIDGET_IDS) {
    if (!seen.has(widgetId)) {
      normalizedWidgets.push(createDefaultWidgetConfig(widgetId, false));
    }
  }

  return {
    version: 1,
    showQuickTransactionButton:
      typeof raw.showQuickTransactionButton === "boolean"
        ? raw.showQuickTransactionButton
        : true,
    widgets: normalizedWidgets,
  };
}

/**
 * Determines which pillar loaders the overview Server Component needs to invoke.
 * Pillars with zero active widgets (and dividends/pension when disabled) are skipped completely.
 */
export function getRequiredPillars(
  config: DashboardConfig
): RequiredDashboardPillars {
  let today = false;
  let tomorrow = false;
  let longTerm = false;
  let dividends = false;
  let pension = false;

  for (const widget of config.widgets) {
    if (!widget.enabled) continue;
    if (widget.id === "dividends_summary") {
      dividends = true;
      continue;
    }
    if (widget.id === "pension_summary") {
      pension = true;
      continue;
    }
    const pillar = DASHBOARD_WIDGET_METADATA[widget.id].pillar;
    if (pillar === "TODAY") today = true;
    if (pillar === "TOMORROW") tomorrow = true;
    if (pillar === "LONG_TERM") longTerm = true;
  }

  return { today, tomorrow, longTerm, dividends, pension };
}

export function moveDashboardWidget(
  widgets: DashboardWidgetConfig[],
  widgetId: DashboardWidgetId,
  direction: "up" | "down"
): DashboardWidgetConfig[] {
  const index = widgets.findIndex((item) => item.id === widgetId);
  if (index === -1) return widgets;

  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= widgets.length) return widgets;

  const next = [...widgets];
  const [moved] = next.splice(index, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

export function areDashboardConfigsEqual(
  a: DashboardConfig,
  b: DashboardConfig
): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function describeWidgetOptions(widget: DashboardWidgetConfig): string {
  switch (widget.id) {
    case "monthly_summary": {
      const count = widget.options.metrics.length;
      return count === 1 ? "1 métrica" : `${count} métricas`;
    }
    case "monthly_pending": {
      const parts: string[] = [];
      if (widget.options.includeExpenses) parts.push("Contas");
      if (widget.options.includeIncomes) parts.push("Receitas");
      if (widget.options.includeAllocations) parts.push("Aportes");
      return `${parts.join(", ")} · até ${widget.options.limit}`;
    }
    case "savings_summary": {
      const parts: string[] = [];
      if (widget.options.showMonthlyTarget) parts.push("Meta/mês");
      if (widget.options.showEmergencyReserveBar) parts.push("Reserva");
      return parts.length > 0 ? parts.join(" + ") : "Apenas total";
    }
    case "savings_goals": {
      const limitLabel =
        widget.options.limit === "all"
          ? "Todas"
          : `Até ${widget.options.limit}`;
      const reserveLabel = widget.options.includeEmergencyReserve
        ? "com Reserva"
        : "sem Reserva";
      return `${limitLabel} · ${reserveLabel}`;
    }
    case "portfolio_summary": {
      const count = widget.options.metrics.length;
      return count === 1 ? "1 métrica" : `${count} métricas`;
    }
    case "rebalance_next":
      return `Top ${widget.options.limit} ativos`;
    case "allocation_overview":
      return widget.options.mode === "class" ? "Por classe" : "Visão macro";
    case "dividends_summary": {
      const modeLabel = widget.options.taxMode === "NET" ? "Líquido" : "Bruto";
      const extras: string[] = [];
      if (widget.options.showGoalProgress) extras.push("Meta");
      if (widget.options.showNextPayment) extras.push("Agenda");
      return extras.length > 0
        ? `${modeLabel} · ${extras.join(" + ")}`
        : modeLabel;
    }
    case "pension_summary": {
      const parts: string[] = [];
      if (widget.options.showNetValue) parts.push("Líquido est.");
      if (widget.options.showPgblProgress) parts.push("PGBL 12%");
      return parts.length > 0 ? parts.join(" + ") : "Apenas saldo bruto";
    }
  }
}

export interface MonthlyPendingDisplayItem {
  id: string;
  kind: "EXPENSE" | "INCOME" | "ALLOCATION";
  badgeLabel: string;
  name: string;
  amountBRL: number;
  isWithdrawal?: boolean;
}

export interface MonthlyPendingSnapshot {
  items: MonthlyPendingDisplayItem[];
  totalCount: number;
  hiddenCount: number;
  counts: {
    expenses: number;
    incomes: number;
    allocations: number;
  };
  totals: {
    expensesBRL: number;
    incomesBRL: number;
    allocationsBRL: number;
  };
}

/**
 * Extracts read-only pending items from the active MonthlyBudgetSummary without
 * ever summing incomes and expenses into a single mixed total.
 */
export function buildMonthlyPendingSnapshot(
  budget: MonthlyBudgetSummary,
  options: MonthlyPendingWidgetOptions
): MonthlyPendingSnapshot {
  const allItems: MonthlyPendingDisplayItem[] = [];
  let expenseCount = 0;
  let incomeCount = 0;
  let allocationCount = 0;
  let expensesBRL = 0;
  let incomesBRL = 0;
  let allocationsBRL = 0;

  if (options.includeExpenses) {
    for (const expense of budget.expenses) {
      if (expense.isPaid) continue;
      expenseCount += 1;
      expensesBRL += expense.amount;
      allItems.push({
        id: `expense:${expense.id}`,
        kind: "EXPENSE",
        badgeLabel: expense.isUnexpected ? "Imprevisto" : "Despesa",
        name: expense.name,
        amountBRL: expense.amount,
      });
    }
  }

  if (options.includeIncomes) {
    for (const income of budget.incomes) {
      if (income.isReceived) continue;
      incomeCount += 1;
      incomesBRL += income.amount;
      allItems.push({
        id: `income:${income.id}`,
        kind: "INCOME",
        badgeLabel: "Receita",
        name: income.name,
        amountBRL: income.amount,
      });
    }
  }

  if (options.includeAllocations) {
    for (const allocation of budget.allocations) {
      if (allocation.isExecuted) continue;
      allocationCount += 1;
      const isWithdrawal = allocation.kind === "SAVINGS_WITHDRAWAL";
      if (!isWithdrawal) {
        allocationsBRL += allocation.amount;
      }
      allItems.push({
        id: `allocation:${allocation.id}`,
        kind: "ALLOCATION",
        badgeLabel: isWithdrawal ? "Saque" : "Aporte",
        name: allocation.name,
        amountBRL: allocation.amount,
        isWithdrawal,
      });
    }
  }

  const sliced = allItems.slice(0, options.limit);

  return {
    items: sliced,
    totalCount: allItems.length,
    hiddenCount: Math.max(0, allItems.length - sliced.length),
    counts: {
      expenses: expenseCount,
      incomes: incomeCount,
      allocations: allocationCount,
    },
    totals: {
      expensesBRL,
      incomesBRL,
      allocationsBRL,
    },
  };
}

export interface SavingsGoalsWidgetSelection {
  goals: SavingsGoalSummary[];
  totalMatchingCount: number;
  hiddenCount: number;
}

/**
 * Filters and slices active SavingsGoals according to the savings_goals widget options.
 */
export function selectSavingsGoalsForWidget(
  activeGoals: SavingsGoalSummary[],
  options: SavingsGoalsWidgetOptions
): SavingsGoalsWidgetSelection {
  const filtered = activeGoals.filter((goal) => {
    if (!options.includeEmergencyReserve && goal.isEmergencyReserve) {
      return false;
    }
    if (!options.includeWithoutTarget && goal.targetAmount === null) {
      return false;
    }
    return true;
  });

  const goals =
    options.limit === "all" ? filtered : filtered.slice(0, options.limit);

  return {
    goals,
    totalMatchingCount: filtered.length,
    hiddenCount: Math.max(0, filtered.length - goals.length),
  };
}
