import {
  type PensionMovementInput,
  type PensionMovementTypeKey,
  type PensionPlanInput,
  type PensionPlanTypeKey,
  type PensionTaxRegimeKey,
  round2,
  round8,
} from "./pension";

export interface PdfTextToken {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type StatementImportFormat = "ICATU_PDF" | "GENERIC_CSV";
export type PensionOriginBucket = "EMPLOYEE" | "EMPLOYER" | "UNKNOWN";

export interface ImportedFileSummary {
  fileName: string;
  format: StatementImportFormat;
  periodFrom: string | null;
  periodTo: string | null;
  parsedCount: number;
  declaredInflowsBRL: number | null;
  declaredOutflowsBRL: number | null;
  declaredEndingBalanceBRL: number | null;
  parsedInflowsBRL: number;
  parsedOutflowsBRL: number;
  warnings: string[];
}

export interface ParsedPensionStatementRow {
  tempId: string;
  sourceFileName: string;
  date: string; // "YYYY-MM-DD"
  taxDate: string; // "YYYY-MM-DD"
  direction: "IN" | "OUT";
  rawOperation: string;
  type: PensionMovementTypeKey;
  originBucket: PensionOriginBucket;
  originTag: string | null;
  certificate: string | null;
  fundKey: string;
  fundName: string;
  planType: PensionPlanTypeKey;
  taxRegime: PensionTaxRegimeKey;
  amountBRL: number;
  employeeCostBRL: number | null;
  employerCostBRL: number | null;
  shares: number | null;
  quotaPrice: number | null;
  notes: string;
  isDuplicate: boolean;
  duplicateReason: string | null;
  warnings: string[];
}

export interface DetectedImportFund {
  fundKey: string;
  fundName: string;
  institution: string | null;
  planType: PensionPlanTypeKey;
  taxRegime: PensionTaxRegimeKey;
  isCorporate: boolean;
  certificates: string[];
  suggestedPlanId: string | null;
  movementCount: number;
  newMovementCount: number;
  netShares: number;
}

export interface PensionImportPreviewResult {
  files: ImportedFileSummary[];
  detectedFunds: DetectedImportFund[];
  rows: ParsedPensionStatementRow[];
  summary: {
    totalParsed: number;
    newCount: number;
    duplicateCount: number;
    employeeContribCount: number;
    employerContribCount: number;
    portabilityCount: number;
    otherCount: number;
  };
}

export function stripAccents(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function normalizeFundKey(name: string): string {
  return stripAccents(name)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

export function parsePtBrDateToISO(raw: string): string | null {
  const m = raw.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) {
    const iso = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!iso) return null;
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1990 || year > 2100) {
    return null;
  }
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/**
 * Parses Brazilian localized numbers cleanly:
 * - "R$ 2.630,77" -> 2630.77
 * - "R$ 11.000.00" (Icatu PDF formatting edge case) -> 11000
 * - "1673,00005437" -> 1673.00005437
 * - "1.673,00005437" -> 1673.00005437
 * - "2630.77" -> 2630.77
 */
export function parsePtBrNumber(raw: string): number | null {
  const cleaned = raw
    .replace(/R\$/gi, "")
    .replace(/\s+/g, "")
    .trim();
  if (!cleaned) return null;

  // Sign handling
  const isNegative = cleaned.startsWith("-");
  const unsigned = cleaned.replace(/^[+-]/, "");
  if (!/^\d[\d.,]*$/.test(unsigned)) return null;

  let normalized: string;
  if (unsigned.includes(",")) {
    // Brazilian format: dots are thousands separators, comma is decimal separator
    normalized = unsigned.replace(/\./g, "").replace(",", ".");
  } else {
    const parts = unsigned.split(".");
    if (parts.length === 1) {
      normalized = unsigned;
    } else if (
      parts.length >= 2 &&
      parts[parts.length - 1].length === 2
    ) {
      // Handle "11.000.00" or "2630.77" where final .XX is cents
      const decimals = parts.pop()!;
      normalized = `${parts.join("")}.${decimals}`;
    } else if (parts.length === 2 && parts[1].length !== 3) {
      // Plain decimal number like "1.5724865" or "2.4"
      normalized = unsigned;
    } else {
      // Thousands-only dots like "11.000"
      normalized = parts.join("");
    }
  }

  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  return isNegative ? -num : num;
}

const DATE_TOKEN_RE = /^\d{2}\/\d{2}\/\d{4}$/;
const PAGE_FOOTER_RE = /^\d+\s+de\s+\d+$/i;

interface VisualLine {
  y: number;
  tokens: PdfTextToken[];
  text: string;
}

function groupTokensIntoLines(
  tokens: readonly PdfTextToken[],
  yTolerance = 3.5
): VisualLine[] {
  const nonEmpty = tokens
    .filter((t) => t.str.trim().length > 0)
    .slice()
    .sort((a, b) => {
      if (Math.abs(b.y - a.y) > yTolerance) return b.y - a.y;
      return a.x - b.x;
    });

  const lines: VisualLine[] = [];
  for (const tok of nonEmpty) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - tok.y) <= yTolerance) {
      last.tokens.push(tok);
    } else {
      lines.push({ y: tok.y, tokens: [tok], text: "" });
    }
  }

  for (const line of lines) {
    line.tokens.sort((a, b) => a.x - b.x);
    line.text = line.tokens.map((t) => t.str.trim()).join(" ").replace(/\s+/g, " ").trim();
  }

  return lines;
}

interface IcatuColumnLayout {
  fundoX: number;
  cotaX: number;
  qtdX: number;
  valorX: number;
}

const PURE_NUMERIC_COL_TOKEN_RE = /^(?:R\$\s*[\d.,]*|\d[\d.]*,\d{3,})$/i;

