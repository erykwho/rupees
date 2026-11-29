import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { resolvePartitionedReorderUpdates } from "@/lib/domain/reorder";
import { prisma } from "@/lib/prisma";
import { invalidateUserMonthlyBudgetCaches } from "@/lib/server-cache";

const reorderMonthlySchema = z.object({
  section: z.enum([
    "INCOMES",
    "REGULAR_EXPENSES",
    "UNEXPECTED_EXPENSES",
    "DEPOSIT_ALLOCATIONS",
    "WITHDRAWAL_ALLOCATIONS",
  ]),
  orderedIds: z
    .array(z.string().min(1))
    .min(1, "Informe ao menos um item para reordenar")
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "IDs duplicados não são permitidos",
    }),
});

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id: budgetId } = await context.params;
    const body = await request.json();
    const parsed = reorderMonthlySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const budget = await prisma.monthlyBudget.findFirst({
      where: { id: budgetId, userId: user.id },
      select: { id: true },
    });
    if (!budget) {
      return NextResponse.json(
        { error: "Controle mensal não encontrado" },
        { status: 404 }
      );
    }

    const { section, orderedIds } = parsed.data;

    if (section === "INCOMES") {
      const existing = await prisma.monthlyIncome.findMany({
        where: { budgetId, userId: user.id },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, sortOrder: true },
      });

      const resolved = resolvePartitionedReorderUpdates({
        targetExisting: existing,
        orderedIds,
      });

      if (!resolved.ok) {
        return NextResponse.json(
          { error: resolved.message },
          { status: resolved.code === "DUPLICATE_IDS" ? 400 : 404 }
        );
      }

      if (resolved.updates.length > 0) {
        await prisma.$transaction(async (tx) => {
          await Promise.all(
            resolved.updates.map((item) =>
              tx.monthlyIncome.updateMany({
                where: { id: item.id, budgetId, userId: user.id },
                data: { sortOrder: item.sortOrder },
              })
            )
          );
        });
      }

      invalidateUserMonthlyBudgetCaches(user.id);
      return NextResponse.json({
        ok: true,
        section,
        orderedIds: resolved.orderedTargetIds,
      });
    }

    if (section === "REGULAR_EXPENSES" || section === "UNEXPECTED_EXPENSES") {
      const existing = await prisma.monthlyExpense.findMany({
        where: { budgetId, userId: user.id },
        orderBy: [{ isUnexpected: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, isUnexpected: true, sortOrder: true },
      });

      const regular = existing.filter((item) => !item.isUnexpected);
      const unexpected = existing.filter((item) => item.isUnexpected);

      const resolved =
        section === "REGULAR_EXPENSES"
          ? resolvePartitionedReorderUpdates({
              targetExisting: regular,
              orderedIds,
              afterTarget: unexpected,
            })
          : resolvePartitionedReorderUpdates({
              beforeTarget: regular,
              targetExisting: unexpected,
              orderedIds,
            });

      if (!resolved.ok) {
        return NextResponse.json(
          { error: resolved.message },
          { status: resolved.code === "DUPLICATE_IDS" ? 400 : 404 }
        );
      }

      if (resolved.updates.length > 0) {
        await prisma.$transaction(async (tx) => {
          await Promise.all(
            resolved.updates.map((item) =>
              tx.monthlyExpense.updateMany({
                where: { id: item.id, budgetId, userId: user.id },
                data: { sortOrder: item.sortOrder },
              })
            )
          );
        });
      }

      invalidateUserMonthlyBudgetCaches(user.id);
      return NextResponse.json({
        ok: true,
        section,
        orderedIds: resolved.orderedTargetIds,
      });
    }

    // DEPOSIT_ALLOCATIONS or WITHDRAWAL_ALLOCATIONS
    const existing = await prisma.monthlyAllocation.findMany({
      where: { budgetId, userId: user.id },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, kind: true, sortOrder: true },
    });

    const deposits = existing.filter(
      (item) =>
        item.kind === "LONG_TERM_DEPOSIT" || item.kind === "SAVINGS_DEPOSIT"
    );
    const withdrawals = existing.filter(
      (item) => item.kind === "SAVINGS_WITHDRAWAL"
    );

    const resolved =
      section === "DEPOSIT_ALLOCATIONS"
        ? resolvePartitionedReorderUpdates({
            targetExisting: deposits,
            orderedIds,
            afterTarget: withdrawals,
          })
        : resolvePartitionedReorderUpdates({
            beforeTarget: deposits,
            targetExisting: withdrawals,
            orderedIds,
          });

    if (!resolved.ok) {
      return NextResponse.json(
        { error: resolved.message },
        { status: resolved.code === "DUPLICATE_IDS" ? 400 : 404 }
      );
    }

    if (resolved.updates.length > 0) {
      await prisma.$transaction(async (tx) => {
        await Promise.all(
          resolved.updates.map((item) =>
            tx.monthlyAllocation.updateMany({
              where: { id: item.id, budgetId, userId: user.id },
              data: { sortOrder: item.sortOrder },
            })
          )
        );
      });
    }

    invalidateUserMonthlyBudgetCaches(user.id);
    return NextResponse.json({
      ok: true,
      section,
      orderedIds: resolved.orderedTargetIds,
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("PUT /api/monthly-budget/[id]/reorder error:", err);
    return NextResponse.json(
      { error: "Erro ao salvar a ordem dos itens" },
      { status: 500 }
    );
  }
}
