import { extractTextItems } from "unpdf";
import {
  parseIcatuPdfPages,
  type ImportedFileSummary,
  type ParsedPensionStatementRow,
  type PdfTextToken,
} from "@/lib/domain/pension-import";

/**
 * Extracts positioned PDF text tokens using serverless-safe `unpdf` (zero native
 * canvas dependencies) and parses Icatu Seguros "Extrato Previdência Privada" statements.
 */
export async function parsePensionStatementPdfBuffer(
  pdfBytes: Uint8Array,
  fileName: string
): Promise<{
  fileSummary: ImportedFileSummary;
  rows: ParsedPensionStatementRow[];
}> {
  const { items } = await extractTextItems(pdfBytes);

  const pages: PdfTextToken[][] = items.map((pageItems) =>
    pageItems.map((item) => ({
      str: item.str,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
    }))
  );

  return parseIcatuPdfPages(pages, fileName);
}