function detectIcatuColumnLayout(lines: readonly VisualLine[]): IcatuColumnLayout | null {
  for (const line of lines) {
    const norm = stripAccents(line.text).toUpperCase();
    if (
      norm.includes("MOVIMENTACAO") &&
      norm.includes("FUNDO") &&
      norm.includes("COTA")
    ) {
      // Inspect individual tokens sorted by X — NEVER rely on tok.width (which can be
      // inflated by headless-browser PDF generators and collapse distinct columns).
      const tokens = line.tokens
        .filter((tok) => tok.str.trim().length > 0)
        .slice()
        .sort((a, b) => a.x - b.x);

      let fundoX: number | null = null;
      let cotaX: number | null = null;
      let qtdX: number | null = null;
      let valorX: number | null = null;

      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        const t = stripAccents(tok.str).toUpperCase().trim();

        if ((t === "FUNDO" || t.startsWith("FUNDO")) && !t.includes("COTA")) {
          if (fundoX === null) fundoX = tok.x;
          continue;
        }

        if (
          t.includes("VALOR DA COTA") ||
          t === "VALOR DA" ||
          (t.includes("COTA") && !t.includes("QTD") && !t.includes("COTAS"))
        ) {
          if (cotaX === null) {
            // If "Valor" + "da" + "cota" were split into separate tokens, anchor at "Valor"
            let anchorX = tok.x;
            for (let j = i - 1; j >= Math.max(0, i - 2); j--) {
              const prevNorm = stripAccents(tokens[j].str).toUpperCase().trim();
              if (
                (prevNorm === "VALOR" || prevNorm === "DA" || prevNorm === "VALOR DA") &&
                tok.x - tokens[j].x <= 75
              ) {
                anchorX = tokens[j].x;
              }
            }
            cotaX = anchorX;
          }
          continue;
        }

        if (t.includes("QTD") || t.includes("COTAS")) {
          if (qtdX === null && (cotaX === null || tok.x > cotaX + 15)) {
            let anchorX = tok.x;
            for (let j = i - 1; j >= Math.max(0, i - 2); j--) {
              const prevNorm = stripAccents(tokens[j].str).toUpperCase().trim();
              if (
                (prevNorm.startsWith("QTD") || prevNorm === "DE") &&
                tok.x - tokens[j].x <= 65
              ) {
                anchorX = tokens[j].x;
              }
            }
            qtdX = anchorX;
          }
          continue;
        }

        if (t.includes("MOVIMENTADO")) {
          let anchorX = tok.x;
          if (i > 0) {
            const prevNorm = stripAccents(tokens[i - 1].str).toUpperCase().trim();
            if (prevNorm === "VALOR" && tok.x - tokens[i - 1].x <= 55) {
              anchorX = tokens[i - 1].x;
            }
          }
          valorX = anchorX;
        }
      }

      if (fundoX !== null && cotaX !== null && cotaX > fundoX + 30) {
        return {
          fundoX: fundoX - 6,
          // Keep cotaX cleanly left of right-aligned quota decimals while staying right of fund names
          cotaX: Math.max(fundoX + 60, cotaX - 24),
          qtdX: (qtdX ?? cotaX + 65) - 24,
          valorX: (valorX ?? (qtdX ?? cotaX + 65) + 75) - 24,
        };
      }
    }
  }
  return null;
}

/**
 * Self-calibrates column X boundaries directly from the actual movement rows
 * on the current page (using only token X start positions — zero reliance on
 * token widths or out-of-table disclaimer lines).
 */
function inferLayoutFromTableTokens(
  tableTokens: readonly PdfTextToken[],
  minDateX: number
): Partial<IcatuColumnLayout> {
  const middleAnchorXs: number[] = [];
  for (const t of tableTokens) {
    if (t.x <= minDateX + 18) continue;
    const s = t.str.trim();
    if (/^Cert\.?(?:\s*\d{5,})?$/i.test(s) || /^(?:PGBL|VGBL)\b/i.test(s)) {
      middleAnchorXs.push(t.x);
    }
  }

  const inferredFundoX =
    middleAnchorXs.length > 0 ? Math.min(...middleAnchorXs) - 6 : undefined;

  const minNumXThreshold = (inferredFundoX ?? minDateX + 55) + 40;
  const numericXs: number[] = [];
  for (const t of tableTokens) {
    if (t.x <= minNumXThreshold) continue;
    const s = t.str.trim();
    if (PURE_NUMERIC_COL_TOKEN_RE.test(s)) {
      numericXs.push(t.x);
    }
  }

  const inferredCotaX =
    numericXs.length > 0 ? Math.min(...numericXs) - 10 : undefined;

  return {
    fundoX: inferredFundoX,
    cotaX: inferredCotaX,
  };
}

function extractIcatuSummaryMetadata(lines: readonly VisualLine[]): {
  periodFrom: string | null;
  periodTo: string | null;
  declaredInflowsBRL: number | null;
  declaredOutflowsBRL: number | null;
  declaredEndingBalanceBRL: number | null;
} {
  let periodFrom: string | null = null;
  let periodTo: string | null = null;
  let declaredInflowsBRL: number | null = null;
  let declaredOutflowsBRL: number | null = null;
  let declaredEndingBalanceBRL: number | null = null;

  for (const line of lines) {
    const text = line.text;
    const norm = stripAccents(text).toUpperCase();

    if (norm.includes("HISTORICO DE MOVIMENTACOES")) {
      break;
    }

    const periodMatch = text.match(
      /(\d{2}\/\d{2}\/\d{4})\s+at[eé]\s+(\d{2}\/\d{2}\/\d{4})/i
    );
    if (periodMatch) {
      periodFrom = parsePtBrDateToISO(periodMatch[1]);
      periodTo = parsePtBrDateToISO(periodMatch[2]);
    }

    const moneyMatch = text.match(/R\$\s*([\d.,]+)/i);
    if (moneyMatch) {
      const value = parsePtBrNumber(moneyMatch[1]);
      if (value !== null) {
        if (/^ENTRADA\b/.test(norm) && declaredInflowsBRL === null) {
          declaredInflowsBRL = round2(value);
        } else if (/^SAIDA\b/.test(norm) && declaredOutflowsBRL === null) {
          declaredOutflowsBRL = round2(value);
        } else if (
          norm.startsWith("SALDO BRUTO FINAL") &&
          declaredEndingBalanceBRL === null
        ) {
          declaredEndingBalanceBRL = round2(value);
        }
      }
    }
  }

  return {
    periodFrom,
    periodTo,
    declaredInflowsBRL,
    declaredOutflowsBRL,
    declaredEndingBalanceBRL,
  };
}

function classifyOriginBucket(rawTagText: string): {
  bucket: PensionOriginBucket;
  cleanTag: string | null;
} {
  const norm = stripAccents(rawTagText).toUpperCase().replace(/\s+/g, " ").trim();
  if (!norm) return { bucket: "UNKNOWN", cleanTag: null };

  if (
    norm.includes("EMPR") ||
    norm.includes("PATROC") ||
    norm.includes("EMPRESA")
  ) {
    return { bucket: "EMPLOYER", cleanTag: rawTagText.trim() };
  }

  if (
    norm.includes("PARTICIP") ||
    norm.includes("LIVRE") ||
    norm.includes("VOLUNT") ||
    norm.includes("ADICIONAL") ||
    norm.includes("ESPORAD") ||
    norm.includes("PESSOAL")
  ) {
    return { bucket: "EMPLOYEE", cleanTag: rawTagText.trim() };
  }

  return { bucket: "UNKNOWN", cleanTag: rawTagText.trim() };
}

