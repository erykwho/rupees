import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  buildClonedMonthPayload,
  formatMonthShortPtBR,
  isStrictlyFutureYearMonth,
  type MonthlyAllocationKindKey,
  type MonthlyExpenseCategoryKey,
  type MonthlyMovableItemType,
} from "@/lib/domain/monthly-budget";
import { withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { invalidateUserMonthlyBudgetCaches } from "@/lib/server-cache";

const moveMonthlyItemSchema = z.object({
  itemType: z.enum(["INCOME", "EXPENSE", "ALLOCATION"]),
  itemId: z.string().min(1),
  targetYear: z.number().int().min(2020).max(2100),
  targetMonth: z.number().int().min(1).max(12),
  createTargetMonth: z.boolean().optional().default(false),
  cloneFromBudgetId: z.string().min(1).nullable().optional(),
});

type MoveTxResult =
  | {
      ok: true;
      itemType: MonthlyMovableItemType;
      itemId: string;
      itemName: string;
      sourceYear: number;
      sourceMonth: number;
      targetBudget: {
        id: string;
        year: number;
        month: number;
        labelShort: string;
      };
      createdTargetMonth: boolean;
      clonedFromBudget: boolean;
    }
  | {
      ok: false;
      status: number;
      body: Record<string, unknown>;
    };

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    return await withIdempotency({
      userId: user.id,
      request,
      endpoint: "POST /api/monthly-budget/move-item",
      handler: async () => {
        const rawBody = await request.json().catch(() => null);
        const parsed = moveMonthlyItemSchema.safeParse(rawBody);

        if (!parsed.success) {
          return NextResponse.json(
            { error: "Dados inválidos", details: parsed.error.flatten() },
            { status: 400 }
          );
        }

        const {
          itemType,
          itemId,
          targetYear,
          targetMonth,
          createTargetMonth,
          cloneFromBudgetId,
        } = parsed.data;

        const txResult: MoveTxResult = await prisma.$transaction(async (tx) => {
          let sourceBudget: { id: string; year: number; month: number };
          let itemName: string;

          if (itemType === "INCOME") {
            const existing = await tx.monthlyIncome.findFirst({
              where: { id: itemId, userId: user.id },
              select: {
                id: true,
                name: true,
                isReceived: true,
                budget: { select: { id: true, year: true, month: true } },
              },
            });
            if (!existing) {
              return {
                ok: false,
                status: 404,
                body: { error: "Receita não encontrada" },
              };
            }
            if (existing.isReceived) {
              return {
                ok: false,
                status: 409,
                body: {
                  code: "ITEM_ALREADY_COMPLETED",
                  error:
                    "Apenas lançamentos em aberto podem ser movidos para um mês futuro.",
                },
              };
            }
            sourceBudget = existing.budget;
            itemName = existing.name;
          } else if (itemType === "EXPENSE") {
            const existing = await tx.monthlyExpense.findFirst({
              where: { id: itemId, userId: user.id },
              select: {
                id: true,
                name: true,
                isPaid: true,
                budget: { select: { id: true, year: true, month: true } },
              },
            });
            if (!existing) {
              return {
                ok: false,
                status: 404,
                body: { error: "Despesa não encontrada" },
              };
            }
            if (existing.isPaid) {
              return {
                ok: false,
                status: 409,
                body: {
                  code: "ITEM_ALREADY_COMPLETED",
                  error:
                    "Apenas lançamentos em aberto podem ser movidos para um mês futuro.",
                },
              };
            }
            sourceBudget = existing.budget;
            itemName = existing.name;
          } else {
            const existing = await tx.monthlyAllocation.findFirst({
              where: { id: itemId, userId: user.id },
              select: {
                id: true,
                name: true,
                isExecuted: true,
                linkedMovementId: true,
                budget: { select: { id: true, year: true, month: true } },
              },
            });
            if (!existing) {
              return {
                ok: false,
                status: 404,
                body: { error: "Item de aporte/saque não encontrado" },
              };
            }
            if (existing.isExecuted || existing.linkedMovementId) {
              return {
                ok: false,
                status: 409,
                body: {
                  code: "ITEM_ALREADY_COMPLETED",
                  error:
                    "Apenas lançamentos em aberto podem ser movidos para um mês futuro.",
                },
              };
            }
            sourceBudget = existing.budget;
            itemName = existing.name;
          }

          if (
            !isStrictlyFutureYearMonth(sourceBudget, {
              year: targetYear,
              month: targetMonth,
            })
          ) {
            return {
              ok: false,
              status: 400,
              body: {
                error:
                  "Escolha um mês futuro posterior ao mês atual do lançamento.",
              },
            };
          }

          let targetBudget = await tx.monthlyBudget.findUnique({
            where: {
              userId_year_month: {
                userId: user.id,
                year: targetYear,
                month: targetMonth,
              },
            },
            select: { id: true, year: true, month: true },
          });

          let createdTargetMonth = false;
          let clonedFromBudget = false;

          if (!targetBudget) {
            if (!createTargetMonth) {
              return {
                ok: false,
                status: 409,
                body: {
                  code: "TARGET_MONTH_NOT_FOUND",
                  error: `${formatMonthShortPtBR(
                    targetYear,
                    targetMonth
                  )} ainda não existe no seu controle mensal.`,
                  targetYear,
                  targetMonth,
                },
              };
            }

            let cloned = null;
            if (cloneFromBudgetId) {
              const [cloneSource, activeGoals] = await Promise.all([
                tx.monthlyBudget.findFirst({
                  where: { id: cloneFromBudgetId, userId: user.id },
                  include: {
                    incomes: { orderBy: { sortOrder: "asc" } },
                    expenses: { orderBy: { sortOrder: "asc" } },
                    allocations: { orderBy: { sortOrder: "asc" } },
                  },
                }),
                tx.savingsGoal.findMany({
                  where: { userId: user.id, isClosed: false },
                  select: { id: true },
                }),
              ]);

              if (!cloneSource) {
                return {
                  ok: false,
                  status: 404,
                  body: {
                    error: "Mês de origem para clonagem não encontrado",
                  },
                };
              }

              const activeGoalIds = new Set(activeGoals.map((g) => g.id));
              const exclude =
                cloneSource.id === sourceBudget.id
                  ? itemType === "INCOME"
                    ? { incomeId: itemId }
                    : itemType === "EXPENSE"
                      ? { expenseId: itemId }
                      : { allocationId: itemId }
                  : undefined;

              cloned = buildClonedMonthPayload(
                {
                  incomes: cloneSource.incomes.map((i) => ({
                    id: i.id,
                    name: i.name,
                    amount: Number(i.amount),
                    isReceived: i.isReceived,
                    isRecurring: i.isRecurring,
                    notes: i.notes ?? null,
                    sortOrder: i.sortOrder,
                  })),
                  expenses: cloneSource.expenses.map((e) => ({
                    id: e.id,
                    name: e.name,
                    category: e.category as MonthlyExpenseCategoryKey,
                    amount: Number(e.amount),
                    isUnexpected: e.isUnexpected,
                    isPaid: e.isPaid,
                    isRecurring: e.isRecurring,
                    notes: e.notes ?? null,
                    sortOrder: e.sortOrder,
                  })),
                  allocations: cloneSource.allocations.map((a) => ({
                    id: a.id,
                    kind: a.kind as MonthlyAllocationKindKey,
                    name: a.name,
                    savingsGoalId: a.savingsGoalId,
                    amount: Number(a.amount),
                    isExecuted: a.isExecuted,
                    linkedMovementId: a.linkedMovementId,
                    isRecurring: a.isRecurring,
                    notes: a.notes ?? null,
                    sortOrder: a.sortOrder,
                  })),
                },
                activeGoalIds,
                exclude
              );
              clonedFromBudget = true;
            }

            targetBudget = await tx.monthlyBudget.create({
              data: {
                userId: user.id,
                year: targetYear,
                month: targetMonth,
                checkingBalance: 0,
                reportDate: new Date(),
              },
              select: { id: true, year: true, month: true },
            });
            createdTargetMonth = true;

            if (cloned && cloned.incomes.length > 0) {
              await tx.monthlyIncome.createMany({
                data: cloned.incomes.map((item) => ({
                  userId: user.id,
                  budgetId: targetBudget!.id,
                  ...item,
                })),
              });
            }

            if (cloned && cloned.expenses.length > 0) {
              await tx.monthlyExpense.createMany({
                data: cloned.expenses.map((item) => ({
                  userId: user.id,
                  budgetId: targetBudget!.id,
                  ...item,
                })),
              });
            }

            if (cloned && cloned.allocations.length > 0) {
              await tx.monthlyAllocation.createMany({
                data: cloned.allocations.map((item) => ({
                  userId: user.id,
                  budgetId: targetBudget!.id,
                  ...item,
                })),
              });
            }
          }

          if (itemType === "INCOME") {
            const last = await tx.monthlyIncome.findFirst({
              where: { budgetId: targetBudget.id, userId: user.id },
              orderBy: { sortOrder: "desc" },
              select: { sortOrder: true },
            });
            await tx.monthlyIncome.update({
              where: { id: itemId },
              data: {
                budgetId: targetBudget.id,
                sortOrder: (last?.sortOrder ?? -1) + 1,
              },
            });
          } else if (itemType === "EXPENSE") {
            const last = await tx.monthlyExpense.findFirst({
              where: { budgetId: targetBudget.id, userId: user.id },
              orderBy: { sortOrder: "desc" },
              select: { sortOrder: true },
            });
            await tx.monthlyExpense.update({
              where: { id: itemId },
              data: {
                budgetId: targetBudget.id,
                sortOrder: (last?.sortOrder ?? -1) + 1,
              },
            });
          } else {
            const last = await tx.monthlyAllocation.findFirst({
              where: { budgetId: targetBudget.id, userId: user.id },
              orderBy: { sortOrder: "desc" },
              select: { sortOrder: true },
            });
            await tx.monthlyAllocation.update({
              where: { id: itemId },
              data: {
                budgetId: targetBudget.id,
                sortOrder: (last?.sortOrder ?? -1) + 1,
              },
            });
          }

          return {
            ok: true,
            itemType,
            itemId,
            itemName,
            sourceYear: sourceBudget.year,
            sourceMonth: sourceBudget.month,
            targetBudget: {
              id: targetBudget.id,
              year: targetBudget.year,
              month: targetBudget.month,
              labelShort: formatMonthShortPtBR(
                targetBudget.year,
                targetBudget.month
              ),
            },
            createdTargetMonth,
            clonedFromBudget,
          };
        });

        if (!txResult.ok) {
          return NextResponse.json(txResult.body, { status: txResult.status });
        }

        invalidateUserMonthlyBudgetCaches(user.id);
        return NextResponse.json(txResult);
      },
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return NextResponse.json(
        {
          error:
            "O mês de destino acabou de ser criado. Tente mover o lançamento novamente.",
        },
        { status: 409 }
      );
    }
    console.error("POST /api/monthly-budget/move-item error:", err);
    return NextResponse.json(
      { error: "Erro ao mover lançamento para o mês futuro" },
      { status: 500 }
    );
  }
}
