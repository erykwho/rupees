import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  normalizeLongTermPendingAmounts,
  parseOptionalScheduledDate,
  type PendingLaunchSourceKey,
  type PendingSavingsModeKey,
  type PendingSavingsMovementDTO,
  type PendingTransactionDTO,
} from "@/lib/domain/pending-launches";
import { roundMoney } from "@/lib/domain/savings";
import type {
  AssetClassKey,
  CurrencyCode,
  FixedIncomeIndexKey,
  TransactionTypeKey,
} from "@/lib/domain/types";
import { withIdempotency } from "@/lib/idempotency";
import {
  loadCachedUserPendingLaunchesList,
  loadUserPendingLaunchesList,
} from "@/lib/pending-launches-loader";
import { prisma } from "@/lib/prisma";
import { invalidateUserPendingLaunchesCache } from "@/lib/server-cache";

const optionalDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use YYYY-MM-DD)")
  .or(z.literal(""))
  .nullable()
  .optional();

const createLongTermPendingSchema = z.object({
  pillar: z.literal("LONG_TERM"),
  assetId: z.string().min(1),
  type: z.enum(["BUY", "SELL", "BALANCE_ADJUSTMENT"]).default("BUY"),
  quantity: z.coerce
    .number()
    .refine((v) => v !== 0, "Quantidade não pode ser zero"),
  unitPrice: z.coerce.number().min(0).optional(),
  totalAmount: z.coerce.number().optional(),
  fixedIncomeRate: z.coerce.number().min(0).max(1000).nullable().optional(),
  scheduledDate: optionalDateField,
  source: z
    .enum(["MANUAL", "CONTRIBUTION_PLAN", "TAX_AWARE"])
    .default("MANUAL"),
  notes: z.string().trim().max(300).nullable().optional(),
});

const createSavingsDepositOrWithdrawalSchema = z.object({
  pillar: z.literal("SAVINGS"),
  mode: z.enum(["DEPOSIT", "WITHDRAWAL"]),
  goalId: z.string().min(1),
  vehicleId: z.string().min(1),
  amount: z.coerce.number().positive("O valor deve ser maior que zero"),
  scheduledDate: optionalDateField,
  notes: z.string().trim().max(300).nullable().optional(),
});

const createSavingsYieldSchema = z.object({
  pillar: z.literal("SAVINGS"),
  mode: z.literal("YIELD_ADJUSTMENT"),
  goalId: z.string().min(1),
  vehicleId: z.string().min(1),
  signedAmount: z.coerce
    .number()
    .refine((v) => Math.abs(v) >= 0.01, "Informe um valor diferente de zero"),
  scheduledDate: optionalDateField,
  notes: z.string().trim().max(300).nullable().optional(),
});

const createSavingsTransferSchema = z
  .object({
    pillar: z.literal("SAVINGS"),
    mode: z.literal("TRANSFER"),
    sourceGoalId: z.string().min(1),
    sourceVehicleId: z.string().min(1),
    destGoalId: z.string().min(1),
    destVehicleId: z.string().min(1),
    amount: z.coerce.number().positive("O valor deve ser maior que zero"),
    scheduledDate: optionalDateField,
    notes: z.string().trim().max(300).nullable().optional(),
  })
  .refine(
    (d) =>
      d.sourceGoalId !== d.destGoalId || d.sourceVehicleId !== d.destVehicleId,
    {
      message: "Origem e destino precisam diferir na caixinha ou no produto",
    }
  );