function classifyIcatuMovementType(
  direction: "IN" | "OUT",
  rawOperation: string,
  originBucket: PensionOriginBucket
): { type: PensionMovementTypeKey; warning: string | null } {
  const op = stripAccents(rawOperation).toUpperCase();

  if (op.includes("PORTABILIDADE") || op.includes("TRANSFERENCIA") || op.includes("MIGRACAO")) {
    return {
      type: direction === "IN" ? "PORTABILITY_IN" : "PORTABILITY_OUT",
      warning: null,
    };
  }

  if (direction === "OUT") {
    if (op.includes("RESGATE") || op.includes("SAQUE") || op.includes("CANCEL")) {
      return { type: "REDEMPTION", warning: null };
    }
    return {
      type: "REDEMPTION",
      warning: `Operação de saída "${rawOperation || "desconhecida"}" classificada como Resgate — confira antes de importar.`,
    };
  }

  // Direction === "IN"
  if (
    op.includes("CONTRIBUICAO") ||
    op.includes("APORTE") ||
    op.includes("DEPOSITO") ||
    op === ""
  ) {
    return {
      type:
        originBucket === "EMPLOYER"
          ? "EMPLOYER_CONTRIBUTION"
          : "EMPLOYEE_CONTRIBUTION",
      warning:
        originBucket === "UNKNOWN"
          ? "Origem da contribuição não identificada no extrato; classificada como Seu aporte."
          : null,
    };
  }

  return {
    type:
      originBucket === "EMPLOYER"
        ? "EMPLOYER_CONTRIBUTION"
        : "EMPLOYEE_CONTRIBUTION",
    warning: `Operação "${rawOperation}" classificada automaticamente — confira o tipo antes de importar.`,
  };
}

function parseMiddleFundoColumn(tokens: readonly PdfTextToken[]): {
  certificate: string | null;
  planType: PensionPlanTypeKey;
  taxRegime: PensionTaxRegimeKey;
  originBucket: PensionOriginBucket;
  originTag: string | null;
  fundName: string;
} {
  const lines = groupTokensIntoLines(tokens, 3.5);
  let certificate: string | null = null;
  let planType: PensionPlanTypeKey = "PGBL";
  let taxRegime: PensionTaxRegimeKey = "REGRESSIVE";
  let originBucket: PensionOriginBucket = "UNKNOWN";
  let originTag: string | null = null;
  const fundNameLines: string[] = [];

  for (const line of lines) {
    let remaining = line.text;

    // 1) Certificate line: "Cert. 000003945362"
    const certMatch = remaining.match(/Cert\.?\s*(\d{5,})/i);
    if (certMatch) {
      certificate = certMatch[1];
      remaining = remaining.replace(certMatch[0], "").trim();
      if (!remaining) continue;
    }

    // 2) Plan/Regime + Origin pill line: "PGBL REGRESSIVO BASICA EMPR."
    const normRem = stripAccents(remaining).toUpperCase();
    const hasPlanTag = /\b(PGBL|VGBL)\b/.test(normRem);
    const hasRegimeTag = /\b(REGRESSIVO|PROGRESSIVO)\b/.test(normRem);

    if (hasPlanTag || hasRegimeTag) {
      if (/\bVGBL\b/.test(normRem)) planType = "VGBL";
      else if (/\bPGBL\b/.test(normRem)) planType = "PGBL";

      if (/\bPROGRESSIVO\b/.test(normRem)) taxRegime = "PROGRESSIVE";
      else if (/\bREGRESSIVO\b/.test(normRem)) taxRegime = "REGRESSIVE";

      // Extract the origin tag remaining after removing PGBL/VGBL + REGRESSIVO/PROGRESSIVO
      const tagRemainder = remaining
        .replace(/\b(PGBL|VGBL)\b/gi, "")
        .replace(/\b(REGRESSIVO|PROGRESSIVO)\b/gi, "")
        .replace(/\s+/g, " ")
        .trim();

      if (tagRemainder) {
        const classified = classifyOriginBucket(tagRemainder);
        originBucket = classified.bucket;
        originTag = classified.cleanTag;
      }
      continue;
    }

    // Standalone origin tag line if wrapped separately
    if (
      originTag === null &&
      /^(BASICA|LIVRE|ADICIONAL|VOLUNT|PATROC|PARTICIP|ESPORAD)/i.test(normRem) &&
      remaining.length <= 28
    ) {
      const classified = classifyOriginBucket(remaining);
      if (classified.bucket !== "UNKNOWN") {
        originBucket = classified.bucket;
        originTag = classified.cleanTag;
        continue;
      }
    }

    if (remaining) {
      fundNameLines.push(remaining);
    }
  }

  const fundName = fundNameLines.join(" ").replace(/\s+/g, " ").trim();
  return {
    certificate,
    planType,
    taxRegime,
    originBucket,
    originTag,
    fundName: fundName || "Fundo Icatu",
  };
}

function parseNumericColumns(
  tokens: readonly PdfTextToken[],
  _layout: IcatuColumnLayout
): {
  quotaPrice: number | null;
  shares: number | null;
  amountBRL: number | null;
} {
  void _layout;
  const sorted = tokens
    .filter((t) => t.str.trim().length > 0)
    .slice()
    .sort((a, b) => a.x - b.x);

  if (sorted.length === 0) {
    return { quotaPrice: null, shares: null, amountBRL: null };
  }

  // Merge only split fragments of a single value ("R$" + "2.630,77", or "1673," + "00005437")
  // without relying on tok.width (which can be inflated and merge distinct columns).
  const chunks: string[] = [];
  let current = sorted[0].str.trim();

  for (let i = 1; i < sorted.length; i++) {
    const nextStr = sorted[i].str.trim();
    const isSplitDecimalFragment =
      !nextStr.toUpperCase().startsWith("R$") &&
      !current.toUpperCase().startsWith("R$") &&
      (current.endsWith(",") ||
        current.endsWith(".") ||
        nextStr.startsWith(",") ||
        nextStr.startsWith("."));

    if (current.toUpperCase() === "R$") {
      current = `${current} ${nextStr}`;
    } else if (isSplitDecimalFragment) {
      current = `${current}${nextStr}`;
    } else {
      chunks.push(current);
      current = nextStr;
    }
  }
  chunks.push(current);

  const mergedText = chunks.join(" ");
  let amountBRL: number | null = null;
  let quotaPrice: number | null = null;
  let shares: number | null = null;

  const moneyMatch = mergedText.match(/R\$\s*([\d.,]+)/i);
  if (moneyMatch) {
    amountBRL = parsePtBrNumber(moneyMatch[1]);
  }
  const withoutMoney = moneyMatch
    ? mergedText.replace(moneyMatch[0], " ")
    : mergedText;

  const nums = (withoutMoney.match(/\d[\d.,]*/g) ?? [])
    .map((raw) => parsePtBrNumber(raw))
    .filter((v): v is number => v !== null && v > 0);

  if (nums.length >= 2) {
    quotaPrice = nums[0];
    shares = nums[1];
    if (amountBRL === null && nums.length >= 3) {
      amountBRL = nums[2];
    }
  } else if (nums.length === 1 && amountBRL === null) {
    amountBRL = nums[0];
  }

  return {
    quotaPrice: quotaPrice !== null && quotaPrice > 0 ? round8(quotaPrice) : null,
    shares: shares !== null && shares > 0 ? round8(shares) : null,
    amountBRL: amountBRL !== null ? round2(Math.abs(amountBRL)) : null,
  };
}

