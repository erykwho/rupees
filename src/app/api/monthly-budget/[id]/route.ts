import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  buildMonthlyBudgetEntityLabel,
  recordAuditEvent,
  toMonthlyBudgetSnapshot,
} from "@/lib/audit-service";
import { prisma } from "@/lib/prisma";
import { roundMoney } from "@/lib/domain/savings";
import { withIdempotency } from "@/lib/idempotency";
import { invalidateUserMonthlyBudgetCaches } from "@/lib/server-cache";

const updateMonthlyBudgetSchema = z.object({
  checkingBalance: z.number().optional(),
  reportDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use YYYY-MM-DD)")
    .optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    return await withIdempotency({
      userId: user.id,
      request,
      endpoint: `PATCH /api/monthly-budget/${id}`,
      handler: async () => {
        const body = await request.json();
        const parsed = updateMonthlyBudgetSchema.safeParse(body);

        if (!parsed.success) {
          return NextResponse.json(
            { error: "Dados inválidos", details: parsed.error.flatten() },
            { status: 400 }
          );
        }

        const existing = await prisma.monthlyBudget.findFirst({
          where: { id, userId: user.id },
          select: {
            id: true,
            year: true,
            month: true,
            checkingBalance: true,
            reportDate: true,
            notes: true,
          },
        });
        if (!existing) {
          return NextResponse.json(
            { error: "Controle mensal não encontrado" },
            { status: 404 }
          );
        }

        const data = parsed.data;
        const beforeSnap = toMonthlyBudgetSnapshot(existing);
        const nextCheckingBalance =
          data.checkingBalance !== undefined
            ? roundMoney(data.checkingBalance)
            : beforeSnap.checkingBalance;
        const nextNotes =
          data.notes !== undefined
            ? data.notes?.trim() || null
            : beforeSnap.notes;
        const nextReportDate =
          data.reportDate !== undefined
            ? new Date(`${data.reportDate}T12:00:00.000Z`)
            : data.checkingBalance !== undefined
              ? new Date()
              : existing.reportDate;

        const hasMeaningfulChange =
          Math.abs(nextCheckingBalance - beforeSnap.checkingBalance) >= 1e-6 ||
          (nextNotes ?? "") !== (beforeSnap.notes ?? "") ||
          (data.reportDate !== undefined &&
            nextReportDate.toISOString().slice(0, 10) !==
              beforeSnap.reportDate.slice(0, 10));

        const updated = await prisma.$transaction(async (tx) => {
          const row = await tx.monthlyBudget.update({
            where: { id },
            data: {
              ...(data.checkingBalance !== undefined
                ? { checkingBalance: nextCheckingBalance }
                : {}),
              ...(data.reportDate !== undefined ||
              data.checkingBalance !== undefined
                ? { reportDate: nextReportDate }
                : {}),
              ...(data.notes !== undefined ? { notes: nextNotes } : {}),
            },
          });

          if (hasMeaningfulChange) {
            const afterSnap = toMonthlyBudgetSnapshot(row);
            await recordAuditEvent(tx, {
              userId: user.id,
              entityType: "MONTHLY_BUDGET",
              entityId: row.id,
              entityLabel: buildMonthlyBudgetEntityLabel(afterSnap),
              action: "UPDATE",
              beforeState: beforeSnap,
              afterState: afterSnap,
            });
          }

          return row;
        });

        invalidateUserMonthlyBudgetCaches(user.id);
        return NextResponse.json({
          budget: {
            id: updated.id,
            checkingBalance: Number(updated.checkingBalance),
            reportDate: updated.reportDate.toISOString(),
            notes: updated.notes,
          },
        });
      },
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("PATCH /api/monthly-budget/[id] error:", err);
    return NextResponse.json(
      { error: "Erro ao atualizar saldo do mês" },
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

    const existing = await prisma.monthlyBudget.findFirst({
      where: { id, userId: user.id },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Controle mensal não encontrado" },
        { status: 404 }
      );
    }

    await prisma.monthlyBudget.delete({ where: { id } });
    invalidateUserMonthlyBudgetCaches(user.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("DELETE /api/monthly-budget/[id] error:", err);
    return NextResponse.json(
      { error: "Erro ao excluir mês" },
      { status: 500 }
    );
  }
}
