import { NextResponse } from "next/server";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  buildPensionImportPreview,
  parseGenericPensionCsv,
  type ImportedFileSummary,
  type ParsedPensionStatementRow,
} from "@/lib/domain/pension-import";
import { normalizeMovementDateISO } from "@/lib/domain/pension";
import { parsePensionStatementPdfBuffer } from "@/lib/pension-pdf-parser";
import { prisma } from "@/lib/prisma";

const MAX_FILES = 10;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file
const MAX_TOTAL_BYTES = 25 * 1024 * 1024; // 25 MB per batch

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("multipart/form-data")) {
      return NextResponse.json(
        { error: "Envie os arquivos via multipart/form-data." },
        { status: 400 }
      );
    }

    const formData = await request.formData();
    const rawFiles = formData
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File);

    if (rawFiles.length === 0) {
      return NextResponse.json(
        { error: "Selecione pelo menos um arquivo PDF ou CSV para importar." },
        { status: 400 }
      );
    }

    if (rawFiles.length > MAX_FILES) {
      return NextResponse.json(
        { error: `Envie no máximo ${MAX_FILES} arquivos por vez.` },
        { status: 400 }
      );
    }

    let totalBytes = 0;
    for (const file of rawFiles) {
      if (file.size === 0) {
        return NextResponse.json(
          { error: `O arquivo "${file.name}" está vazio.` },
          { status: 400 }
        );
      }
      if (file.size > MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: `O arquivo "${file.name}" excede o limite de 10 MB.` },
          { status: 400 }
        );
      }
      totalBytes += file.size;
      if (totalBytes > MAX_TOTAL_BYTES) {
        return NextResponse.json(
          { error: "O tamanho total dos arquivos excede o limite de 25 MB." },
          { status: 400 }
        );
      }
    }

    const parsedFiles: Array<{
      fileSummary: ImportedFileSummary;
      rows: ParsedPensionStatementRow[];
    }> = [];

    for (const file of rawFiles) {
      const lowerName = file.name.toLowerCase();
      const isPdf =
        lowerName.endsWith(".pdf") || file.type === "application/pdf";
      const isCsv =
        lowerName.endsWith(".csv") ||
        lowerName.endsWith(".txt") ||
        file.type === "text/csv" ||
        file.type === "text/plain";

      if (!isPdf && !isCsv) {
        return NextResponse.json(
          {
            error: `Formato não suportado em "${file.name}". Envie arquivos PDF (Icatu) ou CSV.`,
          },
          { status: 400 }
        );
      }

      if (isPdf) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const parsed = await parsePensionStatementPdfBuffer(bytes, file.name);
        parsedFiles.push(parsed);
      } else {
        const text = await file.text();
        const parsed = parseGenericPensionCsv(text, file.name);
        parsedFiles.push(parsed);
      }
    }

    const [existingPlans, existingMovements] = await Promise.all([
      prisma.pensionPlan.findMany({
        where: { userId: user.id },
        select: {
          id: true,
          name: true,
          fundName: true,
          planType: true,
          taxRegime: true,
        },
        orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }],
      }),
      prisma.pensionMovement.findMany({
        where: { userId: user.id },
        select: {
          id: true,
          planId: true,
          date: true,
          type: true,
          amountBRL: true,
          shares: true,
          notes: true,
        },
      }),
    ]);

    const preview = buildPensionImportPreview({
      parsedFiles,
      existingPlans: existingPlans.map((p) => ({
        id: p.id,
        name: p.name,
        fundName: p.fundName,
        planType: p.planType,
        taxRegime: p.taxRegime,
      })),
      existingMovements: existingMovements.map((m) => ({
        id: m.id,
        planId: m.planId,
        date: normalizeMovementDateISO(m.date),
        type: m.type,
        amountBRL: Number(m.amountBRL),
        shares: m.shares !== null ? Number(m.shares) : null,
        notes: m.notes,
      })),
    });

    return NextResponse.json(preview);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("POST /api/pension/import/preview error:", err);
    return NextResponse.json(
      {
        error:
          "Não foi possível ler o arquivo enviado. Verifique se o PDF não está protegido por senha ou corrompido.",
      },
      { status: 500 }
    );
  }
}