/**
 * Parses an Icatu Seguros "Extrato Previdência Privada" PDF given per-page
 * positioned text tokens from `unpdf.extractTextItems()`.
 */
export function parseIcatuPdfPages(
  pages: readonly (readonly PdfTextToken[])[],
  fileName: string
): {
  fileSummary: ImportedFileSummary;
  rows: ParsedPensionStatementRow[];
} {
  const warnings: string[] = [];
  const allRows: ParsedPensionStatementRow[] = [];

  let periodFrom: string | null = null;
  let periodTo: string | null = null;
  let declaredInflowsBRL: number | null = null;
  let declaredOutflowsBRL: number | null = null;
  let declaredEndingBalanceBRL: number | null = null;

  let inHistoryTable = false;
  let stoppedAtFooterSection = false;
  let columnLayout: IcatuColumnLayout | null = null;
  let rowIndex = 0;

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    if (stoppedAtFooterSection) break;
    const rawTokens = pages[pageIdx] ?? [];
    if (rawTokens.length === 0) continue;

    const lines = groupTokensIntoLines(rawTokens, 3.5);

    // Extract page-1 consolidated metadata before the history table
    if (pageIdx === 0) {
      const meta = extractIcatuSummaryMetadata(lines);
      periodFrom = meta.periodFrom;
      periodTo = meta.periodTo;
      declaredInflowsBRL = meta.declaredInflowsBRL;
      declaredOutflowsBRL = meta.declaredOutflowsBRL;
      declaredEndingBalanceBRL = meta.declaredEndingBalanceBRL;
    }

    const detectedLayout = detectIcatuColumnLayout(lines);
    if (detectedLayout) {
      columnLayout = detectedLayout;
    }

    // Determine vertical bounds [tableTopY, tableBottomY] on this page
    let tableTopY = Infinity;
    let tableBottomY = -Infinity;

    for (const line of lines) {
      const norm = stripAccents(line.text).toUpperCase();

      // Page header ("ICATU Extrato Previdência Privada", "Data de Impressão:")
      if (
        norm.includes("EXTRATO PREVIDENCIA PRIVADA") ||
        norm.includes("DATA DE IMPRESSAO")
      ) {
        tableTopY = Math.min(tableTopY, line.y - 4);
        continue;
      }

      if (
        norm.includes("HISTORICO DE MOVIMENTACOES") ||
        (norm.includes("MOVIMENTACAO") &&
          norm.includes("FUNDO") &&
          norm.includes("COTA"))
      ) {
        inHistoryTable = true;
        tableTopY = Math.min(tableTopY, line.y - 4);
        continue;
      }

      if (
        norm.includes("RESERVA SOBRE O REGIME") ||
        norm.includes("OS PLANOS QUE POSSUEM O TERMO QUALIFICADO")
      ) {
        tableBottomY = Math.max(tableBottomY, line.y + 4);
        stoppedAtFooterSection = true;
        break;
      }

      if (PAGE_FOOTER_RE.test(line.text)) {
        tableBottomY = Math.max(tableBottomY, line.y + 4);
      }
    }

    // If page 1 never explicitly said "Histórico de movimentações", still allow parsing if table header or date rows exist
    if (!inHistoryTable && pageIdx === 0) {
      const hasAnyDateRow = lines.some(
        (l) =>
          l.y < tableTopY &&
          l.tokens.some((t) => DATE_TOKEN_RE.test(t.str.trim()))
      );
      if (hasAnyDateRow) {
        inHistoryTable = true;
      }
    }

    if (!inHistoryTable) continue;

    // Filter tokens strictly inside the table vertical zone BEFORE calibrating columns
    const tableTokens = rawTokens.filter((t) => {
      const s = t.str.trim();
      if (!s) return false;
      if (PAGE_FOOTER_RE.test(s)) return false;
      if (t.y >= tableTopY) return false;
      if (t.y <= tableBottomY) return false;
      return true;
    });

    // Find leftmost-column date anchors (each defines the start of one movement row)
    const allDateTokens = tableTokens.filter((t) =>
      DATE_TOKEN_RE.test(t.str.trim())
    );
    if (allDateTokens.length === 0) continue;

    const minDateX = allDateTokens.reduce(
      (min, t) => Math.min(min, t.x),
      Infinity
    );
    const dateAnchors = allDateTokens
      .filter((t) => t.x <= minDateX + 30)
      .sort((a, b) => b.y - a.y);

    // Self-calibrate column X coordinates from the actual movement rows on this page
    const inferred = inferLayoutFromTableTokens(tableTokens, minDateX);
    const maxTableX = tableTokens.reduce((acc, t) => Math.max(acc, t.x), 480);
    const resolvedFundoX =
      inferred.fundoX ?? columnLayout?.fundoX ?? minDateX + 55;
    const validHeaderCotaX =
      columnLayout &&
      columnLayout.cotaX > resolvedFundoX + 40 &&
      columnLayout.cotaX < maxTableX
        ? columnLayout.cotaX
        : undefined;
    const resolvedCotaX =
      validHeaderCotaX !== undefined && inferred.cotaX !== undefined
        ? Math.min(validHeaderCotaX, inferred.cotaX)
        : (inferred.cotaX ??
          validHeaderCotaX ??
          Math.max(resolvedFundoX + 100, maxTableX * 0.56));

    const effectiveLayout: IcatuColumnLayout = {
      fundoX: resolvedFundoX,
      cotaX: resolvedCotaX,
      qtdX: columnLayout?.qtdX ?? resolvedCotaX + 60,
      valorX: columnLayout?.valorX ?? resolvedCotaX + 135,
    };
    if (!columnLayout && inferred.fundoX !== undefined && inferred.cotaX !== undefined) {
      columnLayout = effectiveLayout;
    }

    for (let i = 0; i < dateAnchors.length; i++) {
      const anchor = dateAnchors[i];
      const dateISO = parsePtBrDateToISO(anchor.str.trim());
      if (!dateISO) continue;

      const prevAnchor = i > 0 ? dateAnchors[i - 1] : null;
      const nextAnchor = i + 1 < dateAnchors.length ? dateAnchors[i + 1] : null;

      const topSlack = prevAnchor
        ? Math.min(10, Math.max(3, (prevAnchor.y - anchor.y) * 0.22))
        : 12;
      const rowTopY = anchor.y + topSlack;

      const nextTopSlack = nextAnchor
        ? Math.min(10, Math.max(3, (anchor.y - nextAnchor.y) * 0.22))
        : 0;
      const rowBottomY = nextAnchor
        ? nextAnchor.y + nextTopSlack
        : tableBottomY;

      const rowTokens = tableTokens.filter(
        (t) => t.y <= rowTopY && t.y > rowBottomY
      );

      const leftTokens = rowTokens.filter((t) => t.x < effectiveLayout.fundoX);
      const rawMiddleTokens = rowTokens.filter(
        (t) => t.x >= effectiveLayout.fundoX && t.x < effectiveLayout.cotaX
      );
      const rightTokens = rowTokens.filter((t) => t.x >= effectiveLayout.cotaX);

      // Belt-and-suspenders: never allow pure numeric column tokens (quota/shares/R$)
      // to stay in middleTokens if a row shifts slightly left of cotaX.
      const middleTokens: PdfTextToken[] = [];
      const sortedRawMiddle = rawMiddleTokens.slice().sort((a, b) => a.x - b.x);
      let sawCurrencyPrefix = false;
      for (const tok of sortedRawMiddle) {
        const s = tok.str.trim();
        if (PURE_NUMERIC_COL_TOKEN_RE.test(s)) {
          rightTokens.push(tok);
          sawCurrencyPrefix = s.toUpperCase() === "R$";
        } else if (sawCurrencyPrefix && /^\d[\d.,]*$/.test(s)) {
          rightTokens.push(tok);
          sawCurrencyPrefix = false;
        } else {
          middleTokens.push(tok);
          sawCurrencyPrefix = false;
        }
      }

      // Parse left column: Date, Direction (ENTRADA/SAÍDA), Operation label
      const leftLines = groupTokensIntoLines(leftTokens, 3.5);
      let direction: "IN" | "OUT" = "IN";
      const opParts: string[] = [];
      for (const ll of leftLines) {
        const text = ll.text.trim();
        if (DATE_TOKEN_RE.test(text)) continue;
        const norm = stripAccents(text).toUpperCase();
        if (norm === "ENTRADA") {
          direction = "IN";
          continue;
        }
        if (norm === "SAIDA") {
          direction = "OUT";
          continue;
        }
        if (norm.startsWith("ENTRADA ")) {
          direction = "IN";
          opParts.push(text.replace(/^ENTRADA\s+/i, "").trim());
          continue;
        }
        if (norm.startsWith("SAIDA ")) {
          direction = "OUT";
          opParts.push(text.replace(/^SA[IÍ]DA\s+/i, "").trim());
          continue;
        }
        opParts.push(text);
      }
      const rawOperation = opParts.join(" ").replace(/\s+/g, " ").trim();

      const fundMeta = parseMiddleFundoColumn(middleTokens);
      const nums = parseNumericColumns(rightTokens, effectiveLayout);

      if (nums.amountBRL === null || nums.amountBRL <= 0) {
        warnings.push(
          `Linha ignorada em ${anchor.str.trim()} (${fundMeta.fundName}): valor movimentado não reconhecido.`
        );
        continue;
      }

      const classified = classifyIcatuMovementType(
        direction,
        rawOperation,
        fundMeta.originBucket
      );
      const rowWarnings: string[] = [];
      if (classified.warning) rowWarnings.push(classified.warning);

      // For PORTABILITY_IN, preserve Employer vs Employee cost split explicitly
      const employeeCostBRL =
        classified.type === "PORTABILITY_IN"
          ? fundMeta.originBucket === "EMPLOYER"
            ? 0
            : nums.amountBRL
          : null;
      const employerCostBRL =
        classified.type === "PORTABILITY_IN"
          ? fundMeta.originBucket === "EMPLOYER"
            ? nums.amountBRL
            : 0
          : null;

      const noteParts: string[] = [];
      if (fundMeta.certificate) noteParts.push(`Cert. ${fundMeta.certificate}`);
      if (fundMeta.originTag) noteParts.push(fundMeta.originTag);
      if (rawOperation && classified.type.startsWith("PORTABILITY")) {
        noteParts.push(rawOperation);
      }

      const fundKey = normalizeFundKey(fundMeta.fundName);
      rowIndex += 1;
      allRows.push({
        tempId: `${fileName}#${rowIndex}`,
        sourceFileName: fileName,
        date: dateISO,
        taxDate: dateISO,
        direction,
        rawOperation: rawOperation || (direction === "IN" ? "Contribuição" : "Saída"),
        type: classified.type,
        originBucket: fundMeta.originBucket,
        originTag: fundMeta.originTag,
        certificate: fundMeta.certificate,
        fundKey,
        fundName: fundMeta.fundName,
        planType: fundMeta.planType,
        taxRegime: fundMeta.taxRegime,
        amountBRL: nums.amountBRL,
        employeeCostBRL,
        employerCostBRL,
        shares: nums.shares,
        quotaPrice: nums.quotaPrice,
        notes: noteParts.join(" · ") || "Importado do extrato Icatu",
        isDuplicate: false,
        duplicateReason: null,
        warnings: rowWarnings,
      });
    }
  }

  const parsedInflowsBRL = round2(
    allRows
      .filter((r) => r.direction === "IN")
      .reduce((sum, r) => sum + r.amountBRL, 0)
  );
  const parsedOutflowsBRL = round2(
    allRows
      .filter((r) => r.direction === "OUT")
      .reduce((sum, r) => sum + r.amountBRL, 0)
  );

  if (allRows.length === 0) {
    warnings.push(
      "Nenhuma movimentação encontrada neste PDF. Verifique se é o Extrato de Previdência Privada da Icatu (com a seção Histórico de movimentações)."
    );
  } else {
    if (
      declaredInflowsBRL !== null &&
      Math.abs(parsedInflowsBRL - declaredInflowsBRL) > 0.05
    ) {
      warnings.push(
        `Entradas lidas (R$ ${parsedInflowsBRL.toFixed(2)}) diferem do resumo do PDF (R$ ${declaredInflowsBRL.toFixed(2)}). Revise os itens antes de confirmar.`
      );
    }
    if (
      declaredOutflowsBRL !== null &&
      Math.abs(parsedOutflowsBRL - declaredOutflowsBRL) > 0.05
    ) {
      warnings.push(
        `Saídas lidas (R$ ${parsedOutflowsBRL.toFixed(2)}) diferem do resumo do PDF (R$ ${declaredOutflowsBRL.toFixed(2)}). Revise os itens antes de confirmar.`
      );
    }
  }

  return {
    fileSummary: {
      fileName,
      format: "ICATU_PDF",
      periodFrom,
      periodTo,
      parsedCount: allRows.length,
      declaredInflowsBRL,
      declaredOutflowsBRL,
      declaredEndingBalanceBRL,
      parsedInflowsBRL,
      parsedOutflowsBRL,
      warnings,
    },
    rows: allRows,
  };
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseGenericCsvMovementType(raw: string): {
  type: PensionMovementTypeKey;
  direction: "IN" | "OUT";
  originBucket: PensionOriginBucket;
} {
  const norm = stripAccents(raw).toUpperCase().trim();
  if (
    norm === "EMPLOYER_CONTRIBUTION" ||
    norm.includes("EMPRESA") ||
    norm.includes("MATCH") ||
    norm.includes("PATROC")
  ) {
    return {
      type: "EMPLOYER_CONTRIBUTION",
      direction: "IN",
      originBucket: "EMPLOYER",
    };
  }
  if (norm === "INITIAL_BALANCE" || norm.includes("SALDO INICIAL")) {
    return {
      type: "INITIAL_BALANCE",
      direction: "IN",
      originBucket: "EMPLOYEE",
    };
  }
  if (
    norm === "PORTABILITY_IN" ||
    (norm.includes("PORTAB") && (norm.includes("ENTR") || norm.includes("IN")))
  ) {
    return {
      type: "PORTABILITY_IN",
      direction: "IN",
      originBucket: "EMPLOYEE",
    };
  }
  if (
    norm === "PORTABILITY_OUT" ||
    (norm.includes("PORTAB") && (norm.includes("SAID") || norm.includes("OUT")))
  ) {
    return {
      type: "PORTABILITY_OUT",
      direction: "OUT",
      originBucket: "UNKNOWN",
    };
  }
  if (norm === "REDEMPTION" || norm.includes("RESGATE") || norm.includes("SAQUE")) {
    return { type: "REDEMPTION", direction: "OUT", originBucket: "UNKNOWN" };
  }
  if (norm === "RECONCILIATION" || norm.includes("CONCILI")) {
    return {
      type: "RECONCILIATION",
      direction: "IN",
      originBucket: "UNKNOWN",
    };
  }
  return {
    type: "EMPLOYEE_CONTRIBUTION",
    direction: "IN",
    originBucket: "EMPLOYEE",
  };
}

