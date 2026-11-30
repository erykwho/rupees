import { describe, expect, it } from "vitest";
import {
  PENSION_CSV_TEMPLATE,
  buildPensionImportPreview,
  markDuplicatesAgainstExisting,
  parseGenericPensionCsv,
  parseIcatuPdfPages,
  parsePtBrDateToISO,
  parsePtBrNumber,
  type PdfTextToken,
} from "./pension-import";

function tok(
  str: string,
  x: number,
  y: number,
  width = Math.max(8, str.length * 4.5),
  height = 8
): PdfTextToken {
  return { str, x, y, width, height };
}

interface IcatuFixtureRow {
  date: string;
  direction: "ENTRADA" | "SAÍDA";
  operationLines: string[];
  cert: string;
  originTag: string;
  fundLines: string[];
  quota: string;
  shares: string;
  amount: string;
}

function buildIcatuRowTokens(row: IcatuFixtureRow, topY: number): PdfTextToken[] {
  const tokens: PdfTextToken[] = [
    tok(row.date, 52, topY),
    tok(row.direction, 52, topY - 11),
    tok(`Cert. ${row.cert}`, 112, topY + 1),
    tok("PGBL REGRESSIVO", 112, topY - 11),
    tok(row.originTag, 198, topY - 11),
    // Numeric columns positioned right-aligned with realistic X offsets
    tok(row.quota, 345, topY - 11, 38),
    tok(row.shares, 405, topY - 11, 55),
    tok(row.amount, 495, topY - 11, 48),
  ];

  row.operationLines.forEach((line, idx) => {
    tokens.push(tok(line, 52, topY - 22 - idx * 10));
  });

  row.fundLines.forEach((line, idx) => {
    tokens.push(tok(line, 112, topY - 22 - idx * 10));
  });

  return tokens;
}

const CORP = ["ICATU SEG FIC CORPORATE RF"];
const VANG = [
  "ICATU VANGUARDA ABSOLUTO FI",
  "PREVIDENCIÁRIO RF CRÉDITO PRIV",
];

