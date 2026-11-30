"use client";

import { useState } from "react";
import {
  Building2,
  CheckCircle2,
  Loader2,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  formatCnpj,
  isValidCnpj,
  normalizeCnpj,
  type PensionPlanSummary,
  type PensionPlanTypeKey,
  type PensionPriceModeKey,
  type PensionRecurrenceModeKey,
  type PensionTaxRegimeKey,
} from "@/lib/domain/pension";
import { cn } from "@/lib/utils";

interface LookupSubClass {
  id: string;
  name: string;
}

interface LookupResult {
  cnpj: string;
  cnpjFormatted: string;
  fundName: string | null;
  subClasses: LookupSubClass[];
  latestDate: string | null;
  latestQuota: number | null;
  hasDailyQuotas: boolean;
}

interface PensionPlanModalProps {
  mode: "create" | "edit";
  plan?: PensionPlanSummary | null;
  todayISO: string;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

function parseLocaleNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Support both "1.234,56" and "1234.56"
  const normalized =
    trimmed.includes(",") && trimmed.includes(".")
      ? trimmed.replace(/\./g, "").replace(",", ".")
      : trimmed.replace(",", ".");
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function formatShortDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function PensionPlanModal({
  mode,
  plan,
  todayISO,
  onClose,
  onSaved,
}: PensionPlanModalProps) {
  const [name, setName] = useState(plan?.name ?? "");
  const [institution, setInstitution] = useState(plan?.institution ?? "");
  const [planType, setPlanType] = useState<PensionPlanTypeKey>(
    plan?.planType ?? "PGBL"
  );
  const [taxRegime, setTaxRegime] = useState<PensionTaxRegimeKey>(
    plan?.taxRegime ?? "REGRESSIVE"
  );
  const [isCorporate, setIsCorporate] = useState(plan?.isCorporate ?? true);
  const [employerName, setEmployerName] = useState(plan?.employerName ?? "");
  const [vestingPct, setVestingPct] = useState(
    plan && plan.vestingPct < 100 ? String(plan.vestingPct) : ""
  );

  // Valuation / CVM
  const [priceMode, setPriceMode] = useState<PensionPriceModeKey>(
    plan?.priceMode ?? "AUTO_CVM"
  );
  const [fundCnpj, setFundCnpj] = useState(
    plan?.fundCnpjFormatted ?? (plan?.fundCnpj ? formatCnpj(plan.fundCnpj) : "")
  );
  const [fundName, setFundName] = useState(plan?.fundName ?? "");
  const [fundSubClassId, setFundSubClassId] = useState(
    plan?.fundSubClassId ?? ""
  );
  const [manualQuotaPrice, setManualQuotaPrice] = useState(
    plan?.manualQuotaPrice !== null && plan?.manualQuotaPrice !== undefined
      ? String(plan.manualQuotaPrice)
      : "1"
  );
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<LookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  // Auto contribution (payroll + employer match)
  const [autoEnabled, setAutoEnabled] = useState(
    plan?.autoContributionEnabled ?? false
  );
  const [recurrenceMode, setRecurrenceMode] =
    useState<PensionRecurrenceModeKey>(plan?.recurrenceMode ?? "AUTO_POST");
  const [autoDay, setAutoDay] = useState(
    plan?.autoContributionDay ? String(plan.autoContributionDay) : "5"
  );
  const [autoEmployeeBRL, setAutoEmployeeBRL] = useState(
    plan?.autoEmployeeAmountBRL ? String(plan.autoEmployeeAmountBRL) : ""
  );
  const [autoEmployerBRL, setAutoEmployerBRL] = useState(
    plan?.autoEmployerAmountBRL ? String(plan.autoEmployerAmountBRL) : ""
  );
  const [autoStartDate, setAutoStartDate] = useState(
    plan?.autoContributionStartDate ?? todayISO
  );

  // Initial balance (create mode only)
  const [includeInitialBalance, setIncludeInitialBalance] = useState(
    mode === "create"
  );
  const [initialDate, setInitialDate] = useState(todayISO);
  const [initialAmountBRL, setInitialAmountBRL] = useState("");
  const [showInitialAdvanced, setShowInitialAdvanced] = useState(false);
  const [initialShares, setInitialShares] = useState("");
  const [initialEmployeeCostBRL, setInitialEmployeeCostBRL] = useState("");
  const [initialEmployerCostBRL, setInitialEmployerCostBRL] = useState("");
  const [initialTaxDate, setInitialTaxDate] = useState("");

  const [notes, setNotes] = useState(plan?.notes ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLookupCvm() {
    setLookupError(null);
    setLookupResult(null);
    const digits = normalizeCnpj(fundCnpj);
    if (!isValidCnpj(digits)) {
      setLookupError("Digite um CNPJ válido com 14 dígitos antes de buscar.");
      return;
    }

    setLookupLoading(true);
    try {
      const res = await fetch(
        `/api/pension/lookup-fund?cnpj=${encodeURIComponent(digits)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setLookupError(
          data.error || "Não foi possível localizar este fundo na CVM."
        );
        return;
      }
      const found = data as LookupResult;
      setLookupResult(found);
      setFundCnpj(found.cnpjFormatted);
      if (found.fundName) {
        setFundName(found.fundName);
        if (!name.trim()) {
          setName(found.fundName.slice(0, 80));
        }
      }
      if (found.subClasses.length === 1) {
        setFundSubClassId(found.subClasses[0].id);
      } else if (found.subClasses.length === 0) {
        setFundSubClassId("");
      }
    } catch {
      setLookupError(
        "Falha de conexão ao consultar a CVM. Você ainda pode salvar o CNPJ e sincronizar depois."
      );
    } finally {
      setLookupLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("Informe o nome do fundo ou plano.");
      return;
    }

    const cleanedCnpj = fundCnpj.trim() ? normalizeCnpj(fundCnpj) : null;
    if (priceMode === "AUTO_CVM") {
      if (!cleanedCnpj || !isValidCnpj(cleanedCnpj)) {
        setError(
          "Informe um CNPJ válido (14 dígitos) para atualização automática pela CVM, ou mude para Manual."
        );
        return;
      }
    } else if (cleanedCnpj && !isValidCnpj(cleanedCnpj)) {
      setError("CNPJ informado é inválido.");
      return;
    }

    const parsedVesting = vestingPct.trim()
      ? parseLocaleNumber(vestingPct)
      : null;
    if (
      parsedVesting !== null &&
      (parsedVesting < 0 || parsedVesting > 100)
    ) {
      setError("O vesting deve ficar entre 0% e 100%.");
      return;
    }

    const parsedEmp = parseLocaleNumber(autoEmployeeBRL);
    const parsedEr = parseLocaleNumber(autoEmployerBRL);
    const parsedDay = Number.parseInt(autoDay, 10);

    if (autoEnabled) {
      if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > 28) {
        setError("Escolha um dia do mês entre 1 e 28 para o aporte recorrente.");
        return;
      }
      if ((parsedEmp ?? 0) <= 0 && (parsedEr ?? 0) <= 0) {
        setError(
          "Informe o valor do seu aporte mensal ou do match da empresa."
        );
        return;
      }
    }

    let initialBalancePayload: Record<string, unknown> | undefined;
    if (mode === "create" && includeInitialBalance) {
      const parsedAmount = parseLocaleNumber(initialAmountBRL);
      if (parsedAmount === null || parsedAmount <= 0) {
        setError(
          "Informe o saldo atual (maior que zero) na seção de Posição Inicial, ou desative essa opção."
        );
        return;
      }
      const parsedShares = parseLocaleNumber(initialShares);
      const parsedEmpCost = parseLocaleNumber(initialEmployeeCostBRL);
      const parsedErCost = parseLocaleNumber(initialEmployerCostBRL);

      initialBalancePayload = {
        date: initialDate || todayISO,
        taxDate: initialTaxDate.trim() || null,
        amountBRL: parsedAmount,
        shares: parsedShares && parsedShares > 0 ? parsedShares : null,
        employeeCostBRL:
          parsedEmpCost !== null && parsedEmpCost >= 0 ? parsedEmpCost : null,
        employerCostBRL:
          parsedErCost !== null && parsedErCost >= 0 ? parsedErCost : null,
      };
    }

    const parsedManualQuota = parseLocaleNumber(manualQuotaPrice);

    const payload: Record<string, unknown> = {
      name: name.trim(),
      institution: institution.trim() || null,
      planType,
      taxRegime,
      isCorporate,
      employerName: isCorporate ? employerName.trim() || null : null,
      vestingPct: isCorporate ? parsedVesting : null,
      fundCnpj: cleanedCnpj,
      fundSubClassId: fundSubClassId.trim(),
      fundName: fundName.trim() || null,
      priceMode,
      manualQuotaPrice:
        priceMode === "MANUAL" ? (parsedManualQuota ?? 1) : null,
      autoContributionEnabled: autoEnabled,
      recurrenceMode,
      autoContributionDay: autoEnabled ? parsedDay : null,
      autoEmployeeAmountBRL: autoEnabled ? (parsedEmp ?? 0) : null,
      autoEmployerAmountBRL: autoEnabled ? (parsedEr ?? 0) : null,
      autoContributionStartDate: autoEnabled ? autoStartDate || todayISO : null,
      notes: notes.trim() || null,
    };

    if (initialBalancePayload) {
      payload.initialBalance = initialBalancePayload;
    }

    setSubmitting(true);
    try {
      const url =
        mode === "edit" && plan
          ? `/api/pension/plans/${plan.id}`
          : "/api/pension/plans";
      const method = mode === "edit" ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Erro ao salvar fundo de previdência.");
        return;
      }

      await onSaved();
      onClose();
    } catch {
      setError("Erro de conexão ao salvar o fundo.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={
          mode === "edit"
            ? "Editar fundo de previdência"
            : "Novo fundo de previdência"
        }
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {mode === "edit"
                ? "Editar Fundo de Previdência"
                : "Novo Fundo de Previdência"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cadastre cada fundo separadamente — todos são consolidados no
              topo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form
          id="pension-plan-form"
          onSubmit={handleSubmit}
          className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5"
        >
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Identification */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nome do fundo / plano *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Icatu PGBL Conservador"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Seguradora / Instituição
              </label>
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="Ex.: Icatu Seguros"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Plan Type + Tax Regime */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Modalidade
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-950">
                {(["PGBL", "VGBL"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setPlanType(t)}
                    className={cn(
                      "rounded-lg py-1.5 text-xs font-semibold transition-colors",
                      planType === t
                        ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                        : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Tributação
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-950">
                {(
                  [
                    { value: "REGRESSIVE", label: "Regressivo" },
                    { value: "PROGRESSIVE", label: "Progressivo" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setTaxRegime(item.value)}
                    className={cn(
                      "rounded-lg py-1.5 text-xs font-semibold transition-colors",
                      taxRegime === item.value
                        ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                        : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Corporate plan section */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Building2 className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                Previdência empresarial (com patrocinadora / match)
              </span>
              <input
                type="checkbox"
                checked={isCorporate}
                onChange={(e) => setIsCorporate(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-brand-600"
              />
            </label>

            {isCorporate && (
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Empresa patrocinadora (opcional)
                  </label>
                  <input
                    type="text"
                    value={employerName}
                    onChange={(e) => setEmployerName(e.target.value)}
                    placeholder="Nome da empresa"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Vesting atual da empresa (%) — vazio = 100%
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={vestingPct}
                    onChange={(e) => setVestingPct(e.target.value)}
                    placeholder="100"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}
          </div>

          {/* CVM Automatic Valuation */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Atualização de valor
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold dark:border-slate-700 dark:bg-slate-900">
                {(
                  [
                    { value: "AUTO_CVM", label: "Automático (CVM)" },
                    { value: "MANUAL", label: "Manual" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setPriceMode(m.value)}
                    className={cn(
                      "rounded-md px-2.5 py-1 transition-colors",
                      priceMode === m.value
                        ? "bg-brand-600 text-white"
                        : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {priceMode === "AUTO_CVM" ? (
              <div className="mt-3 space-y-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    CNPJ do fundo na CVM *
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={fundCnpj}
                      onChange={(e) => setFundCnpj(e.target.value)}
                      placeholder="00.000.000/0001-00"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleLookupCvm}
                      disabled={lookupLoading}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                    >
                      {lookupLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Search className="h-3.5 w-3.5" />
                      )}
                      Buscar na CVM
                    </button>
                  </div>
                </div>

                {lookupError && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400">
                    {lookupError}
                  </p>
                )}

                {lookupResult && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 p-2.5 text-[11px] text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <div className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <div className="min-w-0">
                        <p className="font-semibold">
                          {lookupResult.fundName || "Fundo encontrado na CVM"}
                        </p>
                        {lookupResult.latestQuota !== null &&
                          lookupResult.latestDate && (
                            <p className="mt-0.5 font-mono tabular-nums opacity-85">
                              Última cota: R${" "}
                              {lookupResult.latestQuota.toFixed(6)} (
                              {formatShortDateBR(lookupResult.latestDate)})
                            </p>
                          )}
                      </div>
                    </div>
                  </div>
                )}

                {lookupResult && lookupResult.subClasses.length > 1 && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Subclasse RCVM 175
                    </label>
                    <select
                      value={fundSubClassId}
                      onChange={(e) => setFundSubClassId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="">Padrão (classe principal)</option>
                      {lookupResult.subClasses.map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          {sc.name} ({sc.id})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {fundName && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Razão social (CVM)
                    </label>
                    <input
                      type="text"
                      value={fundName}
                      onChange={(e) => setFundName(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  No modo manual, o saldo acompanha seus lançamentos e
                  conciliações (padrão 1 cota = R$ 1,00).
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Valor da cota manual (R$)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={manualQuotaPrice}
                      onChange={(e) => setManualQuotaPrice(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      CNPJ (opcional)
                    </label>
                    <input
                      type="text"
                      value={fundCnpj}
                      onChange={(e) => setFundCnpj(e.target.value)}
                      placeholder="00.000.000/0001-00"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Automatic Monthly Payroll Contribution */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Sparkles className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                Aporte mensal recorrente (desconto em folha)
              </span>
              <input
                type="checkbox"
                checked={autoEnabled}
                onChange={(e) => setAutoEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-brand-600"
              />
            </label>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Desative se este fundo apenas guarda saldo acumulado (sem novos
              aportes mensais).
            </p>

            {autoEnabled && (
              <div className="mt-3 space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Seu aporte mensal (R$)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={autoEmployeeBRL}
                      onChange={(e) => setAutoEmployeeBRL(e.target.value)}
                      placeholder="Ex.: 1000"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Match da empresa (R$)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={autoEmployerBRL}
                      onChange={(e) => setAutoEmployerBRL(e.target.value)}
                      placeholder="Ex.: 1000"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Dia do mês (1 a 28)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={28}
                      value={autoDay}
                      onChange={(e) => setAutoDay(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Início dos aportes
                    </label>
                    <input
                      type="date"
                      value={autoStartDate}
                      onChange={(e) => setAutoStartDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <span className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Modo de lançamento
                  </span>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
                    {(
                      [
                        { value: "AUTO_POST", label: "Lançar automático" },
                        { value: "MANUAL_CONFIRM", label: "Confirmar em 1 clique" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setRecurrenceMode(opt.value)}
                        className={cn(
                          "rounded-md py-1 text-[11px] font-semibold transition-colors",
                          recurrenceMode === opt.value
                            ? "bg-brand-600 text-white"
                            : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Initial Balance (create mode only) */}
          {mode === "create" && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Já possui saldo acumulado neste fundo?
                </span>
                <input
                  type="checkbox"
                  checked={includeInitialBalance}
                  onChange={(e) => setIncludeInitialBalance(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                />
              </label>

              {includeInitialBalance && (
                <div className="mt-3 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Saldo atual no extrato (R$) *
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={initialAmountBRL}
                        onChange={(e) => setInitialAmountBRL(e.target.value)}
                        placeholder="Ex.: 45000,00"
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Data de referência
                      </label>
                      <input
                        type="date"
                        value={initialDate}
                        onChange={(e) => setInitialDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowInitialAdvanced((prev) => !prev)}
                    className="text-[11px] font-semibold text-brand-600 hover:underline dark:text-brand-400"
                  >
                    {showInitialAdvanced
                      ? "Ocultar detalhes avançados (cotas, seu bolso vs. empresa, data IR)"
                      : "+ Informar cotas exatas, custo seu bolso vs. empresa ou data para IR"}
                  </button>

                  {showInitialAdvanced && (
                    <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Cotas exatas (do extrato Icatu)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={initialShares}
                          onChange={(e) => setInitialShares(e.target.value)}
                          placeholder="Opcional (calculado via CVM)"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Data média para IR regressivo
                        </label>
                        <input
                          type="date"
                          value={initialTaxDate}
                          onChange={(e) => setInitialTaxDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Total aportado por você (R$)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={initialEmployeeCostBRL}
                          onChange={(e) =>
                            setInitialEmployeeCostBRL(e.target.value)
                          }
                          placeholder="Opcional"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Total aportado pela empresa (R$)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={initialEmployerCostBRL}
                          onChange={(e) =>
                            setInitialEmployerCostBRL(e.target.value)
                          }
                          placeholder="Opcional"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Observações (opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Fundo anterior congelado após troca de estratégia"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </form>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3 sm:px-5 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="pension-plan-form"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-700 disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {mode === "edit" ? "Salvar alterações" : "Cadastrar fundo"}
          </button>
        </div>
      </div>
    </div>
  );
}