/**
 * Parses a generic CSV pension statement (semicolon or comma delimited) with
 * flexible Portuguese or English headers.
 */
export function parseGenericPensionCsv(
  csvText: string,
  fileName: string
): {
  fileSummary: ImportedFileSummary;
  rows: ParsedPensionStatementRow[];
} {
  const cleaned = csvText.replace(/^\uFEFF/, "");
  const rawLines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const warnings: string[] = [];
  if (rawLines.length < 2) {
    return {
      fileSummary: {
        fileName,
        format: "GENERIC_CSV",
        periodFrom: null,
        periodTo: null,
        parsedCount: 0,
        declaredInflowsBRL: null,
        declaredOutflowsBRL: null,
        declaredEndingBalanceBRL: null,
        parsedInflowsBRL: 0,
        parsedOutflowsBRL: 0,
        warnings: ["Arquivo CSV vazio ou sem linhas de dados."],
      },
      rows: [],
    };
  }

  const headerLine = rawLines[0];
  const delimiter =
    (headerLine.match(/;/g)?.length ?? 0) >= (headerLine.match(/,/g)?.length ?? 0)
      ? ";"
      : ",";

  const headers = splitCsvLine(headerLine, delimiter).map((h) =>
    stripAccents(h)
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "")
  );

  // Resolve most-specific columns first, always preferring exact matches over
  // substring fallbacks and preventing any two fields from claiming the same column.
  const claimedCols = new Set<number>();
  const findCol = (exact: string[], partial: string[]): number => {
    const exactIdx = headers.findIndex(
      (h, idx) => !claimedCols.has(idx) && exact.includes(h)
    );
    if (exactIdx !== -1) {
      claimedCols.add(exactIdx);
      return exactIdx;
    }
    const partialIdx = headers.findIndex(
      (h, idx) =>
        !claimedCols.has(idx) && partial.some((alias) => h.includes(alias))
    );
    if (partialIdx !== -1) {
      claimedCols.add(partialIdx);
    }
    return partialIdx;
  };

  const taxDateCol = findCol(
    ["data_fiscal", "tax_date", "data_ir"],
    ["fiscal", "tax_date", "data_ir"]
  );
  const dateCol = findCol(
    ["data", "date", "data_movimentacao"],
    ["data", "date"]
  );
  const quotaCol = findCol(
    ["valor_cota", "valor_da_cota", "cota", "quota", "preco_cota", "preco"],
    ["valor_cota", "valor_da_cota", "quota", "preco"]
  );
  const sharesCol = findCol(
    ["qtd_cotas", "qtd_de_cotas", "quantidade_cotas", "cotas", "shares", "quantidade"],
    ["qtd", "cotas", "shares", "quant"]
  );
  const amountCol = findCol(
    ["valor_brl", "valor_movimentado", "valor", "amount", "total"],
    ["valor", "amount"]
  );
  const typeCol = findCol(
    ["tipo", "type", "movimentacao", "operacao"],
    ["tipo", "type", "moviment", "operac"]
  );
  const fundCol = findCol(
    ["fundo", "plano", "fund", "plan"],
    ["fundo", "plano", "fund", "plan"]
  );
  const notesCol = findCol(
    ["notas", "obs", "observacoes", "notes", "descricao"],
    ["nota", "obs", "note", "desc"]
  );

  if (dateCol === -1 || amountCol === -1) {
    return {
      fileSummary: {
        fileName,
        format: "GENERIC_CSV",
        periodFrom: null,
        periodTo: null,
        parsedCount: 0,
        declaredInflowsBRL: null,
        declaredOutflowsBRL: null,
        declaredEndingBalanceBRL: null,
        parsedInflowsBRL: 0,
        parsedOutflowsBRL: 0,
        warnings: [
          "Cabeçalho CSV inválido. Inclua ao menos as colunas 'data' e 'valor_brl' (ex.: data;tipo;fundo;valor_brl;qtd_cotas;valor_cota;notas).",
        ],
      },
      rows: [],
    };
  }

  const rows: ParsedPensionStatementRow[] = [];
  for (let i = 1; i < rawLines.length; i++) {
    const cols = splitCsvLine(rawLines[i], delimiter);
    const dateISO = parsePtBrDateToISO(cols[dateCol] ?? "");
    const amountBRL = parsePtBrNumber(cols[amountCol] ?? "");
    if (!dateISO || amountBRL === null || amountBRL === 0) {
      warnings.push(`Linha ${i + 1} ignorada (data ou valor inválido).`);
      continue;
    }

    const rawType = typeCol >= 0 ? (cols[typeCol] ?? "") : "EMPLOYEE_CONTRIBUTION";
    const parsedType = parseGenericCsvMovementType(rawType);
    const fundName =
      (fundCol >= 0 ? cols[fundCol]?.trim() : "") || "Fundo Importado (CSV)";
    const shares = sharesCol >= 0 ? parsePtBrNumber(cols[sharesCol] ?? "") : null;
    const quotaPrice = quotaCol >= 0 ? parsePtBrNumber(cols[quotaCol] ?? "") : null;
    const taxDate =
      (taxDateCol >= 0 ? parsePtBrDateToISO(cols[taxDateCol] ?? "") : null) ??
      dateISO;
    const notes =
      (notesCol >= 0 ? cols[notesCol]?.trim() : "") || "Importado via CSV";

    rows.push({
      tempId: `${fileName}#${i}`,
      sourceFileName: fileName,
      date: dateISO,
      taxDate,
      direction: parsedType.direction,
      rawOperation: rawType || parsedType.type,
      type: parsedType.type,
      originBucket: parsedType.originBucket,
      originTag: null,
      certificate: null,
      fundKey: normalizeFundKey(fundName),
      fundName,
      planType: "PGBL",
      taxRegime: "REGRESSIVE",
      amountBRL:
        parsedType.type === "RECONCILIATION"
          ? round2(amountBRL)
          : round2(Math.abs(amountBRL)),
      employeeCostBRL: null,
      employerCostBRL: null,
      shares: shares !== null && shares !== 0 ? round8(Math.abs(shares)) : null,
      quotaPrice:
        quotaPrice !== null && quotaPrice > 0 ? round8(quotaPrice) : null,
      notes,
      isDuplicate: false,
      duplicateReason: null,
      warnings: [],
    });
  }

  const dates = rows.map((r) => r.date).sort();
  const parsedInflowsBRL = round2(
    rows
      .filter((r) => r.direction === "IN")
      .reduce((sum, r) => sum + Math.abs(r.amountBRL), 0)
  );
  const parsedOutflowsBRL = round2(
    rows
      .filter((r) => r.direction === "OUT")
      .reduce((sum, r) => sum + Math.abs(r.amountBRL), 0)
  );

  return {
    fileSummary: {
      fileName,
      format: "GENERIC_CSV",
      periodFrom: dates[0] ?? null,
      periodTo: dates[dates.length - 1] ?? null,
      parsedCount: rows.length,
      declaredInflowsBRL: null,
      declaredOutflowsBRL: null,
      declaredEndingBalanceBRL: null,
      parsedInflowsBRL,
      parsedOutflowsBRL,
      warnings,
    },
    rows,
  };
}

