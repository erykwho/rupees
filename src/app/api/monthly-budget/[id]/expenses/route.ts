import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  MONTHLY_ITEM_NOTES_MAX_LENGTH,
  normalizeMonthlyItemNotes,
} from "@/lib/domain/monthly-budget";
import { roundMoney } from "@/lib/domain/savings";
import { withIdempotency } from "@/lib/idempotency";
import { invalidateUserMonthlyBudgetCaches } from "@/lib/server-cache";

const createExpenseSchema = z.object({
  name: z.string().trim().min(1, "Informe a descrição da despesa").max(100),
  category: z.enum(["BILL", "VARIABLE", "INVESTMENT", "TAX"]).optional(),
  amount: z.number().min(0),
  isUnexpected: z.boolean().optional(),
  isPaid: z.boolean().optional(),
  isRecurring: z.boolean().optional(),
  notes: z
    .string()
    .trim()
    .max(
      MONTHLY_ITEM_NOTES_MAX_LENGTH,
      `A nota deve ter no máximo ${MONTHLY_ITEM_NOTES_MAX_LENGTH} caracteres`
    )
    .nullable()
    .optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id: budgetId } = await context.params;
    return await withIdempotency({
      userId: user.id,
      request,
      endpoint: `POST /api/monthly-budget/${budgetId}/expenses`,
      handler: async () => {
        const body = await request.json();
    const parsed = createExpenseSchema.safeParse(body);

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

    const isUnexpected = parsed.data.isUnexpected ?? false;
    const lastExpense =
      parsed.data.sortOrder === undefined
        ? await prisma.monthlyExpense.findFirst({
            where: { budgetId, userId: user.id },
            orderBy: { sortOrder: "desc" },
            select: { sortOrder: true },
          })
        : null;
    const created = await prisma.monthlyExpense.create({
      data: {
        userId: user.id,
        budgetId,
        name: parsed.data.name,
        category: parsed.data.category ?? "BILL",
        amount: roundMoney(parsed.data.amount),
        isUnexpected,
        isPaid: parsed.data.isPaid ?? false,
        isRecurring: isUnexpected ? false : (parsed.data.isRecurring ?? true),
        notes: normalizeMonthlyItemNotes(parsed.data.notes),
        sortOrder: parsed.data.sortOrder ?? (lastExpense?.sortOrder ?? -1) + 1,
      },
    });

    invalidateUserMonthlyBudgetCaches(user.id);
    return NextResponse.json(
      {
        expense: {
          id: created.id,
          name: created.name,
          category: created.category,
          amount: Number(created.amount),
          isUnexpected: created.isUnexpected,
          isPaid: created.isPaid,
          isRecurring: created.isRecurring,
          notes: created.notes ?? null,
          sortOrder: created.sortOrder,
        },
      },
      { status: 201 }
    );
      },
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("POST /api/monthly-budget/[id]/expenses error:", err);
    return NextResponse.json(
      { error: "Erro ao adicionar despesa" },
      { status: 500 }
    );
  }
}