// Exact 29 rows from the real 3-page Icatu Year-1 PDF statement (30/05/2024 to 30/05/2025)
const PAGE_1_ROWS: IcatuFixtureRow[] = [
  { date: "12/05/2025", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945362", originTag: "BASICA EMPR.", fundLines: CORP, quota: "1,5724865", shares: "1673,00005437", amount: "R$ 2.630,77" },
  { date: "12/05/2025", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,5724865", shares: "1673,00005437", amount: "R$ 2.630,77" },
  { date: "10/04/2025", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945362", originTag: "BÁSICA EMPR.", fundLines: CORP, quota: "1,5563413", shares: "1690,35545095", amount: "R$ 2.630,77" },
  { date: "10/04/2025", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,5563413", shares: "1690,35545095", amount: "R$ 2.630,77" },
  { date: "17/03/2025", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945362", originTag: "BÁSICA EMPR.", fundLines: CORP, quota: "1,5416889", shares: "1568,70818749", amount: "R$ 2.418,46" },
  { date: "17/03/2025", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,5416889", shares: "1568,70818749", amount: "R$ 2.418,46" },
  { date: "11/02/2025", direction: "ENTRADA", operationLines: ["Portabilidade", "Int."], cert: "000003945362", originTag: "BÁSICA EMPR.", fundLines: CORP, quota: "1,5245271", shares: "1523,01654723", amount: "R$ 2.321,88" },
  { date: "07/02/2025", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945362", originTag: "BÁSICA EMPR.", fundLines: CORP, quota: "1,5228955", shares: "1588,06694222", amount: "R$ 2.418,46" },
  { date: "07/02/2025", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,5228955", shares: "1588,06694222", amount: "R$ 2.418,46" },
  { date: "04/02/2025", direction: "ENTRADA", operationLines: ["Portabilidade", "Int."], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,5209818", shares: "1527,19118664", amount: "R$ 2.322,83" },
];

const PAGE_2_ROWS: IcatuFixtureRow[] = [
  { date: "04/02/2025", direction: "SAÍDA", operationLines: ["Portabilidade", "Int."], cert: "000004041939", originTag: "BÁSICA EMPR.", fundLines: VANG, quota: "2,410645", shares: "963,17648224", amount: "R$ 2.321,88" },
  { date: "04/02/2025", direction: "ENTRADA", operationLines: ["Portabilidade", "Int."], cert: "000004120301", originTag: "LIVRE PARTICIP.", fundLines: CORP, quota: "1,5209818", shares: "7310,8304123", amount: "R$ 11.119,64" },
  { date: "28/01/2025", direction: "SAÍDA", operationLines: ["Portabilidade", "Int."], cert: "000004041940", originTag: "BÁSICA PARTICIP.", fundLines: VANG, quota: "2,4048137", shares: "965,90754133", amount: "R$ 2.322,83" },
  { date: "28/01/2025", direction: "SAÍDA", operationLines: ["Portabilidade", "Int."], cert: "000004041942", originTag: "LIVRE PARTICIP.", fundLines: VANG, quota: "2,4048137", shares: "4623,91084831", amount: "R$ 11.119,64" },
  { date: "30/12/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945362", originTag: "BÁSICA EMPR.", fundLines: CORP, quota: "1,5048359", shares: "1607,12540151", amount: "R$ 2.418,46" },
  { date: "30/12/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,5048359", shares: "1607,12540151", amount: "R$ 2.418,46" },
  { date: "13/12/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000004041939", originTag: "BÁSICA EMPR.", fundLines: VANG, quota: "2,3786244", shares: "1016,74732673", amount: "R$ 2.418,46" },
  { date: "13/12/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000004041940", originTag: "BÁSICA PARTICIP.", fundLines: VANG, quota: "2,3786244", shares: "1016,74732673", amount: "R$ 2.418,46" },
  { date: "04/12/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000004041942", originTag: "LIVRE PARTICIP.", fundLines: VANG, quota: "2,3789386", shares: "4623,91084831", amount: "R$ 11.000.00" },
  { date: "13/11/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945362", originTag: "BÁSICA EMPR.", fundLines: CORP, quota: "1,4924815", shares: "1620,42879593", amount: "R$ 2.418,46" },
  { date: "13/11/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,4924815", shares: "1620,42879593", amount: "R$ 2.418,46" },
  { date: "15/10/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945362", originTag: "BÁSICA EMPR.", fundLines: CORP, quota: "1,4807008", shares: "1633,32119494", amount: "R$ 2.418,46" },
  { date: "15/10/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,4807008", shares: "1633,32119494", amount: "R$ 2.418,46" },
  { date: "11/09/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945362", originTag: "BÁSICA EMPR.", fundLines: CORP, quota: "1,466247", shares: "1649,4219596", amount: "R$ 2.418,46" },
];

const PAGE_3_ROWS: IcatuFixtureRow[] = [
  { date: "11/09/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,466247", shares: "1649,4219596", amount: "R$ 2.418,46" },
  { date: "12/08/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945362", originTag: "BÁSICA EMPR.", fundLines: CORP, quota: "1,4550581", shares: "1662,10545132", amount: "R$ 2.418,46" },
  { date: "12/08/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,4550581", shares: "1662,10545132", amount: "R$ 2.418,46" },
  { date: "12/07/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945362", originTag: "BÁSICA EMPR.", fundLines: CORP, quota: "1,4411527", shares: "1678,14278112", amount: "R$ 2.418,46" },
  { date: "12/07/2024", direction: "ENTRADA", operationLines: ["Contribuição"], cert: "000003945363", originTag: "BÁSICA PARTICIP.", fundLines: CORP, quota: "1,4411527", shares: "1678,14278112", amount: "R$ 2.418,46" },
];

function buildYear1IcatuPages(): PdfTextToken[][] {
  const page1: PdfTextToken[] = [
    tok("ICATU", 48, 790),
    tok("Extrato Previdência Privada", 95, 790),
    tok("Data de Impressão: 30/11/2026 16:23:12", 440, 790),
    tok("Resumo consolidado", 52, 755),
    tok("Movimentação de 30/05/2024 até 30/05/2025", 375, 755),
    tok("Saldo bruto inicial em 30/05/2024", 52, 725),
    tok("R$ 0,00", 500, 725),
    tok("Entrada", 52, 700),
    tok("R$ 80.819,71", 490, 700),
    tok("Saída", 52, 684),
    tok("R$ 15.764,35", 490, 684),
    tok("Rendimento", 52, 668),
    tok("R$ 3.499,01", 495, 668),
    tok("Saldo bruto final em 30/05/2025", 52, 650),
    tok("R$ 68.554,37", 490, 650),
    tok("Histórico de movimentações", 52, 608),
    // Split-word table header to verify horizontal header clustering
    tok("Movimentação", 52, 592, 55),
    tok("Fundo", 112, 592, 28),
    tok("Valor", 332, 592, 20),
    tok("da", 355, 592, 10),
    tok("cota", 368, 592, 18),
    tok("Qtd.", 410, 592, 16),
    tok("de", 429, 592, 10),
    tok("cotas", 442, 592, 22),
    tok("Valor", 484, 592, 20),
    tok("movimentado", 507, 592, 48),
  ];

  PAGE_1_ROWS.forEach((row, idx) => {
    page1.push(...buildIcatuRowTokens(row, 570 - idx * 52));
  });
  page1.push(tok("1 de 3", 520, 22));

  const page2: PdfTextToken[] = [
    tok("ICATU", 48, 790),
    tok("Extrato Previdência Privada", 95, 790),
    tok("Data de Impressão: 30/11/2026 16:23:12", 440, 790),
  ];
  PAGE_2_ROWS.forEach((row, idx) => {
    page2.push(...buildIcatuRowTokens(row, 755 - idx * 50));
  });
  page2.push(tok("2 de 3", 520, 22));

  const page3: PdfTextToken[] = [
    tok("ICATU", 48, 790),
    tok("Extrato Previdência Privada", 95, 790),
    tok("Data de Impressão: 30/11/2026 16:23:12", 440, 790),
  ];
  PAGE_3_ROWS.forEach((row, idx) => {
    page3.push(...buildIcatuRowTokens(row, 755 - idx * 50));
  });
  // Regressive reserve summary table & disclaimer MUST be excluded
  page3.push(
    tok("Reserva sobre o regime regressivo de tributação", 52, 460),
    tok("35% (até 2 anos)", 52, 420),
    tok("R$ 191.833,41", 390, 420),
    tok("Total", 52, 380),
    tok("R$ 223.467,87", 390, 380),
    tok("Os Planos que possuem o termo Qualificado em sua denominação...", 52, 330),
    tok("3 de 3", 520, 22)
  );

  return [page1, page2, page3];
}

describe("pension-import utilities", () => {
  it("parses Brazilian and edge-case Icatu numbers accurately", () => {
    expect(parsePtBrNumber("R$ 2.630,77")).toBeCloseTo(2630.77, 2);
    expect(parsePtBrNumber("R$ 11.000.00")).toBeCloseTo(11000, 2);
    expect(parsePtBrNumber("1673,00005437")).toBeCloseTo(1673.00005437, 8);
    expect(parsePtBrNumber("1.673,00005437")).toBeCloseTo(1673.00005437, 8);
    expect(parsePtBrNumber("-500,25")).toBeCloseTo(-500.25, 2);
    expect(parsePtBrNumber("invalid")).toBeNull();
  });

  it("parses DD/MM/YYYY and YYYY-MM-DD dates", () => {
    expect(parsePtBrDateToISO("12/05/2025")).toBe("2025-05-12");
    expect(parsePtBrDateToISO("2025-05-12")).toBe("2025-05-12");
    expect(parsePtBrDateToISO("31/13/2025")).toBeNull();
  });
});

describe("parseIcatuPdfPages & buildPensionImportPreview (full 29-row Year 1 statement)", () => {
  it("parses all 29 rows across 3 pages with exact Entrada/Saída reconciliation and fund grouping", () => {
    const pages = buildYear1IcatuPages();
    const parsed = parseIcatuPdfPages(pages, "extrato-icatu-2024-2025.pdf");

    expect(parsed.fileSummary.format).toBe("ICATU_PDF");
    expect(parsed.fileSummary.periodFrom).toBe("2024-05-30");
    expect(parsed.fileSummary.periodTo).toBe("2025-05-30");
    expect(parsed.fileSummary.declaredInflowsBRL).toBe(80819.71);
    expect(parsed.fileSummary.declaredOutflowsBRL).toBe(15764.35);
    expect(parsed.fileSummary.declaredEndingBalanceBRL).toBe(68554.37);
    expect(parsed.fileSummary.parsedInflowsBRL).toBe(80819.71);
    expect(parsed.fileSummary.parsedOutflowsBRL).toBe(15764.35);
    expect(parsed.fileSummary.warnings).toEqual([]);
    expect(parsed.rows).toHaveLength(29);

    // Check R$ 11.000.00 dot-cents quirk parsed properly on 04/12/2024
    const livreDec = parsed.rows.find(
      (r) => r.date === "2024-12-04" && r.certificate === "000004041942"
    );
    expect(livreDec).toBeDefined();
    expect(livreDec?.amountBRL).toBe(11000);
    expect(livreDec?.type).toBe("EMPLOYEE_CONTRIBUTION");
    expect(livreDec?.shares).toBeCloseTo(4623.91084831, 8);

    // Check unaccented "BASICA EMPR." on 12/05/2025 classified as EMPLOYER_CONTRIBUTION
    const mayEmployer = parsed.rows.find(
      (r) => r.date === "2025-05-12" && r.certificate === "000003945362"
    );
    expect(mayEmployer?.type).toBe("EMPLOYER_CONTRIBUTION");

    // Check PORTABILITY_IN employer vs participant cost attribution
    const portInEmpr = parsed.rows.find(
      (r) => r.date === "2025-02-11" && r.type === "PORTABILITY_IN"
    );
    expect(portInEmpr?.employeeCostBRL).toBe(0);
    expect(portInEmpr?.employerCostBRL).toBe(2321.88);

    const portInPart = parsed.rows.find(
      (r) =>
        r.date === "2025-02-04" &&
        r.type === "PORTABILITY_IN" &&
        r.certificate === "000003945363"
    );
    expect(portInPart?.employeeCostBRL).toBe(2322.83);
    expect(portInPart?.employerCostBRL).toBe(0);

    // Run full preview pipeline (single-lot portability taxDate carry-over + fund consolidation)
    const preview = buildPensionImportPreview({
      parsedFiles: [parsed],
      existingPlans: [
        {
          id: "plan-corp",
          name: "Icatu Corporate RF",
          fundName: "ICATU SEG FIC CORPORATE RF",
          planType: "PGBL",
          taxRegime: "REGRESSIVE",
        },
      ],
      existingMovements: [],
    });

    // Consolidates 6 Icatu certificates into exactly 2 unique funds
    expect(preview.detectedFunds).toHaveLength(2);
    const corpFund = preview.detectedFunds.find((f) =>
      f.fundKey.includes("CORPORATE")
    )!;
    const vangFund = preview.detectedFunds.find((f) =>
      f.fundKey.includes("VANGUARDA")
    )!;

    expect(corpFund.suggestedPlanId).toBe("plan-corp");
    expect(corpFund.certificates).toEqual([
      "000003945362",
      "000003945363",
      "000004120301",
    ]);
    expect(corpFund.isCorporate).toBe(true);
    expect(vangFund.suggestedPlanId).toBeNull();
    expect(vangFund.certificates).toEqual([
      "000004041939",
      "000004041940",
      "000004041942",
    ]);

    // Single-lot internal portability preserves original 04/12/2024 taxDate on 04/02/2025 inflow
    const portInLivre = preview.rows.find(
      (r) =>
        r.date === "2025-02-04" &&
        r.type === "PORTABILITY_IN" &&
        r.certificate === "000004120301"
    );
    expect(portInLivre?.taxDate).toBe("2024-12-04");
    expect(preview.summary.totalParsed).toBe(29);
    expect(preview.summary.newCount).toBe(29);
    expect(preview.summary.duplicateCount).toBe(0);
  });

  it("deduplicates overlapping rows across multiple annual PDFs and flags existing DB rows via multiset matching", () => {
    const pages = buildYear1IcatuPages();
    const year1 = parseIcatuPdfPages(pages, "icatu-ano1.pdf");
    // Simulate a second overlapping annual PDF that repeats the 12/05/2025 pair
    const year2Overlap = parseIcatuPdfPages(
      [
        [
          tok("Histórico de movimentações", 52, 760),
          tok("Movimentação", 52, 744),
          tok("Fundo", 112, 744),
          tok("Valor da cota", 332, 744),
          tok("Qtd. de cotas", 410, 744),
          tok("Valor movimentado", 484, 744),
          ...buildIcatuRowTokens(PAGE_1_ROWS[0], 720),
          ...buildIcatuRowTokens(PAGE_1_ROWS[1], 668),
          ...buildIcatuRowTokens(
            {
              date: "12/06/2025",
              direction: "ENTRADA",
              operationLines: ["Contribuição"],
              cert: "000003945362",
              originTag: "BÁSICA EMPR.",
              fundLines: CORP,
              quota: "1,5900000",
              shares: "1654,57232704",
              amount: "R$ 2.630,77",
            },
            616
          ),
        ],
      ],
      "icatu-ano2.pdf"
    );

    const preview = buildPensionImportPreview({
      parsedFiles: [year1, year2Overlap],
      existingPlans: [
        {
          id: "plan-corp",
          name: "ICATU SEG FIC CORPORATE RF",
          fundName: "ICATU SEG FIC CORPORATE RF",
          planType: "PGBL",
          taxRegime: "REGRESSIVE",
        },
      ],
      existingMovements: [
        // Already imported 12/05/2025 employee row in DB
        {
          id: "existing-1",
          planId: "plan-corp",
          date: "2025-05-12",
          type: "EMPLOYEE_CONTRIBUTION",
          amountBRL: 2630.77,
          shares: 1673.00005437,
          notes: "Cert. 000003945363 · BÁSICA PARTICIP.",
        },
      ],
    });

    // 29 from year1 + 1 genuinely new (12/06/2025) from year2 = 30 (2 overlap rows dropped)
    expect(preview.rows).toHaveLength(30);
    expect(preview.summary.duplicateCount).toBe(1);
    expect(preview.summary.newCount).toBe(29);

    const dupRow = preview.rows.find((r) => r.isDuplicate);
    expect(dupRow?.date).toBe("2025-05-12");
    expect(dupRow?.type).toBe("EMPLOYEE_CONTRIBUTION");
  });

  it("preserves legitimate same-day twins with different certificates during multiset deduplication", () => {
    const dups = markDuplicatesAgainstExisting(
      [
        {
          planId: "p1",
          date: "2025-05-12",
          type: "EMPLOYEE_CONTRIBUTION",
          amountBRL: 1000,
          shares: 500,
          certificate: "000003945363",
        },
        {
          planId: "p1",
          date: "2025-05-12",
          type: "EMPLOYEE_CONTRIBUTION",
          amountBRL: 1000,
          shares: 500,
          certificate: "000004120301",
        },
      ],
      [
        {
          id: "db-1",
          planId: "p1",
          date: "2025-05-12",
          type: "EMPLOYEE_CONTRIBUTION",
          amountBRL: 1000,
          shares: 500,
          notes: "Cert. 000003945363 · BÁSICA PARTICIP.",
        },
      ]
    );

    expect(dups.has(0)).toBe(true);
    expect(dups.has(1)).toBe(false);
  });

  it("ignores inflated PDF token widths on disclaimer boxes, headers, and numeric cells (real Icatu regression)", () => {
    const basePages = buildYear1IcatuPages();
    // Inject real-world headless-browser PDF artifacts:
    // - Massive tok.width on Page 1 disclaimer box ("Se houver movimentação financeira...")
    // - Massive tok.width on Page 3 disclaimer paragraph ("Os Planos que possuem...")
    // - Oversized tok.width on table header & numeric tokens that previously collapsed columns
    const inflatedPages: PdfTextToken[][] = basePages.map((page, idx) => {
      const bloated = page.map((t) => ({
        ...t,
        width: t.width * 6,
      }));
      if (idx === 0) {
        bloated.push({
          str: "Se houver movimentação financeira (Contribuição, Aporte, Portabilidade, Resgate, etc.) na data inicial do período",
          x: 52,
          y: 628,
          width: 1250,
          height: 10,
        });
      }
      if (idx === 2) {
        bloated.push({
          str: "Os Planos que possuem o termo Qualificado em sua denominação são destinados exclusivamente aos proponentes",
          x: 52,
          y: 320,
          width: 1120,
          height: 10,
        });
      }
      return bloated;
    });

    const parsed = parseIcatuPdfPages(inflatedPages, "Extrato Consolidado.pdf");
    expect(parsed.rows).toHaveLength(29);
    expect(parsed.fileSummary.parsedInflowsBRL).toBe(80819.71);
    expect(parsed.fileSummary.parsedOutflowsBRL).toBe(15764.35);
    expect(parsed.fileSummary.warnings).toEqual([]);
    // Verify Page 1 and Page 3 rows kept their fundName, certificate, and originTag intact
    expect(parsed.rows[0].fundName).toBe("ICATU SEG FIC CORPORATE RF");
    expect(parsed.rows[0].certificate).toBe("000003945362");
    expect(parsed.rows[0].type).toBe("EMPLOYER_CONTRIBUTION");
    expect(parsed.rows[28].fundName).toBe("ICATU SEG FIC CORPORATE RF");
    expect(parsed.rows[28].certificate).toBe("000003945363");
    expect(parsed.rows[28].type).toBe("EMPLOYEE_CONTRIBUTION");

    // Also verify self-calibration works even when the table header line is absent/undetectable
    const headerlessPages = inflatedPages.map((page, idx) =>
      idx === 0
        ? page.filter(
            (t) =>
              !["Movimentação", "Fundo", "Valor", "da", "cota", "Qtd.", "de", "cotas", "movimentado"].includes(
                t.str
              )
          )
        : page
    );
    const parsedHeaderless = parseIcatuPdfPages(
      headerlessPages,
      "Extrato Consolidado (sem cabecalho).pdf"
    );
    expect(parsedHeaderless.rows).toHaveLength(29);
    expect(parsedHeaderless.fileSummary.parsedInflowsBRL).toBe(80819.71);
    expect(parsedHeaderless.fileSummary.parsedOutflowsBRL).toBe(15764.35);
    expect(parsedHeaderless.fileSummary.warnings).toEqual([]);
  });
});

describe("parseGenericPensionCsv", () => {
  it("parses the downloadable semicolon CSV template cleanly without colliding shares and quotaPrice", () => {
    const parsed = parseGenericPensionCsv(PENSION_CSV_TEMPLATE, "modelo.csv");

    expect(PENSION_CSV_TEMPLATE.split("\n")[0]).toBe(
      "data;tipo;fundo;valor_brl;qtd_cotas;valor_cota;notas"
    );
    expect(parsed.fileSummary.format).toBe("GENERIC_CSV");
    expect(parsed.fileSummary.warnings).toEqual([]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].type).toBe("EMPLOYEE_CONTRIBUTION");
    expect(parsed.rows[0].amountBRL).toBe(2630.77);
    expect(parsed.rows[0].shares).toBeCloseTo(1673.00005437, 8);
    expect(parsed.rows[0].quotaPrice).toBeCloseTo(1.5724865, 7);
    expect(parsed.rows[1].type).toBe("EMPLOYER_CONTRIBUTION");
    expect(parsed.rows[1].quotaPrice).toBeCloseTo(1.5724865, 7);
    expect(parsed.fileSummary.parsedInflowsBRL).toBe(5261.54);
  });

  it("disambiguates legacy cotas/cota headers and valor da cota before valor movimentado", () => {
    const legacyCsv = [
      "data;tipo;fundo;valor;cotas;cota;notas",
      "12/05/2025;Seu aporte;ICATU SEG FIC CORPORATE RF;2630,77;1673,00005437;1,5724865;Teste",
    ].join("\n");
    const legacy = parseGenericPensionCsv(legacyCsv, "legacy.csv");
    expect(legacy.rows).toHaveLength(1);
    expect(legacy.rows[0].amountBRL).toBe(2630.77);
    expect(legacy.rows[0].shares).toBeCloseTo(1673.00005437, 8);
    expect(legacy.rows[0].quotaPrice).toBeCloseTo(1.5724865, 7);

    const icatuOrderCsv = [
      "data;data fiscal;movimentacao;fundo;valor da cota;qtd. de cotas;valor movimentado",
      "04/02/2025;04/12/2024;Portabilidade entrada;ICATU SEG FIC CORPORATE RF;1,5209818;7310,8304123;11119,64",
    ].join("\n");
    const icatuOrder = parseGenericPensionCsv(icatuOrderCsv, "icatu-order.csv");
    expect(icatuOrder.rows).toHaveLength(1);
    expect(icatuOrder.rows[0].date).toBe("2025-02-04");
    expect(icatuOrder.rows[0].taxDate).toBe("2024-12-04");
    expect(icatuOrder.rows[0].type).toBe("PORTABILITY_IN");
    expect(icatuOrder.rows[0].quotaPrice).toBeCloseTo(1.5209818, 7);
    expect(icatuOrder.rows[0].shares).toBeCloseTo(7310.8304123, 7);
    expect(icatuOrder.rows[0].amountBRL).toBe(11119.64);
  });

  it("supports comma-delimited English headers and warns on missing required columns", () => {
    const csv = [
      "date,type,fund,amount,shares,quota,notes",
      "2025-03-17,PORTABILITY_OUT,Icatu Vanguarda,2322.83,965.90754133,2.4048137,Saida portab",
    ].join("\n");
    const parsed = parseGenericPensionCsv(csv, "custom.csv");
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].type).toBe("PORTABILITY_OUT");
    expect(parsed.rows[0].direction).toBe("OUT");
    expect(parsed.rows[0].shares).toBeCloseTo(965.90754133, 8);
    expect(parsed.rows[0].quotaPrice).toBeCloseTo(2.4048137, 7);
    expect(parsed.fileSummary.parsedOutflowsBRL).toBe(2322.83);

    const invalid = parseGenericPensionCsv("foo;bar\n1;2", "bad.csv");
    expect(invalid.rows).toHaveLength(0);
    expect(invalid.fileSummary.warnings.length).toBeGreaterThan(0);
  });
});