export const PENSION_CSV_TEMPLATE = [
  "data;tipo;fundo;valor_brl;qtd_cotas;valor_cota;notas",
  "12/05/2025;Seu aporte;ICATU SEG FIC CORPORATE RF;2630,77;1673,00005437;1,5724865;Folha maio/2025",
  "12/05/2025;Match empresa;ICATU SEG FIC CORPORATE RF;2630,77;1673,00005437;1,5724865;Match maio/2025",
].join("\n");

function matchPlanForFund(
  fundName: string,
  existingPlans: readonly Pick<PensionPlanInput, "id" | "name" | "fundName">[]
): string | null {
  const targetKey = normalizeFundKey(fundName);
  if (!targetKey) return null;

  // 1) Exact match on normalized name or official fundName
  for (const plan of existingPlans) {
    if (
      normalizeFundKey(plan.name) === targetKey ||
      (plan.fundName && normalizeFundKey(plan.fundName) === targetKey)
    ) {
      return plan.id;
    }
  }

  // 2) Substring / high token overlap match (e.g., "ICATU SEG FIC CORPORATE RF" vs "Icatu Corporate RF")
  const targetTokens = new Set(
    targetKey.split(" ").filter((t) => t.length >= 3)
  );
  let bestId: string | null = null;
  let bestScore = 0;

  for (const plan of existingPlans) {
    const candidates = [plan.name, plan.fundName].filter(
      (s): s is string => Boolean(s)
    );
    for (const cand of candidates) {
      const candKey = normalizeFundKey(cand);
      if (
        candKey.length >= 6 &&
        (candKey.includes(targetKey) || targetKey.includes(candKey))
      ) {
        return plan.id;
      }
      const candTokens = candKey.split(" ").filter((t) => t.length >= 3);
      if (candTokens.length === 0) continue;
      const overlap = candTokens.filter((t) => targetTokens.has(t)).length;
      const score = overlap / Math.max(candTokens.length, targetTokens.size);
      if (score >= 0.6 && score > bestScore) {
        bestScore = score;
        bestId = plan.id;
      }
    }
  }

  return bestId;
}

