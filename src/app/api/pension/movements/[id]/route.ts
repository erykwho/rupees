import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  buildPensionMovementEntityLabel,
  ensureAuditBackfill,
  recordAuditEvent,
  toPensionMovementSnapshot,
} from "@/lib/audit-service";
import { invalidateUserPensionCaches } from "@/lib/server-cache";

const updateMovementSchema = z.object({
  planId: z.string().min(1).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use YYYY-MM-DD)")
    .optional(),
  taxDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data fiscal inválida (use YYYY-MM-DD)")
    .nullable()
    .optional(),
  type: z
    .enum([
      "EMPLOYEE_CONTRIBUTION",
      "EMPLOYER_CONTRIBUTION",
      "INITIAL_BALANCE",
      "REDEMPTION",
      "PORTABILITY_IN",
      "PORTABILITY_OUT",
      "RECONCILIATION",
    ])
    .optional(),
  amountBRL: z.coerce
    .number()
    .refine((v) => Number.isFinite(v), "Valor inválido")
    .optional(),
  employeeCostBRL: z.coerce.number().min(0).nullable().optional(),
  employerCostBRL: z.coerce.number().min(0).nullable().optional(),
  shares: z.coerce.number().nullable().optional(),
  quotaPrice: z.coerce.number().positive().nullable().optional(),
  sharesSource: z
    .enum(["AUTO_CVM", "USER_EXACT", "MANUAL_BALANCE"])
    .optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateMovementSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const existing = await prisma.pensionMovement.findFirst({
      where: { id, userId: user.id },
      include: { plan: { select: { id: true, name: true, priceMode: true } } },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Lançamento não encontrado" },
        { status: 404 }
      );
    }

    const d = parsed.data;
    let targetPlanPriceMode = existing.plan.priceMode;
    if (d.planId && d.planId !== existing.planId) {
      const targetPlan = await prisma.pensionPlan.findFirst({
        where: { id: d.planId, userId: user.id },
        select: { id: true, priceMode: true },
      });
      if (!targetPlan) {
        return NextResponse.json(
          { error: "Fundo de previdência não encontrado" },
          { status: 404 }
        );
      }
      targetPlanPriceMode = targetPlan.priceMode;
    }

    const nextType = d.type ?? existing.type;
    const nextAmount =
      d.amountBRL !== undefined ? d.amountBRL : Number(existing.amountBRL);
    if (nextType !== "RECONCILIATION" && nextAmount <= 0) {
      return NextResponse.json(
        { error: "O valor deve ser maior que zero." },
        { status: 400 }
      );
    }

    const nextShares =
      d.shares !== undefined
        ? d.shares
        : existing.shares !== null
          ? Number(existing.shares)
          : null;
    const nextSharesSource =
      d.sharesSource ??
      (d.shares !== undefined
        ? d.shares !== null
          ? "USER_EXACT"
          : targetPlanPriceMode === "MANUAL"
            ? "MANUAL_BALANCE"
            : "AUTO_CVM"
        : existing.sharesSource);

    await ensureAuditBackfill(user.id);
    const beforeSnap = toPensionMovementSnapshot(existing);

    const updatedSnap = await prisma.$transaction(async (tx) => {
      const row = await tx.pensionMovement.update({
        where: { id: existing.id },
        data: {
          ...(d.planId !== undefined ? { planId: d.planId } : {}),
          ...(d.date !== undefined
            ? { date: new Date(`${d.date}T12:00:00.000Z`) }
            : {}),
          ...(d.taxDate !== undefined
            ? {
                taxDate: d.taxDate
                  ? new Date(`${d.taxDate}T12:00:00.000Z`)
                  : null,
              }
            : {}),
          ...(d.type !== undefined ? { type: d.type } : {}),
          ...(d.amountBRL !== undefined
            ? {
                amountBRL:
                  nextType === "RECONCILIATION"
                    ? d.amountBRL
                    : Math.abs(d.amountBRL),
              }
            : {}),
          ...(d.employeeCostBRL !== undefined
            ? {
                employeeCostBRL:
                  nextType === "INITIAL_BALANCE" ||
                  nextType === "PORTABILITY_IN"
                    ? d.employeeCostBRL
                    : null,
              }
            : {}),
          ...(d.employerCostBRL !== undefined
            ? {
                employerCostBRL:
                  nextType === "INITIAL_BALANCE" ||
                  nextType === "PORTABILITY_IN"
                    ? d.employerCostBRL
                    : null,
              }
            : {}),
          ...(d.shares !== undefined ? { shares: nextShares } : {}),
          ...(d.quotaPrice !== undefined ? { quotaPrice: d.quotaPrice } : {}),
          sharesSource: nextSharesSource,
          ...(d.notes !== undefined ? { notes: d.notes || null } : {}),
        },
        include: { plan: { select: { id: true, name: true } } },
      });

      const afterSnap = toPensionMovementSnapshot(row);
      await recordAuditEvent(tx, {
        userId: user.id,
        entityType: "PENSION_MOVEMENT",
        entityId: row.id,
        entityLabel: buildPensionMovementEntityLabel(afterSnap),
        action: "UPDATE",
        beforeState: beforeSnap,
        afterState: afterSnap,
      });

      return afterSnap;
    });

    invalidateUserPensionCaches(user.id);
    return NextResponse.json({ movement: updatedSnap });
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
        { error: "Já existe um lançamento recorrente igual neste período." },
        { status: 409 }
      );
    }
    console.error("PATCH /api/pension/movements/[id] error:", err);
    return NextResponse.json(
      { error: "Erro ao atualizar lançamento da previdência" },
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

    const existing = await prisma.pensionMovement.findFirst({
      where: { id, userId: user.id },
      include: { plan: { select: { id: true, name: true } } },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Lançamento não encontrado" },
        { status: 404 }
      );
    }

    await ensureAuditBackfill(user.id);
    const beforeSnap = toPensionMovementSnapshot(existing);

    await prisma.$transaction(async (tx) => {
      await tx.pensionMovement.delete({ where: { id: existing.id } });
      await recordAuditEvent(tx, {
        userId: user.id,
        entityType: "PENSION_MOVEMENT",
        entityId: existing.id,
        entityLabel: buildPensionMovementEntityLabel(beforeSnap),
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
    console.error("DELETE /api/pension/movements/[id] error:", err);
    return NextResponse.json(
      { error: "Erro ao excluir lançamento da previdência" },
      { status: 500 }
    );
  }
}
