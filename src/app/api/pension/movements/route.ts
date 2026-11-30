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

const singleMovementSchema = z.object({
  mode: z.literal("SINGLE").optional(),
  planId: z.string().min(1, "Selecione um fundo de previdência"),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use YYYY-MM-DD)"),
  taxDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data fiscal inválida (use YYYY-MM-DD)")
    .nullable()
    .optional(),
  type: z.enum([
    "EMPLOYEE_CONTRIBUTION",
    "EMPLOYER_CONTRIBUTION",
    "INITIAL_BALANCE",
    "REDEMPTION",
    "PORTABILITY_IN",
    "PORTABILITY_OUT",
    "RECONCILIATION",
  ]),
  amountBRL: z.coerce.number().refine((v) => Number.isFinite(v), "Valor inválido"),
  employeeCostBRL: z.coerce.number().min(0).nullable().optional(),
  employerCostBRL: z.coerce.number().min(0).nullable().optional(),
  shares: z.coerce.number().nullable().optional(),
  quotaPrice: z.coerce.number().positive().nullable().optional(),
  sharesSource: z
    .enum(["AUTO_CVM", "USER_EXACT", "MANUAL_BALANCE"])
    .optional(),
  recurringPeriodKey: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .nullable()
    .optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

const recurringConfirmSchema = z.object({
  mode: z.literal("RECURRING_CONFIRM"),
  planId: z.string().min(1),
  periodKey: z.string().regex(/^\d{4}-\d{2}$/, "Período inválido (YYYY-MM)"),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use YYYY-MM-DD)"),
  employeeAmountBRL: z.coerce.number().min(0).default(0),
  employerAmountBRL: z.coerce.number().min(0).default(0),
  notes: z.string().trim().max(300).nullable().optional(),
});

