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
import { prisma } from "@/lib/prisma";
import { invalidateUserPendingLaunchesCache } from "@/lib/server-cache";

const optionalDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use YYYY-MM-DD)")
  .or(z.literal(""))
  .nullable()
  .optional();

const updateLongTermSchema = z.object({
  pillar: z.literal("LONG_TERM"),
  assetId: z.string().min(1).optional(),
  type: z.enum(["BUY", "SELL", "BALANCE_ADJUSTMENT"]).optional(),
  quantity: z.coerce
    .number()
    .refine((v) => v !== 0, "Quantidade não pode ser zero")
    .optional(),
  unitPrice: z.coerce.number().min(0).optional(),
  totalAmount: z.coerce.number().optional(),
  fixedIncomeRate: z.coerce.number().min(0).max(1000).nullable().optional(),
  scheduledDate: optionalDateField,
  notes: z.string().trim().max(300).nullable().optional(),
});

const updateSavingsSchema = z.object({
  pillar: z.literal("SAVINGS"),
  mode: z
    .enum(["DEPOSIT", "WITHDRAWAL", "TRANSFER", "YIELD_ADJUSTMENT"])
    .optional(),
  goalId: z.string().min(1).optional(),
  vehicleId: z.string().min(1).optional(),
  destGoalId: z.string().min(1).nullable().optional(),
  destVehicleId: z.string().min(1).nullable().optional(),
  amount: z.coerce
    .number()
    .refine((v) => Math.abs(v) >= 0.01, "Informe um valor diferente de zero")
    .optional(),
  scheduledDate: optionalDateField,
  notes: z.string().trim().max(300).nullable().optional(),
});

