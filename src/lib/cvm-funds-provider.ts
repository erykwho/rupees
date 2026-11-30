import { Readable } from "node:stream";
import { createInflateRaw } from "node:zlib";
import { isValidCnpj, normalizeCnpj } from "@/lib/domain/pension";

const CVM_INF_DIARIO_BASE =
  "https://dados.cvm.gov.br/dados/FI/DOC/INF_DIARIO/DADOS";
const CVM_CAD_BASE = "https://dados.cvm.gov.br/dados/FI/CAD/DADOS";
const FETCH_TIMEOUT_MS = 20_000;

export interface CvmQuotaRow {
  cnpj: string; // 14 normalized digits
  subClassId: string; // "" for legacy/single-class funds
  date: string; // "YYYY-MM-DD"
  quotaValue: number;
  netWorth: number | null;
}

export interface CvmFundLookupResult {
  cnpj: string;
  fundName: string | null;
  subClasses: Array<{ id: string; name: string }>;
  latestDate: string | null;
  latestQuota: number | null;
  hasDailyQuotas: boolean;
  source: "cvm" | "not_found" | "unavailable";
  error?: string;
}

interface ZipCentralEntry {
  fileName: string;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LFH_SIGNATURE = 0x04034b50;

/**
 * Parses Central Directory entries from a ZIP buffer without external dependencies.
 * Reading from the Central Directory safely handles ZIP files using bit-3 data descriptors.
 */
export function listZipEntries(zipBuffer: Buffer): ZipCentralEntry[] {
  const minEocdOffset = Math.max(0, zipBuffer.length - 65_557);
  let eocdOffset = -1;

  for (let i = zipBuffer.length - 22; i >= minEocdOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: EOCD signature not found");
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  const entries: ZipCentralEntry[] = [];
  let cursor = centralDirOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > zipBuffer.length) break;
    if (zipBuffer.readUInt32LE(cursor) !== CD_SIGNATURE) {
      throw new Error("Invalid ZIP archive: Central Directory signature mismatch");
    }

    const compressionMethod = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const fileNameLength = zipBuffer.readUInt16LE(cursor + 28);
    const extraLength = zipBuffer.readUInt16LE(cursor + 30);
    const commentLength = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);

    const fileName = zipBuffer
      .subarray(cursor + 46, cursor + 46 + fileNameLength)
      .toString("utf8");

    entries.push({
      fileName,
      compressionMethod,
      compressedSize,
      localHeaderOffset,
    });

    cursor += 46 + fileNameLength + extraLength + commentLength;
  }

  return entries;
}

/**
 * Streams decompressed lines from a single ZIP entry using node:zlib (low memory footprint).
 * Decodes CVM CSV bytes using Latin-1 (ISO-8859-1) unless valid UTF-8 multibyte sequences appear.
 */
export async function streamZipEntryLines(
  zipBuffer: Buffer,
  entry: ZipCentralEntry,
  onLine: (line: string, lineNumber: number) => boolean | void
): Promise<void> {
  const lh = entry.localHeaderOffset;
  if (lh + 30 > zipBuffer.length || zipBuffer.readUInt32LE(lh) !== LFH_SIGNATURE) {
    throw new Error(`Invalid local header for ZIP entry: ${entry.fileName}`);
  }

  const nameLen = zipBuffer.readUInt16LE(lh + 26);
  const extraLen = zipBuffer.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + nameLen + extraLen;
  const dataEnd = Math.min(zipBuffer.length, dataStart + entry.compressedSize);
  const compressedSlice = zipBuffer.subarray(dataStart, dataEnd);

  const latin1Decoder = new TextDecoder("iso-8859-1");

  let stream: Readable;
  if (entry.compressionMethod === 0) {
    stream = Readable.from([compressedSlice]);
  } else if (entry.compressionMethod === 8) {
    const raw = Readable.from([compressedSlice]);
    const inflater = createInflateRaw();
    raw.pipe(inflater);
    stream = inflater;
  } else {
    throw new Error(
      `Unsupported ZIP compression method ${entry.compressionMethod} for ${entry.fileName}`
    );
  }

  let carry = "";
  let lineNumber = 0;

  for await (const chunk of stream) {
    const text = latin1Decoder.decode(chunk as Uint8Array, { stream: true });
    const combined = carry + text;
    const parts = combined.split(/\r?\n/);
    carry = parts.pop() ?? "";

    for (const line of parts) {
      const shouldStop = onLine(line, lineNumber++);
      if (shouldStop === false) {
        stream.destroy();
        return;
      }
    }
  }

  const tail = carry + latin1Decoder.decode();
  if (tail.length > 0) {
    onLine(tail, lineNumber);
  }
}