function buildCrossFileBatchKey(row: ParsedPensionStatementRow): string {
  const amtKey = round2(row.amountBRL).toFixed(2);
  const sharesKey =
    row.shares !== null ? round8(row.shares).toFixed(6) : "noshares";
  return [
    row.date,
    row.fundKey,
    row.certificate ?? "",
    row.type,
    amtKey,
    sharesKey,
  ].join("|");
}

function isExistingMovementMatch(
  candidate: {
    planId: string;
    date: string;
    type: PensionMovementTypeKey;
    amountBRL: number;
    shares: number | null;
    certificate?: string | null;
  },
  existing: Pick<
    PensionMovementInput,
    "planId" | "date" | "type" | "amountBRL" | "shares" | "notes"
  >
): boolean {
  if (existing.planId !== candidate.planId) return false;
  if (existing.date.slice(0, 10) !== candidate.date.slice(0, 10)) return false;
  if (existing.type !== candidate.type) return false;
  if (Math.abs(existing.amountBRL - candidate.amountBRL) > 0.02) return false;

  // If both have shares, check share tolerance (protects against rare identical-amount same-day events)
  if (
    candidate.shares !== null &&
    existing.shares !== null &&
    Math.abs(Math.abs(existing.shares) - Math.abs(candidate.shares)) > 0.001
  ) {
    return false;
  }

  // If candidate has a certificate and existing notes contain a DIFFERENT certificate, do not collide
  if (candidate.certificate && existing.notes) {
    const existingCert = existing.notes.match(/Cert\.?\s*(\d{5,})/i)?.[1];
    if (existingCert && existingCert !== candidate.certificate) {
      return false;
    }
  }

  return true;
}

/**
 * Checks whether a batch row duplicates an existing movement in a multiset
 * (consuming each existing movement at most once so legitimate twins are preserved).
 */
export function markDuplicatesAgainstExisting<
  T extends {
    planId: string | null;
    date: string;
    type: PensionMovementTypeKey;
    amountBRL: number;
    shares: number | null;
    certificate?: string | null;
  },
>(
  candidates: readonly T[],
  existingMovements: readonly Pick<
    PensionMovementInput,
    "id" | "planId" | "date" | "type" | "amountBRL" | "shares" | "notes"
  >[]
): Map<number, string> {
  const consumedExistingIds = new Set<string>();
  const duplicateReasons = new Map<number, string>();

  candidates.forEach((cand, idx) => {
    if (!cand.planId) return;
    const match = existingMovements.find(
      (ex) =>
        !consumedExistingIds.has(ex.id) &&
        isExistingMovementMatch(
          {
            planId: cand.planId!,
            date: cand.date,
            type: cand.type,
            amountBRL: cand.amountBRL,
            shares: cand.shares,
            certificate: cand.certificate,
          },
          ex
        )
    );
    if (match) {
      consumedExistingIds.add(match.id);
      duplicateReasons.set(idx, "Já existe um lançamento idêntico neste fundo.");
    }
  });

  return duplicateReasons;
}

/**
 * Merges parsed rows from 1..N uploaded files, deduplicates overlapping annual
 * statements, preserves original taxDate on single-lot internal portabilities
 * found within the same batch, matches existing user plans, and builds the
 * preview payload for /api/pension/import/preview.
 */
