import { NextResponse } from "next/server";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { lookupCvmFundByCnpj } from "@/lib/cvm-funds-provider";
import {
  formatCnpj,
  getTodayISOBRT,
  isValidCnpj,
  normalizeCnpj,
} from "@/lib/domain/pension";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  try {
    await requireUser();
    const { searchParams } = new URL(request.url);
    const rawCnpj = searchParams.get("cnpj") ?? "";
    const cnpj = normalizeCnpj(rawCnpj);

    if (!isValidCnpj(cnpj)) {
      return NextResponse.json(
        { error: "Informe um CNPJ válido (14 dígitos)." },
        { status: 400 }
      );
    }

    // Fast path: check existing cached sync rows for this CNPJ first
    const cachedSyncRows = await prisma.fundQuotaSync.findMany({
      where: { cnpj },
    });
    const freshThreshold = Date.now() - 12 * 60 * 60 * 1000;
    const freshRow = cachedSyncRows.find(
      (r) =>
        r.fundName &&
        r.latestQuota !== null &&
        r.updatedAt.getTime() >= freshThreshold
    );

    if (freshRow) {
      return NextResponse.json({
        cnpj,
        cnpjFormatted: formatCnpj(cnpj),
        fundName: freshRow.fundName,
        subClasses: cachedSyncRows
          .filter((r) => r.subClassId.length > 0)
          .map((r) => ({ id: r.subClassId, name: r.fundName ?? r.subClassId })),
        latestDate: freshRow.latestDate,
        latestQuota: Number(freshRow.latestQuota),
        hasDailyQuotas: true,
        source: "cache",
      });
    }

    const result = await lookupCvmFundByCnpj(cnpj, getTodayISOBRT());
    if (result.source === "unavailable") {
      return NextResponse.json(
        {
          error:
            result.error ??
            "Portal de Dados Abertos da CVM indisponível no momento.",
          code: "CVM_UNAVAILABLE",
        },
        { status: 503 }
      );
    }

    if (result.source === "not_found") {
      return NextResponse.json(
        {
          error:
            result.error ??
            "Fundo não encontrado na base pública da CVM.",
          code: "FUND_NOT_FOUND",
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ...result,
      cnpjFormatted: formatCnpj(result.cnpj),
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/pension/lookup-fund error:", err);
    return NextResponse.json(
      { error: "Erro ao consultar fundo na CVM" },
      { status: 500 }
    );
  }
}