function parseCvmDecimal(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(",", ".");
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Parses a CVM inf_diario_fi ZIP buffer (supporting both legacy ICVM 555 and RCVM 175 headers)
 * and extracts only rows whose normalized 14-digit CNPJ is in targetCnpjs.
 */
export async function parseCvmInfDiarioZip(
  zipBuffer: Buffer,
  targetCnpjs: ReadonlySet<string>
): Promise<CvmQuotaRow[]> {
  if (targetCnpjs.size === 0) return [];

  const entries = listZipEntries(zipBuffer).filter((e) =>
    e.fileName.toLowerCase().endsWith(".csv")
  );

  const rows: CvmQuotaRow[] = [];

  for (const entry of entries) {
    let cnpjIdx = -1;
    let subClassIdx = -1;
    let dateIdx = -1;
    let quotaIdx = -1;
    let netWorthIdx = -1;

    await streamZipEntryLines(zipBuffer, entry, (line, lineNumber) => {
      if (!line) return;

      if (lineNumber === 0) {
        const headers = line
          .replace(/^\uFEFF/, "")
          .split(";")
          .map((h) => h.trim().toUpperCase());

        cnpjIdx = headers.indexOf("CNPJ_FUNDO_CLASSE");
        if (cnpjIdx < 0) cnpjIdx = headers.indexOf("CNPJ_FUNDO");
        subClassIdx = headers.indexOf("ID_SUBCLASSE");
        dateIdx = headers.indexOf("DT_COMPTC");
        quotaIdx = headers.indexOf("VL_QUOTA");
        netWorthIdx = headers.indexOf("VL_PATRIM_LIQ");
        return;
      }

      if (cnpjIdx < 0 || dateIdx < 0 || quotaIdx < 0) return false;

      const cols = line.split(";");
      const rawCnpj = cols[cnpjIdx];
      if (!rawCnpj) return;

      const cnpj = normalizeCnpj(rawCnpj);
      if (!targetCnpjs.has(cnpj)) return;

      const date = (cols[dateIdx] ?? "").trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;

      const quotaValue = parseCvmDecimal(cols[quotaIdx]);
      if (quotaValue === null || quotaValue <= 0) return;

      const subClassId =
        subClassIdx >= 0 ? (cols[subClassIdx] ?? "").trim() : "";
      const netWorth =
        netWorthIdx >= 0 ? parseCvmDecimal(cols[netWorthIdx]) : null;

      rows.push({
        cnpj,
        subClassId,
        date,
        quotaValue,
        netWorth,
      });
    });
  }

  return rows;
}

async function fetchBufferWithTimeout(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<{ status: number; buffer: Buffer | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: {
        "User-Agent": "Rupees/1.0 (Personal Investment Tracker)",
      },
    });
    if (!res.ok) {
      return { status: res.status, buffer: null };
    }
    const arrayBuffer = await res.arrayBuffer();
    return { status: res.status, buffer: Buffer.from(arrayBuffer) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches CVM daily quota rows for a specific month ("YYYYMM" for 2021+) or historical year ("YYYY" for < 2021).
 */
export async function fetchCvmInfDiarioForPeriod(
  period: string,
  targetCnpjs: ReadonlySet<string>
): Promise<{ rows: CvmQuotaRow[]; notFound: boolean }> {
  if (targetCnpjs.size === 0) return { rows: [], notFound: false };

  const isYearArchive = period.length === 4;
  const url = isYearArchive
    ? `${CVM_INF_DIARIO_BASE}/HIST/inf_diario_fi_${period}.zip`
    : `${CVM_INF_DIARIO_BASE}/inf_diario_fi_${period}.zip`;

  const res = await fetchBufferWithTimeout(url);
  if (res.status === 404) {
    return { rows: [], notFound: true };
  }
  if (!res.buffer) {
    throw new Error(`CVM HTTP ${res.status} fetching ${period}`);
  }

  const rows = await parseCvmInfDiarioZip(res.buffer, targetCnpjs);
  return { rows, notFound: false };
}

/**
 * Parses CVM's registro_fundo_classe.zip (RCVM 175) to resolve fund name and subclasses by CNPJ.
 */
export async function parseCvmRegistryZipForCnpj(
  zipBuffer: Buffer,
  targetCnpj: string
): Promise<{
  fundName: string | null;
  subClasses: Array<{ id: string; name: string }>;
}> {
  const entries = listZipEntries(zipBuffer).filter((e) =>
    e.fileName.toLowerCase().endsWith(".csv")
  );

  let fundName: string | null = null;
  const matchedClassIds = new Set<string>();
  const subClasses: Array<{ id: string; name: string }> = [];

  // Pass 1: registro_fundo.csv & registro_classe.csv
  for (const entry of entries) {
    const lower = entry.fileName.toLowerCase();
    if (
      !lower.includes("registro_fundo") &&
      !lower.includes("registro_classe")
    ) {
      continue;
    }

    let cnpjIdx = -1;
    let nameIdx = -1;
    let classIdIdx = -1;

    await streamZipEntryLines(zipBuffer, entry, (line, lineNumber) => {
      if (!line) return;
      if (lineNumber === 0) {
        const headers = line
          .replace(/^\uFEFF/, "")
          .split(";")
          .map((h) => h.trim().toUpperCase());
        cnpjIdx = headers.findIndex(
          (h) => h === "CNPJ_CLASSE" || h === "CNPJ_FUNDO" || h === "CNPJ_FUNDO_CLASSE"
        );
        nameIdx = headers.findIndex(
          (h) => h === "DENOMINACAO_SOCIAL" || h === "NOME_FANTASIA"
        );
        classIdIdx = headers.indexOf("ID_REGISTRO_CLASSE");
        return;
      }
      if (cnpjIdx < 0) return false;

      const cols = line.split(";");
      if (normalizeCnpj(cols[cnpjIdx]) !== targetCnpj) return;

      if (nameIdx >= 0 && cols[nameIdx]?.trim()) {
        // Prefer class denomination if available, else fund denomination
        if (!fundName || lower.includes("registro_classe")) {
          fundName = cols[nameIdx].trim();
        }
      }
      if (classIdIdx >= 0 && cols[classIdIdx]?.trim()) {
        matchedClassIds.add(cols[classIdIdx].trim());
      }
    });
  }

  // Pass 2: registro_subclasse.csv (if class matched under RCVM 175)
  if (matchedClassIds.size > 0) {
    const subEntry = entries.find((e) =>
      e.fileName.toLowerCase().includes("registro_subclasse")
    );
    if (subEntry) {
      let classIdIdx = -1;
      let subIdIdx = -1;
      let nameIdx = -1;
      let statusIdx = -1;

      await streamZipEntryLines(zipBuffer, subEntry, (line, lineNumber) => {
        if (!line) return;
        if (lineNumber === 0) {
          const headers = line
            .replace(/^\uFEFF/, "")
            .split(";")
            .map((h) => h.trim().toUpperCase());
          classIdIdx = headers.indexOf("ID_REGISTRO_CLASSE");
          subIdIdx = headers.findIndex(
            (h) => h === "ID_SUBCLASSE" || h === "CODIGO_CVM"
          );
          nameIdx = headers.indexOf("DENOMINACAO_SOCIAL");
          statusIdx = headers.indexOf("SITUACAO");
          return;
        }
        if (classIdIdx < 0 || subIdIdx < 0) return false;
        const cols = line.split(";");
        if (!matchedClassIds.has((cols[classIdIdx] ?? "").trim())) return;
        const status = statusIdx >= 0 ? (cols[statusIdx] ?? "").toUpperCase() : "";
        if (status.includes("CANCEL")) return;

        const id = (cols[subIdIdx] ?? "").trim();
        const name = (nameIdx >= 0 ? cols[nameIdx] : "")?.trim() || id;
        if (id && !subClasses.some((s) => s.id === id)) {
          subClasses.push({ id, name });
        }
      });
    }
  }

  return { fundName, subClasses };
}

/**
 * Fallback lookup streaming cad_fi.csv line-by-line (aborts early on exact CNPJ match).
 */
async function lookupFundNameInLegacyCadFi(
  targetCnpj: string
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${CVM_CAD_BASE}/cad_fi.csv`, {
      signal: controller.signal,
      cache: "no-store",
      headers: {
        "User-Agent": "Rupees/1.0 (Personal Investment Tracker)",
      },
    });
    if (!res.ok || !res.body) return null;

    const decoder = new TextDecoder("iso-8859-1");
    const reader = res.body.getReader();
    let carry = "";
    let lineNumber = 0;
    let cnpjIdx = -1;
    let nameIdx = -1;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunkText = decoder.decode(value, { stream: true });
      const combined = carry + chunkText;
      const lines = combined.split(/\r?\n/);
      carry = lines.pop() ?? "";

      for (const line of lines) {
        if (lineNumber === 0) {
          const headers = line
            .replace(/^\uFEFF/, "")
            .split(";")
            .map((h) => h.trim().toUpperCase());
          cnpjIdx = headers.findIndex(
            (h) => h === "CNPJ_FUNDO" || h === "CNPJ_FUNDO_CLASSE"
          );
          nameIdx = headers.indexOf("DENOMINACAO_SOCIAL");
          lineNumber++;
          if (cnpjIdx < 0 || nameIdx < 0) {
            controller.abort();
            return null;
          }
          continue;
        }
        lineNumber++;
        const cols = line.split(";");
        if (normalizeCnpj(cols[cnpjIdx]) === targetCnpj) {
          const found = cols[nameIdx]?.trim() || null;
          controller.abort();
          return found;
        }
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function formatYearMonth(year: number, month: number): string {
  return `${year}${String(month).padStart(2, "0")}`;
}

function getRecentMonthsYYYYMM(todayISO: string): [string, string] {
  const y = Number(todayISO.slice(0, 4));
  const m = Number(todayISO.slice(5, 7));
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  return [formatYearMonth(y, m), formatYearMonth(prevY, prevM)];
}

/**
 * Validates a CNPJ against CVM open data: resolves official fund name, RCVM 175 subclasses,
 * and checks recent daily quota availability in inf_diario_fi.
 */
export async function lookupCvmFundByCnpj(
  rawCnpj: string,
  todayISO: string
): Promise<CvmFundLookupResult> {
  const cnpj = normalizeCnpj(rawCnpj);
  if (!isValidCnpj(cnpj)) {
    return {
      cnpj,
      fundName: null,
      subClasses: [],
      latestDate: null,
      latestQuota: null,
      hasDailyQuotas: false,
      source: "not_found",
      error: "CNPJ inválido.",
    };
  }

  const [currYM, prevYM] = getRecentMonthsYYYYMM(todayISO);
  const targetSet = new Set([cnpj]);

  try {
    const [registryRes, currQuotaRes] = await Promise.allSettled([
      fetchBufferWithTimeout(`${CVM_CAD_BASE}/registro_fundo_classe.zip`),
      fetchCvmInfDiarioForPeriod(currYM, targetSet),
    ]);

    let fundName: string | null = null;
    let subClasses: Array<{ id: string; name: string }> = [];

    if (
      registryRes.status === "fulfilled" &&
      registryRes.value.buffer
    ) {
      const parsedReg = await parseCvmRegistryZipForCnpj(
        registryRes.value.buffer,
        cnpj
      );
      fundName = parsedReg.fundName;
      subClasses = parsedReg.subClasses;
    }

    let quotaRows: CvmQuotaRow[] =
      currQuotaRes.status === "fulfilled" ? currQuotaRes.value.rows : [];

    // Check previous month if current month has no rows yet (e.g., 1st–3rd business day)
    if (quotaRows.length === 0) {
      try {
        const prevQuotaRes = await fetchCvmInfDiarioForPeriod(prevYM, targetSet);
        quotaRows = prevQuotaRes.rows;
      } catch {
        // Non-fatal; preserve any registry metadata found
      }
    }

    // Legacy cad_fi.csv fallback if RCVM 175 registry did not return a name
    if (!fundName) {
      fundName = await lookupFundNameInLegacyCadFi(cnpj);
    }

    // Discover subClassIds present in daily quotas even if registry omitted them
    const quotaSubIds = Array.from(
      new Set(quotaRows.map((r) => r.subClassId).filter((s) => s.length > 0))
    );
    for (const sid of quotaSubIds) {
      if (!subClasses.some((s) => s.id === sid)) {
        subClasses.push({ id: sid, name: `Subclasse ${sid}` });
      }
    }

    quotaRows.sort((a, b) => a.date.localeCompare(b.date));
    const latestRow = quotaRows.length > 0 ? quotaRows[quotaRows.length - 1] : null;

    if (!fundName && !latestRow) {
      const allFailed =
        registryRes.status === "rejected" && currQuotaRes.status === "rejected";
      return {
        cnpj,
        fundName: null,
        subClasses: [],
        latestDate: null,
        latestQuota: null,
        hasDailyQuotas: false,
        source: allFailed ? "unavailable" : "not_found",
        error: allFailed
          ? "Portal de Dados Abertos da CVM indisponível no momento."
          : "CNPJ não encontrado nos registros públicos de fundos da CVM.",
      };
    }

    return {
      cnpj,
      fundName,
      subClasses,
      latestDate: latestRow?.date ?? null,
      latestQuota: latestRow?.quotaValue ?? null,
      hasDailyQuotas: latestRow !== null,
      source: "cvm",
    };
  } catch (err) {
    return {
      cnpj,
      fundName: null,
      subClasses: [],
      latestDate: null,
      latestQuota: null,
      hasDailyQuotas: false,
      source: "unavailable",
      error:
        err instanceof Error
          ? err.message
          : "Não foi possível consultar os Dados Abertos da CVM.",
    };
  }
}
