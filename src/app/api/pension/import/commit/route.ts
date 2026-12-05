import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  buildPensionMovementEntityLabel,
  ensureAuditBackfill,
  recordAuditEvent,
  toPensionMovementSnapshot,
  toPensionPlanSnapshot,
} from "@/lib/audit-service";
import { markDuplicatesAgainstExisting } from "@/lib/domain/pension-import";
import {
  isValidCnpj,
  normalizeCnpj,
  normalizeMovementDateISO,
} from "@/lib/domain/pension";
import { prisma } from "@/lib/prisma";
import { invalidateUserPensionCaches } from "@/lib/server-cache";

const existingFundMappingSchema = z.object({
  action: z.literal("EXISTING"),
  planId: z.string().min(1, "Selecione um fundo existente"),
});

const createFundMappingSchema = z.object({
  action: z.literal("CREATE"),
  name: z.string().trim().min(1, "Informe o nome do fundo").max(120),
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
});

const fundMappingSchema = z.discriminatedUnion("action", [
  existingFundMappingSchema,
  createFundMappingSchema,
]);

const importMovementSchema = z.object({
  fundKey: z.string().min(1),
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
  amountBRL: z.coerce
    .number()
    .refine((v) => Number.isFinite(v) && v !== 0, "Valor inválido"),
  employeeCostBRL: z.coerce.number().min(0).nullable().optional(),
  employerCostBRL: z.coerce.number().min(0).nullable().optional(),
  shares: z.coerce.number().nullable().optional(),
  quotaPrice: z.coerce.number().positive().nullable().optional(),
  certificate: z.string().trim().max(40).nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

const commitImportSchema = z.object({
  fundMappings: z.record(z.string(), fundMappingSchema),
  movements: z
    .array(importMovementSchema)
    .min(1, "Selecione pelo menos um lançamento para importar.")
    .max(500, "Importe no máximo 500 lançamentos por lote."),
  skipDuplicates: z.boolean().optional().default(true),
});

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const parsed = commitImportSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados de importação inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { fundMappings, movements, skipDuplicates } = parsed.data;

    // Ensure every movement's fundKey has a mapping
    const usedFundKeys = new Set(movements.map((m) => m.fundKey));
    for (const key of usedFundKeys) {
      if (!fundMappings[key]) {
        return NextResponse.json(
          { error: `Fundo "${key}" não possui destino mapeado.` },
          { status: 400 }
        );
      }
    }

    // Validate CNPJs for CREATE mappings and collect EXISTING planIds
    const existingPlanIdsToVerify = new Set<string>();
    for (const key of usedFundKeys) {
      const mapping = fundMappings[key];
      if (mapping.action === "EXISTING") {
        existingPlanIdsToVerify.add(mapping.planId);
      } else {
        const cleanedCnpj = mapping.fundCnpj
          ? normalizeCnpj(mapping.fundCnpj)
          : null;
        if (cleanedCnpj && !isValidCnpj(cleanedCnpj)) {
          return NextResponse.json(
            { error: `CNPJ inválido para o fundo "${mapping.name}".` },
            { status: 400 }
          );
        }
        const effectiveMode =
          mapping.priceMode ?? (cleanedCnpj ? "AUTO_CVM" : "MANUAL");
        if (effectiveMode === "AUTO_CVM" && !cleanedCnpj) {
          return NextResponse.json(
            {
              error: `Informe o CNPJ do fundo "${mapping.name}" para usar cotas automáticas da CVM (ou selecione modo Manual).`,
            },
            { status: 400 }
          );
        }
      }
    }

    // Strict multi-tenant ownership verification on all EXISTING planIds (Zero IDOR)
    const ownedPlans =
      existingPlanIdsToVerify.size > 0
        ? await prisma.pensionPlan.findMany({
            where: {
              userId: user.id,
              id: { in: Array.from(existingPlanIdsToVerify) },
            },
            select: { id: true, name: true, priceMode: true },
          })
        : [];
    const ownedPlanMap = new Map(ownedPlans.map((p) => [p.id, p]));
    for (const planId of existingPlanIdsToVerify) {
      if (!ownedPlanMap.has(planId)) {
        return NextResponse.json(
          { error: "Fundo de previdência selecionado não encontrado." },
          { status: 404 }
        );
      }
    }

    // Load existing movements for server-side idempotent duplicate protection
    const existingMovements =
      skipDuplicates && existingPlanIdsToVerify.size > 0
        ? await prisma.pensionMovement.findMany({
            where: {
              userId: user.id,
              planId: { in: Array.from(existingPlanIdsToVerify) },
            },
            select: {
              id: true,
              planId: true,
              date: true,
              type: true,
              amountBRL: true,
              shares: true,
              notes: true,
            },
          })
        : [];

    await ensureAuditBackfill(user.id);

    const result = await prisma.$transaction(
      async (tx) => {
        const resolvedPlanByFundKey = new Map<
          string,
          { id: string; priceMode: "AUTO_CVM" | "MANUAL" }
        >();
        const planNameById = new Map<string, string>(
          ownedPlans.map((p) => [p.id, p.name])
        );
        let createdPlansCount = 0;

        for (const key of usedFundKeys) {
          const mapping = fundMappings[key];
          if (mapping.action === "EXISTING") {
            const owned = ownedPlanMap.get(mapping.planId)!;
            resolvedPlanByFundKey.set(key, {
              id: owned.id,
              priceMode: owned.priceMode,
            });
            continue;
          }

          const cleanedCnpj = mapping.fundCnpj
            ? normalizeCnpj(mapping.fundCnpj)
            : null;
          const effectivePriceMode =
            mapping.priceMode ?? (cleanedCnpj ? "AUTO_CVM" : "MANUAL");
          const latestFundQuota =
            movements
              .filter(
                (m) => m.fundKey === key && m.quotaPrice && m.quotaPrice > 0
              )
              .sort((a, b) => b.date.localeCompare(a.date))[0]?.quotaPrice ??
            null;

          const createdPlan = await tx.pensionPlan.create({
            data: {
              userId: user.id,
              name: mapping.name,
              institution: mapping.institution || "Icatu Seguros",
              planType: mapping.planType,
              taxRegime: mapping.taxRegime,
              isCorporate: mapping.isCorporate,
              employerName: mapping.isCorporate
                ? mapping.employerName || null
                : null,
              vestingPct: mapping.isCorporate
                ? (mapping.vestingPct ?? null)
                : null,
              fundCnpj: cleanedCnpj,
              fundSubClassId: (mapping.fundSubClassId ?? "").trim(),
              fundName: mapping.fundName || mapping.name,
              priceMode: effectivePriceMode,
              manualQuotaPrice:
                effectivePriceMode === "MANUAL" ? (latestFundQuota ?? 1) : null,
              autoContributionEnabled: false,
              recurrenceMode: "AUTO_POST",
            },
          });

          const planSnap = toPensionPlanSnapshot(createdPlan);
          await recordAuditEvent(tx, {
            userId: user.id,
            entityType: "PENSION_PLAN",
            entityId: createdPlan.id,
            entityLabel: createdPlan.name,
            action: "CREATE",
            beforeState: null,
            afterState: planSnap,
          });

          createdPlansCount += 1;
          planNameById.set(createdPlan.id, createdPlan.name);
          resolvedPlanByFundKey.set(key, {
            id: createdPlan.id,
            priceMode: effectivePriceMode,
          });
        }

        // Compute server-side duplicates across existing plans
        const duplicateIndices = skipDuplicates
          ? markDuplicatesAgainstExisting(
              movements.map((m) => ({
                planId: resolvedPlanByFundKey.get(m.fundKey)?.id ?? null,
                date: m.date,
                type: m.type,
                amountBRL:
                  m.type === "RECONCILIATION"
                    ? m.amountBRL
                    : Math.abs(m.amountBRL),
                shares:
                  m.shares !== undefined && m.shares !== null && m.shares !== 0
                    ? Math.abs(m.shares)
                    : null,
                certificate: m.certificate ?? null,
              })),
              existingMovements.map((em) => ({
                id: em.id,
                planId: em.planId,
                date: normalizeMovementDateISO(em.date),
                type: em.type,
                amountBRL: Number(em.amountBRL),
                shares: em.shares !== null ? Number(em.shares) : null,
                notes: em.notes,
              }))
            )
          : new Map<number, string>();

        let createdMovementsCount = 0;
        let skippedDuplicatesCount = 0;
        const movementsToInsert: Prisma.PensionMovementCreateManyInput[] = [];

        for (let i = 0; i < movements.length; i++) {
          if (duplicateIndices.has(i)) {
            skippedDuplicatesCount += 1;
            continue;
          }

          const m = movements[i];
          const plan = resolvedPlanByFundKey.get(m.fundKey)!;
          const movDate = new Date(`${m.date}T12:00:00.000Z`);
          const movTaxDate = m.taxDate
            ? new Date(`${m.taxDate}T12:00:00.000Z`)
            : movDate;

          const hasExplicitShares =
            m.shares !== undefined && m.shares !== null && m.shares !== 0;
          const sharesSource = hasExplicitShares
            ? "USER_EXACT"
            : plan.priceMode === "MANUAL"
              ? "MANUAL_BALANCE"
              : "AUTO_CVM";

          const amountValue =
            m.type === "RECONCILIATION" ? m.amountBRL : Math.abs(m.amountBRL);
          const sharesValue = hasExplicitShares
            ? m.type === "RECONCILIATION"
              ? m.shares!
              : Math.abs(m.shares!)
            : null;

          movementsToInsert.push({
            userId: user.id,
            planId: plan.id,
            date: movDate,
            taxDate: movTaxDate,
            type: m.type,
            amountBRL: amountValue,
            employeeCostBRL:
              m.type === "INITIAL_BALANCE" || m.type === "PORTABILITY_IN"
                ? (m.employeeCostBRL ?? null)
                : null,
            employerCostBRL:
              m.type === "INITIAL_BALANCE" || m.type === "PORTABILITY_IN"
                ? (m.employerCostBRL ?? null)
                : null,
            shares: sharesValue,
            quotaPrice: m.quotaPrice ?? null,
            sharesSource,
            recurringPeriodKey: null,
            notes: m.notes || null,
          });
        }

        if (movementsToInsert.length > 0) {
          const createdRows = await tx.pensionMovement.createManyAndReturn({
            data: movementsToInsert,
          });

          const auditRows: Prisma.AuditEventCreateManyInput[] = createdRows.map(
            (createdRow) => {
              const movSnap = toPensionMovementSnapshot({
                ...createdRow,
                plan: {
                  id: createdRow.planId,
                  name: planNameById.get(createdRow.planId) ?? "",
                },
              });
              return {
                userId: user.id,
                entityType: "PENSION_MOVEMENT",
                entityId: createdRow.id,
                entityLabel: buildPensionMovementEntityLabel(movSnap),
                action: "CREATE",
                beforeState: Prisma.DbNull,
                afterState: movSnap as unknown as Prisma.InputJsonValue,
                revertsEventId: null,
              };
            }
          );

          await tx.auditEvent.createMany({ data: auditRows });
          createdMovementsCount = createdRows.length;
        }

        return {
          createdPlansCount,
          createdMovementsCount,
          skippedDuplicatesCount,
        };
      },
      { timeout: 15_000, maxWait: 5_000 }
    );

    invalidateUserPensionCaches(user.id);
    return NextResponse.json(result, { status: 201 });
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
        {
          error:
            "Já existe um fundo de previdência com esse nome. Vincule ao fundo existente ou escolha outro nome.",
        },
        { status: 409 }
      );
    }
    console.error("POST /api/pension/import/commit error:", err);
    return NextResponse.json(
      { error: "Erro ao gravar lançamentos importados." },
      { status: 500 }
    );
  }
}
