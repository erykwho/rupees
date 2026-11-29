import YahooFinance from "yahoo-finance2";
import {
  type DividendDataSourceKey,
  type DividendEventTypeKey,
  type MarketDividendEvent,
} from "@/lib/domain/dividends";
import { addDaysISO, toISODate } from "@/lib/domain/evolution";
import {
  type CurrencyCode,
  type VariableIncomeClassKey,
  getYahooSymbol,
} from "@/lib/domain/types";

const B3_BASE_URL = "https://sistemaswebb3-listados.b3.com.br";
const FETCH_TIMEOUT_MS = 5500;
const B3_MAX_HISTORY_PAGES = 3;
const B3_HISTORY_PAGE_SIZE = 100;
const B3_USER_AGENT =
  "Mozilla/5.0 (compatible; RupeesPortfolioTracker/1.0; +https://rupees-two.vercel.app)";

const yahooFinance = new YahooFinance({
  suppressNotices: ["yahooSurvey"],
});

export interface DividendProviderResult {
  symbol: string;
  primarySource: DividendDataSourceKey | null;
  events: MarketDividendEvent[];
  fetchedSources: DividendDataSourceKey[];
  error: string | null;
}

interface RawB3CashDividend {
  assetIssued?: string;
  isinCode?: string;
  paymentDate?: string;
  rate?: string | number;
  relatedTo?: string;
  approvedOn?: string;
  label?: string;
  lastDatePrior?: string;
}

interface RawB3SupplementPayload {
  tradingName?: string;
  cashDividends?: RawB3CashDividend[];
}

interface RawB3HistoryRow {
  typeStock?: string;
  dateApproval?: string;
  valueCash?: string | number;
  corporateAction?: string;
  lastDatePriorEx?: string;
  lastDateTimePriorEx?: string;
}

interface RawB3HistoryResponse {
  page?: {
    pageNumber?: number;
    pageSize?: number;
    totalRecords?: number;
    totalPages?: number;
  };
  results?: RawB3HistoryRow[];
}