export function buildPensionImportPreview(params: {
  parsedFiles: Array<{
    fileSummary: ImportedFileSummary;
    rows: ParsedPensionStatementRow[];
  }>;
  existingPlans: readonly Pick<
    PensionPlanInput,
    "id" | "name" | "fundName" | "planType" | "taxRegime"
  >[];
  existingMovements: readonly Pick<
    PensionMovementInput,
    "id" | "planId" | "date" | "type" | "amountBRL" | "shares" | "notes"
  >[];
}): PensionImportPreviewResult {
  const { parsedFiles, existingPlans, existingMovements } = params;

  const files = parsedFiles.map((f) => f.fileSummary);
  const mergedRows: ParsedPensionStatementRow[] = [];
  const seenBatchKeys = new Set<string>();

  for (const file of parsedFiles) {
    for (const row of file.rows) {
      const key = buildCrossFileBatchKey(row);
      if (seenBatchKeys.has(key)) {
        // Overlapping annual PDF boundary row — drop cleanly across files
        continue;
      }
      seenBatchKeys.add(key);
      mergedRows.push({ ...row });
    }
  }

  // Sort chronologically ascending (oldest first) for clean inspection & tax lot ordering
  mergedRows.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.tempId.localeCompare(b.tempId);
  });

  // Preserve original taxDate when an internal PORTABILITY_OUT matches an exact single prior inflow lot
  // and pairs with a PORTABILITY_IN of the same amount & originBucket within 20 days.
  const portOuts = mergedRows.filter((r) => r.type === "PORTABILITY_OUT");
  for (const pOut of portOuts) {
    if (!pOut.shares) continue;
    const priorSameCertInflows = mergedRows.filter(
      (r) =>
        r.fundKey === pOut.fundKey &&
        r.date <= pOut.date &&
        r.direction === "IN" &&
        (!pOut.certificate || r.certificate === pOut.certificate)
    );
    if (
      priorSameCertInflows.length === 1 &&
      priorSameCertInflows[0].shares !== null &&
      Math.abs(priorSameCertInflows[0].shares - pOut.shares) <= 0.001
    ) {
      const origTaxDate = priorSameCertInflows[0].taxDate;
      const outTimeMs = Date.parse(`${pOut.date}T12:00:00.000Z`);
      const matchingIn = mergedRows.find((r) => {
        if (
          r.type !== "PORTABILITY_IN" ||
          r.fundKey === pOut.fundKey ||
          r.originBucket !== pOut.originBucket ||
          Math.abs(r.amountBRL - pOut.amountBRL) > 0.5 ||
          r.date < pOut.date
        ) {
          return false;
        }
        const inTimeMs = Date.parse(`${r.date}T12:00:00.000Z`);
        const diffDays = (inTimeMs - outTimeMs) / 86_400_000;
        return diffDays >= 0 && diffDays <= 30;
      });
      if (matchingIn) {
        matchingIn.taxDate = origTaxDate;
      }
    }
  }

  // Group detected funds and suggest existing PensionPlan matches
  const fundMap = new Map<
    string,
    {
      fundKey: string;
      fundName: string;
      institution: string | null;
      planType: PensionPlanTypeKey;
      taxRegime: PensionTaxRegimeKey;
      hasEmployer: boolean;
      certificates: Set<string>;
      suggestedPlanId: string | null;
      movementCount: number;
      newMovementCount: number;
      netShares: number;
    }
  >();

  for (const row of mergedRows) {
    let entry = fundMap.get(row.fundKey);
    if (!entry) {
      const isIcatu =
        row.fundKey.includes("ICATU") ||
        files.some(
          (f) => f.fileName === row.sourceFileName && f.format === "ICATU_PDF"
        );
      entry = {
        fundKey: row.fundKey,
        fundName: row.fundName,
        institution: isIcatu ? "Icatu Seguros" : null,
        planType: row.planType,
        taxRegime: row.taxRegime,
        hasEmployer: false,
        certificates: new Set<string>(),
        suggestedPlanId: matchPlanForFund(row.fundName, existingPlans),
        movementCount: 0,
        newMovementCount: 0,
        netShares: 0,
      };
      fundMap.set(row.fundKey, entry);
    }
    // Prefer the longer / more complete fund name variant across rows
    if (row.fundName.length > entry.fundName.length) {
      entry.fundName = row.fundName;
    }
    if (row.originBucket === "EMPLOYER" || row.type === "EMPLOYER_CONTRIBUTION") {
      entry.hasEmployer = true;
    }
    if (row.certificate) {
      entry.certificates.add(row.certificate);
    }
    entry.movementCount += 1;
    if (row.shares !== null) {
      entry.netShares = round8(
        entry.netShares + (row.direction === "OUT" ? -row.shares : row.shares)
      );
    }
  }

  // Flag rows that duplicate existing DB movements on matched plans
  const duplicateReasons = markDuplicatesAgainstExisting(
    mergedRows.map((r) => ({
      planId: fundMap.get(r.fundKey)?.suggestedPlanId ?? null,
      date: r.date,
      type: r.type,
      amountBRL: r.amountBRL,
      shares: r.shares,
      certificate: r.certificate,
    })),
    existingMovements
  );

  mergedRows.forEach((row, idx) => {
    const reason = duplicateReasons.get(idx) ?? null;
    row.isDuplicate = reason !== null;
    row.duplicateReason = reason;
    if (!row.isDuplicate) {
      const f = fundMap.get(row.fundKey);
      if (f) f.newMovementCount += 1;
    }
  });

  const detectedFunds: DetectedImportFund[] = Array.from(fundMap.values())
    .map((f) => ({
      fundKey: f.fundKey,
      fundName: f.fundName,
      institution: f.institution,
      planType: f.planType,
      taxRegime: f.taxRegime,
      isCorporate: f.hasEmployer,
      certificates: Array.from(f.certificates).sort(),
      suggestedPlanId: f.suggestedPlanId,
      movementCount: f.movementCount,
      newMovementCount: f.newMovementCount,
      netShares: Math.max(0, round8(f.netShares)),
    }))
    .sort((a, b) => b.movementCount - a.movementCount);

  const duplicateCount = mergedRows.filter((r) => r.isDuplicate).length;
  const employeeContribCount = mergedRows.filter(
    (r) => r.type === "EMPLOYEE_CONTRIBUTION"
  ).length;
  const employerContribCount = mergedRows.filter(
    (r) => r.type === "EMPLOYER_CONTRIBUTION"
  ).length;
  const portabilityCount = mergedRows.filter(
    (r) => r.type === "PORTABILITY_IN" || r.type === "PORTABILITY_OUT"
  ).length;

  return {
    files,
    detectedFunds,
    rows: mergedRows,
    summary: {
      totalParsed: mergedRows.length,
      newCount: mergedRows.length - duplicateCount,
      duplicateCount,
      employeeContribCount,
      employerContribCount,
      portabilityCount,
      otherCount:
        mergedRows.length -
        employeeContribCount -
        employerContribCount -
        portabilityCount,
    },
  };
}
