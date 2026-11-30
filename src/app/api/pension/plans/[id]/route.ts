import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  ensureAuditBackfill,
  recordAuditEvent,
  toPensionPlanSnapshot,
} from "@/lib/audit-service";
import { isValidCnpj, normalizeCnpj } from "@/lib/domain/pension";
import { invalidateUserPensionCaches } from "@/lib/server-cache";

const updatePlanSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  institution: z.string().trim().max(100).nullable().optional(),
  planType: z.enum(["PGBL", "VGBL"]).optional(),
  taxRegime: z.enum(["REGRESSIVE", "PROGRESSIVE"]).optional(),
  isCorporate: z.boolean().optional(),
  employerName: z.string().trim().max(100).nullable().optional(),
  vestingPct: z.coerce.number().min(0).max(100).nullable().optional(),
  fundCnpj: z.string().trim().max(30).nullable().optional(),
  fundSubClassId: z.string().trim().max(60).optional(),
  fundName: z.string().trim().max(240).nullable().optional(),
  priceMode: z.enum(["AUTO_CVM", "MANUAL"]).optional(),
  manualQuotaPrice: z.coerce.number().positive().nullable().optional(),
  autoContributionEnabled: z.boolean().optional(),
  recurrenceMode: z.enum(["AUTO_POST", "MANUAL_CONFIRM"]).optional(),
  autoContributionDay: z.coerce.number().int().min(1).max(28).nullable().optional(),
  autoEmployeeAmountBRL: z.coerce.number().min(0).nullable().optional(),
  autoEmployerAmountBRL: z.coerce.number().min(0).nullable().optional(),
  autoContributionStartDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inicial inválida (use YYYY-MM-DD)")
    .nullable()
    .optional(),
  isArchived: z.boolean().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
});

function parseOptionalDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  return new Date(`${iso.slice(0, 10)}T12:00:00.000Z`);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updatePlanSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const existing = await prisma.pensionPlan.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Fundo de previdência não encontrado" },
        { status: 404 }
      );
    }

    const d = parsed.data;
    const nextCnpj =
      d.fundCnpj !== undefined
        ? d.fundCnpj
          ? normalizeCnpj(d.fundCnpj)
          : null
        : existing.fundCnpj;

    if (nextCnpj && !isValidCnpj(nextCnpj)) {
      return NextResponse.json(
        { error: "CNPJ do fundo inválido." },
        { status: 400 }
      );
    }

    const nextPriceMode = d.priceMode ?? existing.priceMode;
    if (nextPriceMode === "AUTO_CVM" && !nextCnpj) {
      return NextResponse.json(
        {
          error:
            "Informe o CNPJ do fundo para usar atualização automática pela CVM.",
        },
        { status: 400 }
      );
    }

    const nextAutoEnabled =
      d.autoContributionEnabled ?? existing.autoContributionEnabled;
    const nextAutoDay =
      d.autoContributionDay !== undefined
        ? d.autoContributionDay
        : existing.autoContributionDay;
    const nextAutoEmp =
      d.autoEmployeeAmountBRL !== undefined
        ? d.autoEmployeeAmountBRL
        : existing.autoEmployeeAmountBRL !== null
          ? Number(existing.autoEmployeeAmountBRL)
          : null;
    const nextAutoEr =
      d.autoEmployerAmountBRL !== undefined
        ? d.autoEmployerAmountBRL
        : existing.autoEmployerAmountBRL !== null
          ? Number(existing.autoEmployerAmountBRL)
          : null;

    if (nextAutoEnabled) {
      if (!nextAutoDay) {
        return NextResponse.json(
          { error: "Informe o dia do mês (1 a 28) para o aporte automático." },
          { status: 400 }
        );
      }
      if ((nextAutoEmp ?? 0) <= 0 && (nextAutoEr ?? 0) <= 0) {
        return NextResponse.json(
          {
            error:
              "Informe um valor maior que zero para o seu aporte ou para o match da empresa.",
          },
          { status: 400 }
        );
      }
    }

    await ensureAuditBackfill(user.id);
    const beforeSnap = toPensionPlanSnapshot(existing);

    const updated = await prisma.$transaction(async (tx) => {
      const nextIsCorporate = d.isCorporate ?? existing.isCorporate;
      const row = await tx.pensionPlan.update({
        where: { id: existing.id },
        data: {
          ...(d.name !== undefined ? { name: d.name } : {}),
          ...(d.institution !== undefined
            ? { institution: d.institution || null }
            : {}),
          ...(d.planType !== undefined ? { planType: d.planType } : {}),
          ...(d.taxRegime !== undefined ? { taxRegime: d.taxRegime } : {}),
          ...(d.isCorporate !== undefined
            ? {
                isCorporate: d.isCorporate,
                ...(!d.isCorporate ? { employerName: null, vestingPct: null } : {}),
              }
            : {}),
          ...(d.employerName !== undefined && nextIsCorporate
            ? { employerName: d.employerName || null }
            : {}),
          ...(d.vestingPct !== undefined && nextIsCorporate
            ? { vestingPct: d.vestingPct }
            : {}),
          ...(d.fundCnpj !== undefined ? { fundCnpj: nextCnpj } : {}),
          ...(d.fundSubClassId !== undefined
            ? { fundSubClassId: d.fundSubClassId.trim() }
            : {}),
          ...(d.fundName !== undefined ? { fundName: d.fundName || null } : {}),
          ...(d.priceMode !== undefined ? { priceMode: d.priceMode } : {}),
          ...(d.manualQuotaPrice !== undefined
            ? { manualQuotaPrice: d.manualQuotaPrice }
            : {}),
          ...(d.autoContributionEnabled !== undefined
            ? { autoContributionEnabled: d.autoContributionEnabled }
            : {}),
          ...(d.recurrenceMode !== undefined
            ? { recurrenceMode: d.recurrenceMode }
            : {}),
          ...(d.autoContributionDay !== undefined
            ? { autoContributionDay: d.autoContributionDay }
            : {}),
          ...(d.autoEmployeeAmountBRL !== undefined
            ? { autoEmployeeAmountBRL: d.autoEmployeeAmountBRL }
            : {}),
          ...(d.autoEmployerAmountBRL !== undefined
            ? { autoEmployerAmountBRL: d.autoEmployerAmountBRL }
            : {}),
          ...(d.autoContributionStartDate !== undefined
            ? {
                autoContributionStartDate: parseOptionalDate(
                  d.autoContributionStartDate
                ),
              }
            : {}),
          ...(d.isArchived !== undefined ? { isArchived: d.isArchived } : {}),
          ...(d.notes !== undefined ? { notes: d.notes || null } : {}),
        },
      });

      const afterSnap = toPensionPlanSnapshot(row);
      await recordAuditEvent(tx, {
        userId: user.id,
        entityType: "PENSION_PLAN",
        entityId: row.id,
        entityLabel: row.name,
        action: "UPDATE",
        beforeState: beforeSnap,
        afterState: afterSnap,
      });

      return afterSnap;
    });

    invalidateUserPensionCaches(user.id);
    return NextResponse.json({ plan: updated });
  } catch (err: unknown) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: string }).code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Já existe outro fundo de previdência com este nome." },
        { status: 409 }
      );
    }
    console.error("PATCH /api/pension/plans/[id] error:", err);
    return NextResponse.json(
      { error: "Erro ao atualizar fundo de previdência" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;

    const existing = await prisma.pensionPlan.findFirst({
      where: { id, userId: user.id },
      include: { _count: { select: { movements: true } } },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Fundo de previdência não encontrado" },
        { status: 404 }
      );
    }

    if (existing._count.movements > 0) {
      return NextResponse.json(
        {
          error:
            "Este fundo possui lançamentos vinculados. Arquive o fundo ou remova os lançamentos antes de excluí-lo.",
        },
        { status: 409 }
      );
    }

    await ensureAuditBackfill(user.id);
    const beforeSnap = toPensionPlanSnapshot(existing);

    await prisma.$transaction(async (tx) => {
      await tx.pensionPlan.delete({ where: { id: existing.id } });
      await recordAuditEvent(tx, {
        userId: user.id,
        entityType: "PENSION_PLAN",
        entityId: existing.id,
        entityLabel: existing.name,
        action: "DELETE",
        beforeState: beforeSnap,
        afterState: null,
      });
    });

    invalidateUserPensionCaches(user.id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("DELETE /api/pension/plans/[id] error:", err);
    return NextResponse.json(
      { error: "Erro ao excluir fundo de previdência" },
      { status: 500 }
    );
  }
}