function encodeB3Param(payload: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function extractB3IssuerCode(ticker: string): string {
  return ticker
    .trim()
    .toUpperCase()
    .replace(/\.SA$/, "")
    .replace(/\d+[A-Z]?$/, "");
}

export function extractB3TickerSuffix(ticker: string): string {
  const clean = ticker.trim().toUpperCase().replace(/\.SA$/, "");
  const match = clean.match(/(\d+)$/);
  return match ? match[1] : "";
}

export function parseBrDateToISO(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // ISO format "YYYY-MM-DD" or "YYYY-MM-DDT..."
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return isValidCalendarDate(Number(y), Number(m), Number(d))
      ? `${y}-${m}-${d}`
      : null;
  }

  // Brazilian format "DD/MM/YYYY"
  const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    const [, d, m, y] = brMatch;
    return isValidCalendarDate(Number(y), Number(m), Number(d))
      ? `${y}-${m}-${d}`
      : null;
  }

  return null;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1990 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function parseBrDecimal(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Handle Brazilian formatted numbers like "1.234,5678" or "0,11000000000"
  const normalized = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : trimmed;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Strictly matches a B3 ISIN (`assetIssued`) to a ticker and asset class:
 * - BR_FII: requires `CTF` share-class segment (excludes subscription receipts like `R44M`, `R11M`).
 * - BR_STOCK: distinguishes ON (`3` -> `ACNOR`), PN (`4` -> `ACNPR`), PNA (`5` -> `ACNPA`),
 *   PNB (`6` -> `ACNPB`), and Units (`11` -> `CDA`).
 */
export function matchesB3IsinForTicker(
  isin: string | undefined | null,
  ticker: string,
  assetClass: VariableIncomeClassKey
): boolean {
  if (!isin || typeof isin !== "string") return false;
  const code = isin.trim().toUpperCase();
  if (code.length < 10 || !code.startsWith("BR")) return false;

  const issuer = extractB3IssuerCode(ticker);
  if (issuer && code.slice(2, 2 + issuer.length) !== issuer) {
    return false;
  }

  // Segment after "BR" + 4-char issuer (e.g. "CTF006", "ACNOR0", "R44M19")
  const typeSegment = code.slice(6);

  if (assetClass === "BR_FII") {
    return typeSegment.startsWith("CTF");
  }

  if (assetClass === "BR_STOCK") {
    const suffix = extractB3TickerSuffix(ticker);
    if (suffix === "3") return typeSegment.startsWith("ACNOR");
    if (suffix === "4") return typeSegment.startsWith("ACNPR");
    if (suffix === "5") return typeSegment.startsWith("ACNPA");
    if (suffix === "6") return typeSegment.startsWith("ACNPB");
    if (suffix === "7") return typeSegment.startsWith("ACNPC");
    if (suffix === "8") return typeSegment.startsWith("ACNPD");
    if (suffix === "11") return typeSegment.startsWith("CDA");
    return typeSegment.startsWith("ACN") || typeSegment.startsWith("CDA");
  }

  return false;
}

export function matchesB3TypeStockForTicker(
  typeStock: string | undefined | null,
  ticker: string
): boolean {
  if (!typeStock || typeof typeStock !== "string") return false;
  const normalized = typeStock.trim().toUpperCase();
  const suffix = extractB3TickerSuffix(ticker);
  if (suffix === "3") return normalized === "ON";
  if (suffix === "4") return normalized === "PN";
  if (suffix === "5") return normalized === "PNA";
  if (suffix === "6") return normalized === "PNB";
  if (suffix === "7") return normalized === "PNC";
  if (suffix === "8") return normalized === "PND";
  if (suffix === "11") return normalized === "UNT" || normalized === "UNIT";
  return normalized === "ON" || normalized === "PN" || normalized === "UNT";
}

/**
 * Classifies B3 corporate-action labels into cash dividend types, returning null for
 * non-cash or return-of-capital actions (splits, bonuses, amortizations).
 */
export function classifyB3DividendLabel(
  label: string | undefined | null,
  assetClass: VariableIncomeClassKey
): DividendEventTypeKey | null {
  if (!label || typeof label !== "string") return null;
  const normalized = label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();

  if (!normalized) return null;

  // Exclude non-income corporate actions
  if (
    normalized.includes("BONIFIC") ||
    normalized.includes("DESDOBR") ||
    normalized.includes("GRUPAM") ||
    normalized.includes("AMORTIZ") ||
    normalized.includes("REST CAP") ||
    normalized.includes("SUBSCR") ||
    normalized.includes("RESG") ||
    normalized.includes("CISAO") ||
    normalized.includes("INCORPOR")
  ) {
    return null;
  }

  if (
    normalized.includes("JRS CAP") ||
    normalized.includes("JCP") ||
    normalized.includes("JUROS")
  ) {
    return "JCP";
  }

  if (assetClass === "BR_FII") {
    if (normalized.includes("RENDIM") || normalized.includes("DIVID")) {
      return "FII_YIELD";
    }
    return null;
  }

  if (normalized.includes("DIVID") || normalized.includes("RENDIM")) {
    return "DIVIDEND";
  }

  return null;
}

export function buildDividendEventKey(params: {
  exDate: string;
  dataCom: string | null;
  paymentDate: string | null;
  eventType: DividendEventTypeKey;
  amountPerShare: number;
  relatedTo?: string | null;
  occurrenceIndex?: number;
}): string {
  const rel = (params.relatedTo ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28);
  const amt = params.amountPerShare.toFixed(6);
  const idx = params.occurrenceIndex ?? 0;
  return `${params.exDate}|${params.dataCom ?? ""}|${params.paymentDate ?? ""}|${params.eventType}|${amt}|${rel}|${idx}`;
}

async function fetchJsonSafe<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent": B3_USER_AGENT,
        Accept: "application/json, text/plain, */*",
      },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text.trim()) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function parseB3SupplementDividends(params: {
  payload: RawB3SupplementPayload | null | undefined;
  symbol: string;
  ticker: string;
  assetClass: VariableIncomeClassKey;
}): MarketDividendEvent[] {
  const { payload, symbol, ticker, assetClass } = params;
  const rows = payload?.cashDividends;
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const occurrenceCounts = new Map<string, number>();
  const events: MarketDividendEvent[] = [];

  for (const row of rows) {
    const isin = row.assetIssued || row.isinCode;
    if (!matchesB3IsinForTicker(isin, ticker, assetClass)) continue;

    const eventType = classifyB3DividendLabel(row.label, assetClass);
    if (!eventType) continue;

    const amountPerShare = parseBrDecimal(row.rate);
    if (amountPerShare === null) continue;

    const dataCom = parseBrDateToISO(row.lastDatePrior);
    const paymentDate = parseBrDateToISO(row.paymentDate);
    if (!dataCom && !paymentDate) continue;

    const exDate = dataCom ? addDaysISO(dataCom, 1) : paymentDate!;
    const relatedTo =
      typeof row.relatedTo === "string" && row.relatedTo.trim()
        ? row.relatedTo.trim()
        : null;

    const baseSignature = buildDividendEventKey({
      exDate,
      dataCom,
      paymentDate,
      eventType,
      amountPerShare,
      relatedTo,
      occurrenceIndex: 0,
    });
    const occ = occurrenceCounts.get(baseSignature) ?? 0;
    occurrenceCounts.set(baseSignature, occ + 1);

    const eventKey = buildDividendEventKey({
      exDate,
      dataCom,
      paymentDate,
      eventType,
      amountPerShare,
      relatedTo,
      occurrenceIndex: occ,
    });

    events.push({
      symbol,
      eventKey,
      exDate,
      dataCom,
      paymentDate,
      eventType,
      amountPerShare,
      currency: "BRL",
      source: "B3",
      relatedTo,
      isSplitAdjusted: false,
    });
  }

  return events;
}

