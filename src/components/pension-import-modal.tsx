"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  PENSION_MOVEMENT_TYPE_LABELS,
  formatCnpj,
  isValidCnpj,
  normalizeCnpj,
  type PensionMovementTypeKey,
  type PensionPlanSummary,
  type PensionPlanTypeKey,
  type PensionTaxRegimeKey,
} from "@/lib/domain/pension";
import {
  PENSION_CSV_TEMPLATE,
  type DetectedImportFund,
  type PensionImportPreviewResult,
} from "@/lib/domain/pension-import";
import { maskBRL } from "@/lib/privacy";
import { cn } from "@/lib/utils";

interface PensionImportModalProps {
  existingPlans: PensionPlanSummary[];
  isPrivate: boolean;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}

interface FundMappingDraft {
  action: "EXISTING" | "CREATE";
  planId: string;
  name: string;
  institution: string;
  planType: PensionPlanTypeKey;
  taxRegime: PensionTaxRegimeKey;
  isCorporate: boolean;
  fundCnpj: string;
  fundSubClassId: string;
  fundName: string;
  cvmStatus: "idle" | "loading" | "found" | "error";
  cvmMessage: string | null;
}

const EDITABLE_MOVEMENT_TYPES: PensionMovementTypeKey[] = [
  "EMPLOYEE_CONTRIBUTION",
  "EMPLOYER_CONTRIBUTION",
  "PORTABILITY_IN",
  "PORTABILITY_OUT",
  "REDEMPTION",
  "INITIAL_BALANCE",
  "RECONCILIATION",
];

function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function getTypePillClass(type: PensionMovementTypeKey): string {
  switch (type) {
    case "EMPLOYEE_CONTRIBUTION":
      return "bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300";
    case "EMPLOYER_CONTRIBUTION":
      return "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300";
    case "PORTABILITY_IN":
    case "INITIAL_BALANCE":
      return "bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300";
    case "PORTABILITY_OUT":
    case "REDEMPTION":
      return "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300";
    case "RECONCILIATION":
      return "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300";
  }
}

