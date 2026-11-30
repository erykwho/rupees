import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  buildPensionMovementEntityLabel,
  ensureAuditBackfill,
  recordAuditEvent,
  toPensionMovementSnapshot,
  toPensionPlanSnapshot,
} from "@/lib/audit-service";
import { isValidCnpj, normalizeCnpj } from "@/lib/domain/pension";
import { invalidateUserPensionCaches } from "@/lib/server-cache";

const initialBalanceSchema = z
  .object({
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use YYYY-MM-DD)"),
    taxDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Data fiscal inválida (use YYYY-MM-DD)")
      .nullable()
      .optional(),
    amountBRL: z.coerce.number().positive("O saldo inicial deve ser maior que zero"),
    employeeCostBRL: z.coerce.number().min(0).nullable().optional(),
    employerCostBRL: z.coerce.number().min(0).nullable().optional(),
    shares: z.coerce.number().positive().nullable().optional(),
    quotaPrice: z.coerce.number().positive().nullable().optional(),
    notes: z.string().trim().max(300).nullable().optional(),
  })
  .optional();

const createPlanSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome do plano/fundo").max(120),
  institution: z.string().trim().max(100).nullable().optional(),
  planType: z.enum(["PGBL", "VGBL"]).default("PGBL"),
  taxRegime: z.enum(["REGRESSIVE", "PROGRESSIVE"]).default("REGRESSIVE"),
  isCorporate: z.boolean().default(true),
  employerName: z.string().trim().max(100).nullable().optional(),
  vestingPct: z.coerce.number().min(0).max(100).nullable().optional(),
  fundCnpj: z.string().trim().max(30).nullable().optional(),
  fundSubClassId: z.string().trim().max(60).optional(),
  fundName: z.string().trim().max(240).nullable().optional(),
  priceMode: z.enum(["AUTO_CVM", "MANUAL"]).optional(),
  manualQuotaPrice: z.coerce.number().positive().nullable().optional(),
  autoContributionEnabled: z.boolean().default(false),
  recurrenceMode: z.enum(["AUTO_POST", "MANUAL_CONFIRM"]).default("AUTO_POST"),
  autoContributionDay: z.coerce.number().int().min(1).max(28).nullable().optional(),
  autoEmployeeAmountBRL: z.coerce.number().min(0).nullable().optional(),
  autoEmployerAmountBRL: z.coerce.number().min(0).nullable().optional(),
  autoContributionStartDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inicial inválida (use YYYY-MM-DD)")
    .nullable()
    .optional(),
  notes: z.string().trim().max(400).nullable().optional(),
  initialBalance: initialBalanceSchema,
});

function parseOptionalDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  return new Date(`${iso.slice(0, 10)}T12:00:00.000Z`);
}