export function parseB3CashHistoryDividends(params: {
  rows: RawB3HistoryRow[];
  symbol: string;
  ticker: string;
  assetClass: VariableIncomeClassKey;
  fromISO: string;
  beforeDataComISO: string | null;
}): MarketDividendEvent[] {
  const { rows, symbol, ticker, assetClass, fromISO, beforeDataComISO } =
    params;
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const occurrenceCounts = new Map<string, number>();
  const events: MarketDividendEvent[] = [];

  for (const row of rows) {
    if (!matchesB3TypeStockForTicker(row.typeStock, ticker)) continue;

    const eventType = classifyB3DividendLabel(row.corporateAction, assetClass);
    if (!eventType) continue;

    const amountPerShare = parseBrDecimal(row.valueCash);
    if (amountPerShare === null) continue;

    const dataCom =
      parseBrDateToISO(row.lastDatePriorEx) ??
      parseBrDateToISO(row.lastDateTimePriorEx);
    if (!dataCom) continue;
    if (dataCom < fromISO) continue;
    if (beforeDataComISO && dataCom >= beforeDataComISO) continue;

    const exDate = addDaysISO(dataCom, 1);
    const baseSig = buildDividendEventKey({
      exDate,
      dataCom,
      paymentDate: null,
      eventType,
      amountPerShare,
      relatedTo: null,
      occurrenceIndex: 0,
    });
    const occ = occurrenceCounts.get(baseSig) ?? 0;
    occurrenceCounts.set(baseSig, occ + 1);

    events.push({
      symbol,
      eventKey: buildDividendEventKey({
        exDate,
        dataCom,
        paymentDate: null,
        eventType,
        amountPerShare,
        relatedTo: null,
        occurrenceIndex: occ,
      }),
      exDate,
      dataCom,
      paymentDate: null,
      eventType,
      amountPerShare,
      currency: "BRL",
      source: "B3",
      relatedTo: null,
      isSplitAdjusted: false,
    });
  }

  return events;
}