const updatePendingLaunchSchema = z.discriminatedUnion("pillar", [
  updateLongTermSchema,
  updateSavingsSchema,
]);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updatePendingLaunchSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    if (data.pillar === "LONG_TERM") {
      const existing = await prisma.pendingTransaction.findFirst({
        where: { id, userId: user.id },
        include: {
          asset: {
            select: { id: true, assetClass: true },
          },
        },
      });
      if (!existing) {
        return NextResponse.json(
          { error: "Pendência não encontrada" },
          { status: 404 }
        );
      }

      let nextAssetClass = existing.asset.assetClass;
      if (data.assetId && data.assetId !== existing.assetId) {
        const targetAsset = await prisma.asset.findFirst({
          where: { id: data.assetId, userId: user.id },
          select: { id: true, assetClass: true },
        });
        if (!targetAsset) {
          return NextResponse.json(
            { error: "Ativo não encontrado" },
            { status: 404 }
          );
        }
        nextAssetClass = targetAsset.assetClass;
      }

      const nextType = data.type ?? existing.type;
      const isAdjustment = nextType === "BALANCE_ADJUSTMENT";
      const nextQty =
        data.quantity !== undefined ? data.quantity : Number(existing.quantity);

      let nextUnit =
        data.unitPrice !== undefined
          ? data.unitPrice
          : Number(existing.unitPrice);
      let nextTotal =
        data.totalAmount !== undefined
          ? data.totalAmount
          : Number(existing.totalAmount);

      if (
        !isAdjustment &&
        data.totalAmount !== undefined &&
        data.unitPrice === undefined &&
        Math.abs(nextQty) > 0
      ) {
        nextUnit = Math.abs(nextTotal / nextQty);
      } else if (
        !isAdjustment &&
        data.unitPrice !== undefined &&
        data.totalAmount === undefined
      ) {
        nextTotal = Math.abs(nextQty) * nextUnit;
      }

      const normalized = normalizeLongTermPendingAmounts({
        type: nextType,
        quantity: nextQty,
        unitPrice: nextUnit,
        totalAmount: nextTotal,
      });

      const isFixedIncomeBuy =
        nextType === "BUY" &&
        (nextAssetClass === "FIXED_INCOME" ||
          nextAssetClass === "EMERGENCY_RESERVE");

      const updated = await prisma.pendingTransaction.update({
        where: { id: existing.id },
        data: {
          assetId: data.assetId ?? existing.assetId,
          type: nextType,
          quantity: normalized.quantity,
          unitPrice: normalized.unitPrice,
          totalAmount: normalized.totalAmount,
          fixedIncomeRate: isFixedIncomeBuy
            ? data.fixedIncomeRate !== undefined
              ? data.fixedIncomeRate
              : existing.fixedIncomeRate
            : null,
          ...(data.scheduledDate !== undefined
            ? { scheduledDate: parseOptionalScheduledDate(data.scheduledDate) }
            : {}),
          ...(data.notes !== undefined
            ? { notes: data.notes?.trim() || null }
            : {}),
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
        id: updated.id,
        pillar: "LONG_TERM",
        assetId: updated.assetId,
        type: updated.type as TransactionTypeKey,
        quantity: Number(updated.quantity),
        unitPrice: Number(updated.unitPrice),
        totalAmount: Number(updated.totalAmount),
        fixedIncomeRate:
          updated.fixedIncomeRate !== null
            ? Number(updated.fixedIncomeRate)
            : null,
        scheduledDate: updated.scheduledDate
          ? updated.scheduledDate.toISOString().slice(0, 10)
          : null,
        source: updated.source as PendingLaunchSourceKey,
        notes: updated.notes,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
        asset: {
          id: updated.asset.id,
          ticker: updated.asset.ticker,
          assetClass: updated.asset.assetClass as AssetClassKey,
          currency: updated.asset.currency as CurrencyCode,
          sector: updated.asset.sector,
          fixedIncomeIndex:
            (updated.asset.fixedIncomeIndex as FixedIncomeIndexKey | null) ??
            null,
          fixedIncomeRate:
            updated.asset.fixedIncomeRate !== null
              ? Number(updated.asset.fixedIncomeRate)
              : null,
        },
        liveQuotePrice: null,
        liveQuoteUpdatedAt: null,
      };

      return NextResponse.json({ item });
    }

    // Savings pillar update
    const existing = await prisma.pendingSavingsMovement.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Pendência não encontrada" },
        { status: 404 }
      );
    }

    const nextMode = data.mode ?? existing.mode;
    const nextGoalId = data.goalId ?? existing.goalId;
    const nextVehicleId = data.vehicleId ?? existing.vehicleId;
    const nextDestGoalId =
      nextMode === "TRANSFER"
        ? (data.destGoalId !== undefined
            ? data.destGoalId
            : existing.destGoalId)
        : null;
    const nextDestVehicleId =
      nextMode === "TRANSFER"
        ? (data.destVehicleId !== undefined
            ? data.destVehicleId
            : existing.destVehicleId)
        : null;

    if (nextMode === "TRANSFER") {
      if (!nextDestGoalId || !nextDestVehicleId) {
        return NextResponse.json(
          { error: "Informe caixinha e produto de destino para transferência" },
          { status: 400 }
        );
      }
      if (
        nextGoalId === nextDestGoalId &&
        nextVehicleId === nextDestVehicleId
      ) {
        return NextResponse.json(
          {
            error:
              "Origem e destino precisam diferir na caixinha ou no produto",
          },
          { status: 400 }
        );
      }
    }

    const goalIdsToVerify = [
      ...new Set(
        [nextGoalId, nextDestGoalId].filter((v): v is string => Boolean(v))
      ),
    ];
    const vehicleIdsToVerify = [
      ...new Set(
        [nextVehicleId, nextDestVehicleId].filter((v): v is string =>
          Boolean(v)
        )
      ),
    ];

    const [goals, vehicles] = await Promise.all([
      prisma.savingsGoal.findMany({
        where: { userId: user.id, id: { in: goalIdsToVerify } },
        select: { id: true },
      }),
      prisma.savingsVehicle.findMany({
        where: { userId: user.id, id: { in: vehicleIdsToVerify } },
        select: { id: true },
      }),
    ]);

    if (goals.length !== goalIdsToVerify.length) {
      return NextResponse.json(
        { error: "Caixinha não encontrada" },
        { status: 404 }
      );
    }
    if (vehicles.length !== vehicleIdsToVerify.length) {
      return NextResponse.json(
        { error: "Produto não encontrado" },
        { status: 404 }
      );
    }

    let nextAmount =
      data.amount !== undefined
        ? roundMoney(data.amount)
        : Number(existing.amount);
    if (nextMode !== "YIELD_ADJUSTMENT") {
      nextAmount = Math.abs(nextAmount);
    }

    const updated = await prisma.pendingSavingsMovement.update({
      where: { id: existing.id },
      data: {
        mode: nextMode,
        goalId: nextGoalId,
        vehicleId: nextVehicleId,
        destGoalId: nextDestGoalId,
        destVehicleId: nextDestVehicleId,
        amount: nextAmount,
        ...(data.scheduledDate !== undefined
          ? { scheduledDate: parseOptionalScheduledDate(data.scheduledDate) }
          : {}),
        ...(data.notes !== undefined
          ? { notes: data.notes?.trim() || null }
          : {}),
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
      id: updated.id,
      pillar: "SAVINGS",
      mode: updated.mode as PendingSavingsModeKey,
      goalId: updated.goalId,
      goalName: updated.goal.name,
      vehicleId: updated.vehicleId,
      vehicleName: updated.vehicle.name,
      destGoalId: updated.destGoalId,
      destGoalName: updated.destGoal?.name ?? null,
      destVehicleId: updated.destVehicleId,
      destVehicleName: updated.destVehicle?.name ?? null,
      amount: Number(updated.amount),
      scheduledDate: updated.scheduledDate
        ? updated.scheduledDate.toISOString().slice(0, 10)
        : null,
      notes: updated.notes,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };

    return NextResponse.json({ item });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("PATCH /api/pending-launches/[id] error:", err);
    return NextResponse.json(
      { error: "Erro ao atualizar pendência" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const pillar = searchParams.get("pillar");

    if (pillar !== "LONG_TERM" && pillar !== "SAVINGS") {
      return NextResponse.json(
        { error: "Informe o pilar da pendência (LONG_TERM ou SAVINGS)" },
        { status: 400 }
      );
    }

    if (pillar === "LONG_TERM") {
      const deleted = await prisma.pendingTransaction.deleteMany({
        where: { id, userId: user.id },
      });
      if (deleted.count === 0) {
        return NextResponse.json(
          { error: "Pendência não encontrada" },
          { status: 404 }
        );
      }
    } else {
      const deleted = await prisma.pendingSavingsMovement.deleteMany({
        where: { id, userId: user.id },
      });
      if (deleted.count === 0) {
        return NextResponse.json(
          { error: "Pendência não encontrada" },
          { status: 404 }
        );
      }
    }

    invalidateUserPendingLaunchesCache(user.id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("DELETE /api/pending-launches/[id] error:", err);
    return NextResponse.json(
      { error: "Erro ao remover pendência" },
      { status: 500 }
    );
  }
}