const createMovementSchema = z.union([
  recurringConfirmSchema,
  singleMovementSchema,
]);

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const planId = searchParams.get("planId") || undefined;

    const movements = await prisma.pensionMovement.findMany({
      where: {
        userId: user.id,
        ...(planId ? { planId } : {}),
      },
      include: {
        plan: { select: { id: true, name: true } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    });

    return NextResponse.json({
      movements: movements.map(toPensionMovementSnapshot),
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/pension/movements error:", err);
    return NextResponse.json(
      { error: "Erro ao listar lançamentos da previdência" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const parsed = createMovementSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const plan = await prisma.pensionPlan.findFirst({
      where: { id: data.planId, userId: user.id },
      select: { id: true, name: true, priceMode: true },
    });
    if (!plan) {
      return NextResponse.json(
        { error: "Fundo de previdência não encontrado" },
        { status: 404 }
      );
    }

    await ensureAuditBackfill(user.id);

    if (data.mode === "RECURRING_CONFIRM") {
      if (data.employeeAmountBRL <= 0 && data.employerAmountBRL <= 0) {
        return NextResponse.json(
          { error: "Informe pelo menos um valor maior que zero para confirmar." },
          { status: 400 }
        );
      }

      const movDate = new Date(`${data.date}T12:00:00.000Z`);
      const createdList = await prisma.$transaction(async (tx) => {
        const created = [];
        const items: Array<{
          type: "EMPLOYEE_CONTRIBUTION" | "EMPLOYER_CONTRIBUTION";
          amountBRL: number;
          defaultNote: string;
        }> = [];

        if (data.employeeAmountBRL > 0) {
          items.push({
            type: "EMPLOYEE_CONTRIBUTION",
            amountBRL: data.employeeAmountBRL,
            defaultNote: `Aporte mensal (folha) — ${data.periodKey}`,
          });
        }
        if (data.employerAmountBRL > 0) {
          items.push({
            type: "EMPLOYER_CONTRIBUTION",
            amountBRL: data.employerAmountBRL,
            defaultNote: `Contrapartida da empresa — ${data.periodKey}`,
          });
        }

        for (const item of items) {
          const row = await tx.pensionMovement.create({
            data: {
              userId: user.id,
              planId: plan.id,
              date: movDate,
              taxDate: movDate,
              type: item.type,
              amountBRL: item.amountBRL,
              shares: null,
              quotaPrice: null,
              sharesSource:
                plan.priceMode === "MANUAL" ? "MANUAL_BALANCE" : "AUTO_CVM",
              recurringPeriodKey: data.periodKey,
              notes: data.notes?.trim() || item.defaultNote,
            },
            include: { plan: { select: { id: true, name: true } } },
          });
          const snap = toPensionMovementSnapshot(row);
          await recordAuditEvent(tx, {
            userId: user.id,
            entityType: "PENSION_MOVEMENT",
            entityId: row.id,
            entityLabel: buildPensionMovementEntityLabel(snap),
            action: "CREATE",
            beforeState: null,
            afterState: snap,
          });
          created.push(snap);
        }

        return created;
      });

      invalidateUserPensionCaches(user.id);
      return NextResponse.json({ movements: createdList }, { status: 201 });
    }

    // Single movement
    const isReconciliation = data.type === "RECONCILIATION";
    if (!isReconciliation && data.amountBRL <= 0) {
      return NextResponse.json(
        { error: "O valor deve ser maior que zero." },
        { status: 400 }
      );
    }
    if (
      isReconciliation &&
      data.amountBRL === 0 &&
      (data.shares === null || data.shares === undefined || data.shares === 0)
    ) {
      return NextResponse.json(
        { error: "Informe um ajuste de valor ou cotas diferente de zero." },
        { status: 400 }
      );
    }

    const movDate = new Date(`${data.date}T12:00:00.000Z`);
    const movTaxDate = data.taxDate
      ? new Date(`${data.taxDate}T12:00:00.000Z`)
      : movDate;

    const hasExplicitShares =
      data.shares !== undefined && data.shares !== null && data.shares !== 0;
    const sharesSource =
      data.sharesSource ??
      (plan.priceMode === "MANUAL"
        ? "MANUAL_BALANCE"
        : hasExplicitShares
          ? "USER_EXACT"
          : "AUTO_CVM");

    const signedAmount =
      data.type === "REDEMPTION" || data.type === "PORTABILITY_OUT"
        ? Math.abs(data.amountBRL)
        : isReconciliation
          ? data.amountBRL
          : Math.abs(data.amountBRL);

    const createdSnap = await prisma.$transaction(async (tx) => {
      const row = await tx.pensionMovement.create({
        data: {
          userId: user.id,
          planId: plan.id,
          date: movDate,
          taxDate: movTaxDate,
          type: data.type,
          amountBRL: signedAmount,
          employeeCostBRL:
            data.type === "INITIAL_BALANCE" || data.type === "PORTABILITY_IN"
              ? (data.employeeCostBRL ?? null)
              : null,
          employerCostBRL:
            data.type === "INITIAL_BALANCE" || data.type === "PORTABILITY_IN"
              ? (data.employerCostBRL ?? null)
              : null,
          shares: hasExplicitShares ? data.shares : null,
          quotaPrice: data.quotaPrice ?? null,
          sharesSource,
          recurringPeriodKey: data.recurringPeriodKey ?? null,
          notes: data.notes || null,
        },
        include: { plan: { select: { id: true, name: true } } },
      });

      const snap = toPensionMovementSnapshot(row);
      await recordAuditEvent(tx, {
        userId: user.id,
        entityType: "PENSION_MOVEMENT",
        entityId: row.id,
        entityLabel: buildPensionMovementEntityLabel(snap),
        action: "CREATE",
        beforeState: null,
        afterState: snap,
      });

      return snap;
    });

    invalidateUserPensionCaches(user.id);
    return NextResponse.json({ movement: createdSnap }, { status: 201 });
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
        { error: "O aporte recorrente deste período já foi lançado." },
        { status: 409 }
      );
    }
    console.error("POST /api/pension/movements error:", err);
    return NextResponse.json(
      { error: "Erro ao registrar lançamento na previdência" },
      { status: 500 }
    );
  }
}