async function fetchB3DividendsForAsset(params: {
  symbol: string;
  ticker: string;
  assetClass: VariableIncomeClassKey;
  fromISO: string;
}): Promise<{ events: MarketDividendEvent[]; ok: boolean }> {
  const { symbol, ticker, assetClass, fromISO } = params;
  const issuerCode = extractB3IssuerCode(ticker);
  if (!issuerCode) return { events: [], ok: false };

  if (assetClass === "BR_FII") {
    // Primary FII endpoint (covers all listed FIIs including HGLG11, KNCR11, etc.)
    const fundsParam = encodeB3Param({
      typeFund: 7,
      identifierFund: issuerCode,
    });
    let supplement = await fetchJsonSafe<RawB3SupplementPayload>(
      `${B3_BASE_URL}/fundsProxy/fundsCall/GetListedSupplementFunds/${fundsParam}`
    );

    if (!supplement || !Array.isArray(supplement.cashDividends)) {
      const companyParam = encodeB3Param({
        issuingCompany: issuerCode,
        language: "pt-br",
      });
      const companyArr = await fetchJsonSafe<RawB3SupplementPayload[]>(
        `${B3_BASE_URL}/listedCompaniesProxy/CompanyCall/GetListedSupplementCompany/${companyParam}`
      );
      supplement = Array.isArray(companyArr) ? companyArr[0] ?? null : null;
    }

    if (!supplement) return { events: [], ok: false };

    const events = parseB3SupplementDividends({
      payload: supplement,
      symbol,
      ticker,
      assetClass,
    });
    return { events, ok: true };
  }

  if (assetClass === "BR_STOCK") {
    const companyParam = encodeB3Param({
      issuingCompany: issuerCode,
      language: "pt-br",
    });
    const companyArr = await fetchJsonSafe<RawB3SupplementPayload[]>(
      `${B3_BASE_URL}/listedCompaniesProxy/CompanyCall/GetListedSupplementCompany/${companyParam}`
    );
    const supplement = Array.isArray(companyArr) ? companyArr[0] ?? null : null;
    if (!supplement) return { events: [], ok: false };

    const supplementEvents = parseB3SupplementDividends({
      payload: supplement,
      symbol,
      ticker,
      assetClass,
    });

    const earliestSupplementDataCom = supplementEvents.reduce<string | null>(
      (min, ev) => {
        const ref = ev.dataCom ?? ev.exDate;
        return !min || ref < min ? ref : min;
      },
      null
    );

    const tradingName = supplement.tradingName?.trim();
    const needsOlderHistory =
      Boolean(tradingName) &&
      (!earliestSupplementDataCom || fromISO < earliestSupplementDataCom);

    const historicalEvents: MarketDividendEvent[] = [];
    if (needsOlderHistory && tradingName) {
      const allHistoryRows: RawB3HistoryRow[] = [];
      for (let page = 1; page <= B3_MAX_HISTORY_PAGES; page++) {
        const histParam = encodeB3Param({
          language: "pt-br",
          pageNumber: page,
          pageSize: B3_HISTORY_PAGE_SIZE,
          tradingName,
        });
        const histRes = await fetchJsonSafe<RawB3HistoryResponse>(
          `${B3_BASE_URL}/listedCompaniesProxy/CompanyCall/GetListedCashDividends/${histParam}`
        );
        const rows = histRes?.results ?? [];
        if (rows.length === 0) break;
        allHistoryRows.push(...rows);

        const lastRowDate =
          parseBrDateToISO(rows[rows.length - 1]?.lastDatePriorEx) ??
          parseBrDateToISO(rows[rows.length - 1]?.lastDateTimePriorEx);
        const totalPages = histRes?.page?.totalPages ?? page;
        if (page >= totalPages || (lastRowDate && lastRowDate < fromISO)) {
          break;
        }
      }

      historicalEvents.push(
        ...parseB3CashHistoryDividends({
          rows: allHistoryRows,
          symbol,
          ticker,
          assetClass,
          fromISO,
          beforeDataComISO: earliestSupplementDataCom,
        })
      );
    }

    return {
      events: [...supplementEvents, ...historicalEvents],
      ok: true,
    };
  }

  return { events: [], ok: false };
}

async function fetchYahooDividendsForSymbol(params: {
  symbol: string;
  assetClass: VariableIncomeClassKey;
  fromISO: string;
  toISO: string;
}): Promise<{ events: MarketDividendEvent[]; ok: boolean }> {
  const { symbol, assetClass, fromISO, toISO } = params;
  if (fromISO > toISO) return { events: [], ok: true };

  try {
    const period1 = new Date(`${fromISO}T00:00:00Z`);
    const period2 = new Date(`${addDaysISO(toISO, 1)}T23:59:59Z`);

    const chart = await withTimeout(
      yahooFinance.chart(symbol, {
        period1,
        period2,
        interval: "1d",
        events: "div,split",
      }),
      FETCH_TIMEOUT_MS
    );

    const rawDivs = chart?.events?.dividends ?? [];
    const currency: CurrencyCode =
      assetClass === "US_STOCK" || assetClass === "US_REIT" ? "USD" : "BRL";
    const eventType: DividendEventTypeKey =
      assetClass === "BR_FII" ? "FII_YIELD" : "DIVIDEND";

    const occurrenceCounts = new Map<string, number>();
    const events: MarketDividendEvent[] = [];

    for (const d of rawDivs) {
      if (!d?.date) continue;
      const amount = Number(d.amount);
      if (!Number.isFinite(amount) || amount <= 0) continue;

      const exDate = toISODate(d.date);
      if (exDate < fromISO || exDate > toISO) continue;

      const baseSig = buildDividendEventKey({
        exDate,
        dataCom: null,
        paymentDate: null,
        eventType,
        amountPerShare: amount,
        relatedTo: null,
        occurrenceIndex: 0,
      });
      const occ = occurrenceCounts.get(baseSig) ?? 0;
      occurrenceCounts.set(baseSig, occ + 1);

      events.push({
        symbol,
        eventKey: buildDividendEventKey({
          exDate,
          dataCom: null,
          paymentDate: null,
          eventType,
          amountPerShare: amount,
          relatedTo: null,
          occurrenceIndex: occ,
        }),
        exDate,
        dataCom: null,
        paymentDate: null,
        eventType,
        amountPerShare: amount,
        currency,
        source: "YAHOO",
        relatedTo: null,
        isSplitAdjusted: true,
      });
    }

    return { events, ok: true };
  } catch {
    return { events: [], ok: false };
  }
}