const createPendingLaunchSchema = z.union([
  createLongTermPendingSchema,
  createSavingsDepositOrWithdrawalSchema,
  createSavingsYieldSchema,
  createSavingsTransferSchema,
]);

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const rawPillar = searchParams.get("pillar");
    const pillar =
      rawPillar === "LONG_TERM" || rawPillar === "SAVINGS"
        ? rawPillar
        : undefined;
    const rawRefresh = searchParams.get("refresh");
    const forceRefresh = rawRefresh === "1" || rawRefresh === "true";

    const data = forceRefresh
      ? await loadUserPendingLaunchesList(user.id, { pillar })
      : await loadCachedUserPendingLaunchesList(user.id, { pillar });

    if (forceRefresh) {
      invalidateUserPendingLaunchesCache(user.id);
    }

    return NextResponse.json(data);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/pending-launches error:", err);
    return NextResponse.json(
      { error: "Erro ao listar lançamentos pendentes" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    return await withIdempotency({
      userId: user.id,
      request,
      endpoint: "POST /api/pending-launches",
      handler: async () => {
        const body = await request.json();
        const parsed = createPendingLaunchSchema.safeParse(body);

        if (!parsed.success) {
          return NextResponse.json(
            { error: "Dados inválidos", details: parsed.error.flatten() },
            { status: 400 }
          );
        }

        const data = parsed.data;
        const scheduledDate = parseOptionalScheduledDate(data.scheduledDate);

        if (data.pillar === "LONG_TERM") {
          const asset = await prisma.asset.findFirst({
            where: { id: data.assetId, userId: user.id },
          });
          if (!asset) {
            return NextResponse.json(
              { error: "Ativo não encontrado" },
              { status: 404 }
            );
          }

          const isFixedIncomeBuy =
            data.type === "BUY" &&
            (asset.assetClass === "FIXED_INCOME" ||
              asset.assetClass === "EMERGENCY_RESERVE");

          const normalized = normalizeLongTermPendingAmounts({
            type: data.type,
            quantity: data.quantity,
            unitPrice: data.unitPrice,
            totalAmount: data.totalAmount,
          });

          const created = await prisma.pendingTransaction.create({
            data: {
              userId: user.id,
              assetId: asset.id,
              type: data.type,
              quantity: normalized.quantity,
              unitPrice: normalized.unitPrice,
              totalAmount: normalized.totalAmount,
              fixedIncomeRate: isFixedIncomeBuy
                ? (data.fixedIncomeRate ?? null)
                : null,
              scheduledDate,
              source: data.source,
              notes: data.notes?.trim() || null,
            },
            include: {
              asset: {
                select: {
                  id: true,
                  ticker: true,
                  assetClass: true,
                  currency: true,
                  sector: true,
                  fixedIncomeIndex: true,
                  fixedIncomeRate: true,
                },
              },
            },
          });

          invalidateUserPendingLaunchesCache(user.id);

          const item: PendingTransactionDTO = {
            id: created.id,
            pillar: "LONG_TERM",
            assetId: created.assetId,
            type: created.type as TransactionTypeKey,
            quantity: Number(created.quantity),
            unitPrice: Number(created.unitPrice),
            totalAmount: Number(created.totalAmount),
            fixedIncomeRate:
              created.fixedIncomeRate !== null
                ? Number(created.fixedIncomeRate)
                : null,
            scheduledDate: created.scheduledDate
              ? created.scheduledDate.toISOString().slice(0, 10)
              : null,
            source: created.source as PendingLaunchSourceKey,
            notes: created.notes,
            createdAt: created.createdAt.toISOString(),
            updatedAt: created.updatedAt.toISOString(),
            asset: {
              id: created.asset.id,
              ticker: created.asset.ticker,
              assetClass: created.asset.assetClass as AssetClassKey,
              currency: created.asset.currency as CurrencyCode,
              sector: created.asset.sector,
              fixedIncomeIndex:
                (created.asset.fixedIncomeIndex as FixedIncomeIndexKey | null) ??
                null,
              fixedIncomeRate:
                created.asset.fixedIncomeRate !== null
                  ? Number(created.asset.fixedIncomeRate)
                  : null,
            },
            liveQuotePrice: null,
            liveQuoteUpdatedAt: null,
          };

          return NextResponse.json({ item }, { status: 201 });
        }

        // Savings pillar
        if (data.mode === "TRANSFER") {
          const uniqueGoalIds = [
            ...new Set([data.sourceGoalId, data.destGoalId]),
          ];
          const uniqueVehicleIds = [
            ...new Set([data.sourceVehicleId, data.destVehicleId]),
          ];

          const [goals, vehicles] = await Promise.all([
            prisma.savingsGoal.findMany({
              where: { userId: user.id, id: { in: uniqueGoalIds } },
              select: { id: true },
            }),
            prisma.savingsVehicle.findMany({
              where: { userId: user.id, id: { in: uniqueVehicleIds } },
              select: { id: true },
            }),
          ]);

          if (goals.length !== uniqueGoalIds.length) {
            return NextResponse.json(
              { error: "Caixinha de origem ou destino não encontrada" },
              { status: 404 }
            );
          }
          if (vehicles.length !== uniqueVehicleIds.length) {
            return NextResponse.json(
              { error: "Produto de origem ou destino não encontrado" },
              { status: 404 }
            );
          }

          const created = await prisma.pendingSavingsMovement.create({
            data: {
              userId: user.id,
              mode: "TRANSFER",
              goalId: data.sourceGoalId,
              vehicleId: data.sourceVehicleId,
              destGoalId: data.destGoalId,
              destVehicleId: data.destVehicleId,
              amount: roundMoney(data.amount),
              scheduledDate,
              notes: data.notes?.trim() || null,
            },
            include: {
              goal: { select: { id: true, name: true } },
              vehicle: { select: { id: true, name: true } },
              destGoal: { select: { id: true, name: true } },
              destVehicle: { select: { id: true, name: true } },
            },
          });

          invalidateUserPendingLaunchesCache(user.id);

          const item: PendingSavingsMovementDTO = {
            id: created.id,
            pillar: "SAVINGS",
            mode: created.mode as PendingSavingsModeKey,
            goalId: created.goalId,
            goalName: created.goal.name,
            vehicleId: created.vehicleId,
            vehicleName: created.vehicle.name,
            destGoalId: created.destGoalId,
            destGoalName: created.destGoal?.name ?? null,
            destVehicleId: created.destVehicleId,
            destVehicleName: created.destVehicle?.name ?? null,
            amount: Number(created.amount),
            scheduledDate: created.scheduledDate
              ? created.scheduledDate.toISOString().slice(0, 10)
              : null,
            notes: created.notes,
            createdAt: created.createdAt.toISOString(),
            updatedAt: created.updatedAt.toISOString(),
          };

          return NextResponse.json({ item }, { status: 201 });
        }

        // DEPOSIT | WITHDRAWAL | YIELD_ADJUSTMENT
        const [goal, vehicle] = await Promise.all([
          prisma.savingsGoal.findFirst({
            where: { id: data.goalId, userId: user.id },
            select: { id: true },
          }),
          prisma.savingsVehicle.findFirst({
            where: { id: data.vehicleId, userId: user.id },
            select: { id: true },
          }),
        ]);

        if (!goal) {
          return NextResponse.json(
            { error: "Caixinha não encontrada" },
            { status: 404 }
          );
        }
        if (!vehicle) {
          return NextResponse.json(
            { error: "Produto não encontrado" },
            { status: 404 }
          );
        }

        const amount =
          data.mode === "YIELD_ADJUSTMENT"
            ? roundMoney(data.signedAmount)
            : roundMoney(data.amount);

        const created = await prisma.pendingSavingsMovement.create({
          data: {
            userId: user.id,
            mode: data.mode,
            goalId: data.goalId,
            vehicleId: data.vehicleId,
            amount,
            scheduledDate,
            notes: data.notes?.trim() || null,
          },
          include: {
            goal: { select: { id: true, name: true } },
            vehicle: { select: { id: true, name: true } },
            destGoal: { select: { id: true, name: true } },
            destVehicle: { select: { id: true, name: true } },
          },
        });

        invalidateUserPendingLaunchesCache(user.id);

        const item: PendingSavingsMovementDTO = {
          id: created.id,
          pillar: "SAVINGS",
          mode: created.mode as PendingSavingsModeKey,
          goalId: created.goalId,
          goalName: created.goal.name,
          vehicleId: created.vehicleId,
          vehicleName: created.vehicle.name,
          destGoalId: created.destGoalId,
          destGoalName: created.destGoal?.name ?? null,
          destVehicleId: created.destVehicleId,
          destVehicleName: created.destVehicle?.name ?? null,
          amount: Number(created.amount),
          scheduledDate: created.scheduledDate
            ? created.scheduledDate.toISOString().slice(0, 10)
            : null,
          notes: created.notes,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        };

        return NextResponse.json({ item }, { status: 201 });
      },
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("POST /api/pending-launches error:", err);
    return NextResponse.json(
      { error: "Erro ao agendar lançamento" },
      { status: 500 }
    );
  }
}