export function PensionImportModal({
  existingPlans,
  isPrivate,
  onClose,
  onImported,
}: PensionImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<"UPLOAD" | "PREVIEW" | "DONE">("UPLOAD");
  const [files, setFiles] = useState<File[]>([]);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [preview, setPreview] = useState<PensionImportPreviewResult | null>(
    null
  );
  const [fundMappings, setFundMappings] = useState<
    Record<string, FundMappingDraft>
  >({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [rowTypeOverrides, setRowTypeOverrides] = useState<
    Record<string, PensionMovementTypeKey>
  >({});
  const [showDuplicates, setShowDuplicates] = useState(true);

  const [commitResult, setCommitResult] = useState<{
    createdPlansCount: number;
    createdMovementsCount: number;
    skippedDuplicatesCount: number;
  } | null>(null);

  function addFiles(incoming: FileList | null) {
    if (!incoming || incoming.length === 0) return;
    setError(null);
    const next = [...files];
    for (const file of Array.from(incoming)) {
      const exists = next.some(
        (f) => f.name === file.name && f.size === file.size
      );
      if (!exists) next.push(file);
    }
    setFiles(next.slice(0, 10));
  }

  function removeFile(idx: number) {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  function handleDownloadTemplate() {
    const blob = new Blob([`\uFEFF${PENSION_CSV_TEMPLATE}\n`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "modelo-previdencia-rupees.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleParseFiles() {
    if (files.length === 0) {
      setError("Selecione pelo menos um arquivo PDF ou CSV.");
      return;
    }

    setError(null);
    setParsing(true);
    try {
      const formData = new FormData();
      for (const file of files) {
        formData.append("files", file);
      }

      const res = await fetch("/api/pension/import/preview", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Não foi possível ler o extrato enviado.");
        return;
      }

      const parsed = data as PensionImportPreviewResult;
      setPreview(parsed);

      const initialMappings: Record<string, FundMappingDraft> = {};
      for (const fund of parsed.detectedFunds) {
        initialMappings[fund.fundKey] = buildInitialFundDraft(
          fund,
          existingPlans
        );
      }
      setFundMappings(initialMappings);

      const initialSelected = new Set<string>();
      for (const row of parsed.rows) {
        if (!row.isDuplicate) {
          initialSelected.add(row.tempId);
        }
      }
      setSelectedIds(initialSelected);
      setRowTypeOverrides({});
      setStep("PREVIEW");
    } catch {
      setError("Erro de conexão ao analisar os arquivos.");
    } finally {
      setParsing(false);
    }
  }

  async function handleLookupCvmForFund(fundKey: string) {
    const draft = fundMappings[fundKey];
    if (!draft) return;
    const digits = normalizeCnpj(draft.fundCnpj);
    if (!isValidCnpj(digits)) {
      setFundMappings((prev) => ({
        ...prev,
        [fundKey]: {
          ...prev[fundKey],
          cvmStatus: "error",
          cvmMessage: "Digite um CNPJ válido (14 dígitos).",
        },
      }));
      return;
    }

    setFundMappings((prev) => ({
      ...prev,
      [fundKey]: { ...prev[fundKey], cvmStatus: "loading", cvmMessage: null },
    }));

    try {
      const res = await fetch(
        `/api/pension/lookup-fund?cnpj=${encodeURIComponent(digits)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setFundMappings((prev) => ({
          ...prev,
          [fundKey]: {
            ...prev[fundKey],
            cvmStatus: "error",
            cvmMessage:
              data.error || "Fundo não encontrado na base pública da CVM.",
          },
        }));
        return;
      }

      setFundMappings((prev) => ({
        ...prev,
        [fundKey]: {
          ...prev[fundKey],
          fundCnpj: data.cnpjFormatted || formatCnpj(digits),
          fundName: data.fundName || prev[fundKey].fundName,
          fundSubClassId:
            Array.isArray(data.subClasses) && data.subClasses.length === 1
              ? data.subClasses[0].id
              : "",
          cvmStatus: "found",
          cvmMessage: data.latestQuota
            ? `Encontrado · última cota R$ ${Number(data.latestQuota).toFixed(6)}`
            : data.fundName || "Fundo localizado na CVM",
        },
      }));
    } catch {
      setFundMappings((prev) => ({
        ...prev,
        [fundKey]: {
          ...prev[fundKey],
          cvmStatus: "error",
          cvmMessage: "CVM indisponível no momento. Você ainda pode salvar o CNPJ.",
        },
      }));
    }
  }

  const visibleRows = useMemo(() => {
    if (!preview) return [];
    return preview.rows.filter((r) => showDuplicates || !r.isDuplicate);
  }, [preview, showDuplicates]);

  const selectedRows = useMemo(() => {
    if (!preview) return [];
    return preview.rows.filter((r) => selectedIds.has(r.tempId));
  }, [preview, selectedIds]);

  function toggleRow(tempId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(tempId)) next.delete(tempId);
      else next.add(tempId);
      return next;
    });
  }

  function selectAllNew() {
    if (!preview) return;
    setSelectedIds(
      new Set(preview.rows.filter((r) => !r.isDuplicate).map((r) => r.tempId))
    );
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function handleCommitImport() {
    if (!preview || selectedRows.length === 0) {
      setError("Selecione pelo menos um lançamento para importar.");
      return;
    }

    setError(null);
    const usedKeys = new Set(selectedRows.map((r) => r.fundKey));
    const mappingsPayload: Record<string, unknown> = {};

    for (const key of usedKeys) {
      const m = fundMappings[key];
      if (!m) {
        setError(`Fundo "${key}" sem destino configurado.`);
        return;
      }
      if (m.action === "EXISTING") {
        if (!m.planId) {
          setError(`Escolha um fundo existente ou selecione "Criar novo fundo" para ${m.name}.`);
          return;
        }
        mappingsPayload[key] = { action: "EXISTING", planId: m.planId };
      } else {
        if (!m.name.trim()) {
          setError("Informe o nome de todos os novos fundos a criar.");
          return;
        }
        const cleanedCnpj = m.fundCnpj.trim() ? normalizeCnpj(m.fundCnpj) : null;
        if (cleanedCnpj && !isValidCnpj(cleanedCnpj)) {
          setError(`CNPJ inválido para o fundo "${m.name}".`);
          return;
        }
        mappingsPayload[key] = {
          action: "CREATE",
          name: m.name.trim(),
          institution: m.institution.trim() || "Icatu Seguros",
          planType: m.planType,
          taxRegime: m.taxRegime,
          isCorporate: m.isCorporate,
          fundCnpj: cleanedCnpj,
          fundSubClassId: m.fundSubClassId.trim(),
          fundName: m.fundName.trim() || m.name.trim(),
          priceMode: cleanedCnpj ? "AUTO_CVM" : "MANUAL",
        };
      }
    }

    const movementsPayload = selectedRows.map((r) => {
      const effectiveType = rowTypeOverrides[r.tempId] ?? r.type;
      const isPortIn = effectiveType === "PORTABILITY_IN";
      return {
        fundKey: r.fundKey,
        date: r.date,
        taxDate: r.taxDate,
        type: effectiveType,
        amountBRL: r.amountBRL,
        employeeCostBRL: isPortIn
          ? (r.employeeCostBRL ?? (r.originBucket === "EMPLOYER" ? 0 : r.amountBRL))
          : null,
        employerCostBRL: isPortIn
          ? (r.employerCostBRL ?? (r.originBucket === "EMPLOYER" ? r.amountBRL : 0))
          : null,
        shares: r.shares,
        quotaPrice: r.quotaPrice,
        certificate: r.certificate,
        notes: r.notes,
      };
    });

    setCommitting(true);
    try {
      const res = await fetch("/api/pension/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fundMappings: mappingsPayload,
          movements: movementsPayload,
          skipDuplicates: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Erro ao gravar os lançamentos importados.");
        return;
      }

      setCommitResult(data);
      setStep("DONE");
      await onImported();
    } catch {
      setError("Erro de conexão ao salvar os lançamentos.");
    } finally {
      setCommitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Importar extrato de previdência"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Importar Extrato de Previdência
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {step === "UPLOAD" &&
                "Envie um ou mais PDFs da Icatu (ex.: 1 por ano) ou uma planilha CSV."}
              {step === "PREVIEW" &&
                "Vincule os fundos detectados e confira os lançamentos antes de gravar."}
              {step === "DONE" && "Importação concluída com sucesso."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar importador"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: UPLOAD */}
          {step === "UPLOAD" && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  addFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-5 py-8 text-center transition-colors hover:border-brand-500 hover:bg-brand-50/30 dark:border-slate-700 dark:bg-slate-950/40 dark:hover:border-brand-500/70"
              >
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-400">
                  <Upload className="h-5 w-5" />
                </span>
                <p className="mt-3 text-sm font-bold text-slate-900 dark:text-slate-100">
                  Toque para selecionar ou arraste os arquivos aqui
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                  Aceita <strong>Extrato Previdência Privada da Icatu (PDF)</strong>{" "}
                  — você pode enviar vários anos juntos — ou{" "}
                  <strong>CSV</strong>. Duplicados são detectados automaticamente.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.csv,.txt,application/pdf,text/csv"
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = "";
                  }}
                  className="hidden"
                />
              </div>

              {files.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Arquivos selecionados ({files.length})
                  </p>
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {files.map((file, idx) => {
                      const isPdf = file.name.toLowerCase().endsWith(".pdf");
                      return (
                        <div
                          key={`${file.name}-${file.size}`}
                          className="flex items-center justify-between gap-2 bg-white px-3 py-2 text-xs dark:bg-slate-900"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            {isPdf ? (
                              <FileText className="h-4 w-4 shrink-0 text-rose-500" />
                            ) : (
                              <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" />
                            )}
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                              {file.name}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-slate-400">
                              {(file.size / 1024).toFixed(0)} KB
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => removeFile(idx)}
                            aria-label={`Remover ${file.name}`}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/50">
                <span className="text-slate-600 dark:text-slate-400">
                  Prefere importar de outra seguradora via planilha?
                </span>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:underline dark:text-brand-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar modelo CSV
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: PREVIEW & MAPPING */}
          {step === "PREVIEW" && preview && (
            <div className="space-y-4">
              {/* Per-file reconciliation status */}
              <div className="space-y-2">
                {preview.files.map((f) => {
                  const inflowsMatch =
                    f.declaredInflowsBRL !== null &&
                    Math.abs(f.parsedInflowsBRL - f.declaredInflowsBRL) <= 0.05;
                  const outflowsMatch =
                    f.declaredOutflowsBRL !== null &&
                    Math.abs(f.parsedOutflowsBRL - f.declaredOutflowsBRL) <= 0.05;
                  const verified =
                    f.format === "ICATU_PDF" && inflowsMatch && outflowsMatch;

                  return (
                    <div
                      key={f.fileName}
                      className={cn(
                        "rounded-xl border px-3.5 py-2.5 text-xs",
                        f.warnings.length > 0
                          ? "border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/30"
                          : "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/50 dark:bg-emerald-950/25"
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                          {verified ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />
                          )}
                          {f.fileName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
                          {f.periodFrom && f.periodTo
                            ? `${formatDateBR(f.periodFrom)} → ${formatDateBR(f.periodTo)} · `
                            : ""}
                          {f.parsedCount} linhas
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
                        <span>
                          Entradas: <strong>{maskBRL(f.parsedInflowsBRL, isPrivate)}</strong>
                          {inflowsMatch && " ✓"}
                        </span>
                        {f.parsedOutflowsBRL > 0 && (
                          <span>
                            Saídas: <strong>{maskBRL(f.parsedOutflowsBRL, isPrivate)}</strong>
                            {outflowsMatch && " ✓"}
                          </span>
                        )}
                      </div>

                      {f.warnings.map((w, wi) => (
                        <p
                          key={wi}
                          className="mt-1 text-[11px] text-amber-800 dark:text-amber-300"
                        >
                          {w}
                        </p>
                      ))}
                    </div>
                  );
                })}
              </div>

              {/* Fund Mappings */}
              {preview.detectedFunds.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-slate-300">
                    Fundos detectados ({preview.detectedFunds.length})
                  </h3>

                  <div className="space-y-2.5">
                    {preview.detectedFunds.map((fund) => {
                      const draft = fundMappings[fund.fundKey];
                      if (!draft) return null;

                      return (
                        <div
                          key={fund.fundKey}
                          className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                {fund.fundName}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                {fund.planType} ·{" "}
                                {fund.taxRegime === "REGRESSIVE"
                                  ? "Regressivo"
                                  : "Progressivo"}{" "}
                                · {fund.movementCount} lançamentos (
                                {fund.newMovementCount} novos)
                              </p>
                            </div>

                            <select
                              aria-label={`Destino para ${fund.fundName}`}
                              value={
                                draft.action === "EXISTING"
                                  ? draft.planId
                                  : "__CREATE__"
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                setFundMappings((prev) => ({
                                  ...prev,
                                  [fund.fundKey]:
                                    val === "__CREATE__"
                                      ? {
                                          ...prev[fund.fundKey],
                                          action: "CREATE",
                                          planId: "",
                                        }
                                      : {
                                          ...prev[fund.fundKey],
                                          action: "EXISTING",
                                          planId: val,
                                        },
                                }));
                              }}
                              className="h-8 max-w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            >
                              <option value="__CREATE__">
                                + Criar novo fundo automaticamente
                              </option>
                              {existingPlans.map((p) => (
                                <option key={p.id} value={p.id}>
                                  Vincular a: {p.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          {draft.action === "CREATE" && (
                            <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-slate-200/70 pt-2.5 sm:grid-cols-2 dark:border-slate-800">
                              <div>
                                <label className="mb-0.5 block text-[10px] font-semibold text-slate-500 uppercase">
                                  Nome no Rupees
                                </label>
                                <input
                                  type="text"
                                  value={draft.name}
                                  onChange={(e) =>
                                    setFundMappings((prev) => ({
                                      ...prev,
                                      [fund.fundKey]: {
                                        ...prev[fund.fundKey],
                                        name: e.target.value,
                                      },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                              </div>

                              <div>
                                <label className="mb-0.5 block text-[10px] font-semibold text-slate-500 uppercase">
                                  CNPJ na CVM (opcional — pode por depois)
                                </label>
                                <div className="flex gap-1.5">
                                  <input
                                    type="text"
                                    value={draft.fundCnpj}
                                    onChange={(e) =>
                                      setFundMappings((prev) => ({
                                        ...prev,
                                        [fund.fundKey]: {
                                          ...prev[fund.fundKey],
                                          fundCnpj: e.target.value,
                                          cvmStatus: "idle",
                                          cvmMessage: null,
                                        },
                                      }))
                                    }
                                    placeholder="00.000.000/0001-00"
                                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                  />
                                  <button
                                    type="button"
                                    disabled={draft.cvmStatus === "loading"}
                                    onClick={() =>
                                      handleLookupCvmForFund(fund.fundKey)
                                    }
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
                                  >
                                    {draft.cvmStatus === "loading" ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Search className="h-3 w-3" />
                                    )}
                                    CVM
                                  </button>
                                </div>
                                {draft.cvmMessage && (
                                  <p
                                    className={cn(
                                      "mt-1 text-[10px]",
                                      draft.cvmStatus === "found"
                                        ? "text-emerald-700 dark:text-emerald-400"
                                        : "text-rose-600 dark:text-rose-400"
                                    )}
                                  >
                                    {draft.cvmMessage}
                                  </p>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Movements Preview Table */}
              {preview.rows.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        Lançamentos ({selectedRows.length}/{preview.rows.length})
                      </span>
                      {preview.summary.duplicateCount > 0 && (
                        <span className="rounded-md bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          {preview.summary.duplicateCount} duplicados
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {preview.summary.duplicateCount > 0 && (
                        <label className="inline-flex cursor-pointer items-center gap-1 text-slate-600 dark:text-slate-400">
                          <input
                            type="checkbox"
                            checked={showDuplicates}
                            onChange={(e) =>
                              setShowDuplicates(e.target.checked)
                            }
                            className="h-3.5 w-3.5 rounded accent-brand-600"
                          />
                          Ver duplicados
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={selectAllNew}
                        className="font-semibold text-brand-600 hover:underline dark:text-brand-400"
                      >
                        Marcar novos
                      </button>
                      <button
                        type="button"
                        onClick={clearSelection}
                        className="font-semibold text-slate-500 hover:underline dark:text-slate-400"
                      >
                        Limpar
                      </button>
                    </div>
                  </div>

                  <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                    {visibleRows.map((row) => {
                      const checked = selectedIds.has(row.tempId);
                      const effectiveType =
                        rowTypeOverrides[row.tempId] ?? row.type;

                      return (
                        <div
                          key={row.tempId}
                          className={cn(
                            "flex items-start gap-2.5 px-3 py-2.5 text-xs transition-colors",
                            row.isDuplicate && "bg-slate-50/70 opacity-65 dark:bg-slate-950/40"
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRow(row.tempId)}
                            className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-600"
                          />

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-semibold text-slate-700 tabular-nums dark:text-slate-300">
                                {formatDateBR(row.date)}
                              </span>
                              <select
                                aria-label="Tipo do lançamento"
                                value={effectiveType}
                                onChange={(e) =>
                                  setRowTypeOverrides((prev) => ({
                                    ...prev,
                                    [row.tempId]: e.target
                                      .value as PensionMovementTypeKey,
                                  }))
                                }
                                className={cn(
                                  "rounded-md px-1.5 py-0.5 text-[10px] font-semibold focus:outline-none",
                                  getTypePillClass(effectiveType)
                                )}
                              >
                                {EDITABLE_MOVEMENT_TYPES.map((t) => (
                                  <option key={t} value={t}>
                                    {PENSION_MOVEMENT_TYPE_LABELS[t]}
                                  </option>
                                ))}
                              </select>
                              {row.originTag && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                  {row.originTag}
                                </span>
                              )}
                              {row.isDuplicate && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                  Duplicado
                                </span>
                              )}
                            </div>

                            <p className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-300">
                              {row.fundName}
                            </p>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                              {row.shares !== null && (
                                <span>
                                  {isPrivate
                                    ? "••• cotas"
                                    : `${row.shares.toLocaleString("pt-BR", {
                                        maximumFractionDigits: 4,
                                      })} cotas`}
                                </span>
                              )}
                              {row.quotaPrice !== null && (
                                <span>
                                  Cota R${" "}
                                  {row.quotaPrice.toLocaleString("pt-BR", {
                                    minimumFractionDigits: 4,
                                    maximumFractionDigits: 6,
                                  })}
                                </span>
                              )}
                              {row.taxDate !== row.date && (
                                <span className="text-cyan-700 dark:text-cyan-400">
                                  IR desde {formatDateBR(row.taxDate)}
                                </span>
                              )}
                            </div>
                          </div>

                          <span
                            className={cn(
                              "shrink-0 font-mono text-xs font-bold tabular-nums",
                              row.direction === "OUT"
                                ? "text-rose-600 dark:text-rose-400"
                                : effectiveType === "EMPLOYER_CONTRIBUTION"
                                  ? "text-emerald-700 dark:text-emerald-400"
                                  : "text-slate-900 dark:text-slate-100"
                            )}
                          >
                            {row.direction === "OUT" ? "-" : ""}
                            {maskBRL(row.amountBRL, isPrivate)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 3: DONE */}
          {step === "DONE" && commitResult && (
            <div className="flex flex-col items-center py-6 text-center">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <CheckCircle2 className="h-6 w-6" />
              </span>
              <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                Extrato importado com sucesso!
              </h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                <strong>{commitResult.createdMovementsCount}</strong>{" "}
                {commitResult.createdMovementsCount === 1
                  ? "lançamento gravado"
                  : "lançamentos gravados"}{" "}
                com cotas exatas
                {commitResult.createdPlansCount > 0 &&
                  ` · ${commitResult.createdPlansCount} ${
                    commitResult.createdPlansCount === 1
                      ? "novo fundo criado"
                      : "novos fundos criados"
                  }`}
                {commitResult.skippedDuplicatesCount > 0 &&
                  ` · ${commitResult.skippedDuplicatesCount} duplicados ignorados`}
                .
              </p>
              <p className="mt-3 max-w-md rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <strong>Próximo passo:</strong> se algum fundo ainda estiver sem
                CNPJ da CVM, clique em <strong>Editar</strong> no card dele para
                vincular o CNPJ e ativar a atualização automática diária. No
                fundo com aporte mensal automático, defina a data de início para
                o mês seguinte ao último extrato importado.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 sm:px-5 dark:border-slate-800">
          {step === "UPLOAD" && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={files.length === 0 || parsing}
                onClick={handleParseFiles}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-60"
              >
                {parsing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Analisar extrato{files.length > 1 ? "s" : ""}
              </button>
            </>
          )}

          {step === "PREVIEW" && (
            <>
              <button
                type="button"
                disabled={committing}
                onClick={() => {
                  setStep("UPLOAD");
                  setError(null);
                }}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={selectedRows.length === 0 || committing}
                onClick={handleCommitImport}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-60"
              >
                {committing && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Importar {selectedRows.length}{" "}
                {selectedRows.length === 1 ? "lançamento" : "lançamentos"}
              </button>
            </>
          )}

          {step === "DONE" && (
            <div className="flex w-full justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-brand-600 px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-700"
              >
                Concluir
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function buildInitialFundDraft(
  fund: DetectedImportFund,
  existingPlans: PensionPlanSummary[]
): FundMappingDraft {
  const matched = fund.suggestedPlanId
    ? existingPlans.find((p) => p.id === fund.suggestedPlanId)
    : null;

  return {
    action: matched ? "EXISTING" : "CREATE",
    planId: matched?.id ?? "",
    name: fund.fundName,
    institution: fund.institution ?? "Icatu Seguros",
    planType: fund.planType,
    taxRegime: fund.taxRegime,
    isCorporate: fund.isCorporate,
    fundCnpj: "",
    fundSubClassId: "",
    fundName: fund.fundName,
    cvmStatus: "idle",
    cvmMessage: null,
  };
}