/**
 * Layered free market dividend fetcher:
 * - US_STOCK / US_REIT: Yahoo Finance
 * - BR_STOCK: B3 (supplement + paginated history) with automatic fallback to Yahoo
 * - BR_FII: B3 (fundsProxy recent/provisioned) + Yahoo historical backfill for months older than B3 window
 */
export async function fetchLayeredDividendsForAsset(params: {
  ticker: string;
  assetClass: VariableIncomeClassKey;
  fromISO: string;
  toISO: string;
}): Promise<DividendProviderResult> {
  const { ticker, assetClass, fromISO, toISO } = params;
  const symbol = getYahooSymbol(ticker, assetClass);
  if (!symbol) {
    return {
      symbol: ticker,
      primarySource: null,
      events: [],
      fetchedSources: [],
      error: "Símbolo inválido",
    };
  }

  // US assets: Yahoo Finance directly
  if (assetClass === "US_STOCK" || assetClass === "US_REIT") {
    const yahoo = await fetchYahooDividendsForSymbol({
      symbol,
      assetClass,
      fromISO,
      toISO,
    });
    return {
      symbol,
      primarySource: yahoo.ok ? "YAHOO" : null,
      events: yahoo.events,
      fetchedSources: yahoo.ok ? ["YAHOO"] : [],
      error: yahoo.ok ? null : "Yahoo Finance indisponível",
    };
  }

  // Brazilian assets: B3 primary + Yahoo backfill/fallback
  const b3 = await fetchB3DividendsForAsset({
    symbol,
    ticker,
    assetClass,
    fromISO,
  });

  if (b3.ok && b3.events.length > 0) {
    const events = [...b3.events];
    const fetchedSources: DividendDataSourceKey[] = ["B3"];

    // B3 supplement for FIIs only spans ~12 months; backfill older months via Yahoo
    if (assetClass === "BR_FII") {
      const earliestB3Date = b3.events.reduce<string>(
        (min, ev) => {
          const ref = ev.dataCom ?? ev.exDate;
          return ref < min ? ref : min;
        },
        b3.events[0].dataCom ?? b3.events[0].exDate
      );
      const backfillEnd = addDaysISO(earliestB3Date, -5);
      if (fromISO < backfillEnd) {
        const yahooOlder = await fetchYahooDividendsForSymbol({
          symbol,
          assetClass,
          fromISO,
          toISO: backfillEnd,
        });
        if (yahooOlder.ok) {
          events.push(...yahooOlder.events);
          fetchedSources.push("YAHOO");
        }
      }
    }

    return {
      symbol,
      primarySource: "B3",
      events,
      fetchedSources,
      error: null,
    };
  }

  // Fallback to Yahoo if B3 returned empty or failed
  const yahoo = await fetchYahooDividendsForSymbol({
    symbol,
    assetClass,
    fromISO,
    toISO,
  });

  if (yahoo.ok) {
    return {
      symbol,
      primarySource: yahoo.events.length > 0 ? "YAHOO" : b3.ok ? "B3" : "YAHOO",
      events: yahoo.events,
      fetchedSources: b3.ok ? ["B3", "YAHOO"] : ["YAHOO"],
      error: null,
    };
  }

  return {
    symbol,
    primarySource: b3.ok ? "B3" : null,
    events: [],
    fetchedSources: b3.ok ? ["B3"] : [],
    error: b3.ok ? null : "B3 e Yahoo indisponíveis",
  };
}