export async function GET() {
  try {
    const user = await requireUser();
    const plans = await prisma.pensionPlan.findMany({
      where: { userId: user.id },
      orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({
      plans: plans.map(toPensionPlanSnapshot),
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/pension/plans error:", err);
    return NextResponse.json(
      { error: "Erro ao listar fundos de previdência" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const parsed = createPlanSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const cleanedCnpj = d.fundCnpj ? normalizeCnpj(d.fundCnpj) : null;
    if (cleanedCnpj && !isValidCnpj(cleanedCnpj)) {
      return NextResponse.json(
        { error: "CNPJ do fundo inválido." },
        { status: 400 }
      );
    }

    const effectivePriceMode =
      d.priceMode ?? (cleanedCnpj ? "AUTO_CVM" : "MANUAL");
    if (effectivePriceMode === "AUTO_CVM" && !cleanedCnpj) {
      return NextResponse.json(
        {
          error:
            "Informe o CNPJ do fundo para usar atualização automática pela CVM (ou escolha modo Manual).",
        },
        { status: 400 }
      );
    }

    if (d.autoContributionEnabled) {
      const emp = d.autoEmployeeAmountBRL ?? 0;
      const er = d.autoEmployerAmountBRL ?? 0;
      if (!d.autoContributionDay) {
        return NextResponse.json(
          { error: "Informe o dia do mês (1 a 28) para o aporte automático." },
          { status: 400 }
        );
      }
      if (emp <= 0 && er <= 0) {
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

    const created = await prisma.$transaction(async (tx) => {
      const plan = await tx.pensionPlan.create({
        data: {
          userId: user.id,
          name: d.name,
          institution: d.institution || null,
          planType: d.planType,
          taxRegime: d.taxRegime,
          isCorporate: d.isCorporate,
          employerName: d.isCorporate ? d.employerName || null : null,
          vestingPct: d.isCorporate ? (d.vestingPct ?? null) : null,
          fundCnpj: cleanedCnpj,
          fundSubClassId: (d.fundSubClassId ?? "").trim(),
          fundName: d.fundName || null,
          priceMode: effectivePriceMode,
          manualQuotaPrice:
            effectivePriceMode === "MANUAL"
              ? (d.manualQuotaPrice ?? 1)
              : (d.manualQuotaPrice ?? null),
          autoContributionEnabled: d.autoContributionEnabled,
          recurrenceMode: d.recurrenceMode,
          autoContributionDay: d.autoContributionEnabled
            ? (d.autoContributionDay ?? null)
            : null,
          autoEmployeeAmountBRL: d.autoContributionEnabled
            ? (d.autoEmployeeAmountBRL ?? null)
            : null,
          autoEmployerAmountBRL: d.autoContributionEnabled
            ? (d.autoEmployerAmountBRL ?? null)
            : null,
          autoContributionStartDate: d.autoContributionEnabled
            ? parseOptionalDate(d.autoContributionStartDate)
            : null,
          notes: d.notes || null,
        },
      });

      const planSnap = toPensionPlanSnapshot(plan);
      await recordAuditEvent(tx, {
        userId: user.id,
        entityType: "PENSION_PLAN",
        entityId: plan.id,
        entityLabel: plan.name,
        action: "CREATE",
        beforeState: null,
        afterState: planSnap,
      });

      if (d.initialBalance) {
        const ib = d.initialBalance;
        const movDate = new Date(`${ib.date}T12:00:00.000Z`);
        const movTaxDate = ib.taxDate
          ? new Date(`${ib.taxDate}T12:00:00.000Z`)
          : movDate;
        const hasUserShares = ib.shares !== undefined && ib.shares !== null;
        const sharesSource =
          effectivePriceMode === "MANUAL"
            ? "MANUAL_BALANCE"
            : hasUserShares
              ? "USER_EXACT"
              : "AUTO_CVM";

        const createdMov = await tx.pensionMovement.create({
          data: {
            userId: user.id,
            planId: plan.id,
            date: movDate,
            taxDate: movTaxDate,
            type: "INITIAL_BALANCE",
            amountBRL: ib.amountBRL,
            employeeCostBRL: ib.employeeCostBRL ?? null,
            employerCostBRL: ib.employerCostBRL ?? null,
            shares: hasUserShares ? ib.shares : null,
            quotaPrice: ib.quotaPrice ?? null,
            sharesSource,
            notes: ib.notes?.trim() || "Posição inicial cadastrada",
          },
          include: {
            plan: { select: { id: true, name: true } },
          },
        });

        const movSnap = toPensionMovementSnapshot(createdMov);
        await recordAuditEvent(tx, {
          userId: user.id,
          entityType: "PENSION_MOVEMENT",
          entityId: createdMov.id,
          entityLabel: buildPensionMovementEntityLabel(movSnap),
          action: "CREATE",
          beforeState: null,
          afterState: movSnap,
        });
      }

      return planSnap;
    });

    invalidateUserPensionCaches(user.id);
    return NextResponse.json({ plan: created }, { status: 201 });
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
        { error: "Já existe um fundo de previdência com este nome." },
        { status: 409 }
      );
    }
    console.error("POST /api/pension/plans error:", err);
    return NextResponse.json(
      { error: "Erro ao criar fundo de previdência" },
      { status: 500 }
    );
  }
}
