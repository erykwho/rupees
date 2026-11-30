import { describe, expect, it } from "vitest";
import { parsePensionStatementPdfBuffer } from "./pension-pdf-parser";

function escapePdfString(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/**
 * Builds a minimal valid single-page PDF 1.4 buffer with positioned text runs
 * so we exercise `unpdf.extractTextItems()` end-to-end without external binary fixtures.
 */
function buildSyntheticPdf(
  entries: Array<{ x: number; y: number; text: string }>
): Uint8Array {
  const streamLines = ["BT", "/F1 9 Tf"];
  for (const e of entries) {
    streamLines.push(`1 0 0 1 ${e.x} ${e.y} Tm (${escapePdfString(e.text)}) Tj`);
  }
  streamLines.push("ET");
  const streamContent = streamLines.join("\n");

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n",
    `5 0 obj\n<< /Length ${Buffer.byteLength(streamContent, "latin1")} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return new Uint8Array(Buffer.from(pdf, "latin1"));
}

describe("parsePensionStatementPdfBuffer (unpdf end-to-end)", () => {
  it("extracts positioned tokens from a real PDF byte buffer and parses Icatu rows", async () => {
    const pdfBytes = buildSyntheticPdf([
      { x: 48, y: 790, text: "ICATU Extrato Previdencia Privada" },
      { x: 375, y: 755, text: "Movimentacao de 30/05/2024 ate 30/05/2025" },
      { x: 52, y: 710, text: "Entrada" },
      { x: 485, y: 710, text: "R$ 5.261,54" },
      { x: 52, y: 695, text: "Saida" },
      { x: 485, y: 695, text: "R$ 0,00" },
      { x: 52, y: 640, text: "Historico de movimentacoes" },
      { x: 52, y: 620, text: "Movimentacao" },
      { x: 112, y: 620, text: "Fundo" },
      { x: 332, y: 620, text: "Valor da cota" },
      { x: 410, y: 620, text: "Qtd. de cotas" },
      { x: 484, y: 620, text: "Valor movimentado" },
      // Row 1: Employer contribution
      { x: 52, y: 590, text: "12/05/2025" },
      { x: 52, y: 579, text: "ENTRADA" },
      { x: 52, y: 568, text: "Contribuicao" },
      { x: 112, y: 591, text: "Cert. 000003945362" },
      { x: 112, y: 579, text: "PGBL REGRESSIVO BASICA EMPR." },
      { x: 112, y: 568, text: "ICATU SEG FIC CORPORATE RF" },
      { x: 345, y: 579, text: "1,5724865" },
      { x: 405, y: 579, text: "1673,00005437" },
      { x: 495, y: 579, text: "R$ 2.630,77" },
      // Row 2: Participant contribution
      { x: 52, y: 530, text: "12/05/2025" },
      { x: 52, y: 519, text: "ENTRADA" },
      { x: 52, y: 508, text: "Contribuicao" },
      { x: 112, y: 531, text: "Cert. 000003945363" },
      { x: 112, y: 519, text: "PGBL REGRESSIVO BASICA PARTICIP." },
      { x: 112, y: 508, text: "ICATU SEG FIC CORPORATE RF" },
      { x: 345, y: 519, text: "1,5724865" },
      { x: 405, y: 519, text: "1673,00005437" },
      { x: 495, y: 519, text: "R$ 2.630,77" },
    ]);

    const result = await parsePensionStatementPdfBuffer(pdfBytes, "synthetic-icatu.pdf");

    expect(result.fileSummary.format).toBe("ICATU_PDF");
    expect(result.fileSummary.declaredInflowsBRL).toBe(5261.54);
    expect(result.fileSummary.parsedInflowsBRL).toBe(5261.54);
    expect(result.fileSummary.warnings).toEqual([]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].type).toBe("EMPLOYER_CONTRIBUTION");
    expect(result.rows[1].type).toBe("EMPLOYEE_CONTRIBUTION");
    expect(result.rows[0].shares).toBeCloseTo(1673.00005437, 8);
    expect(result.rows[0].quotaPrice).toBeCloseTo(1.5724865, 7);
  });
});
