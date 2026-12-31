import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildSavingsMovementEntityLabel,
  buildTransactionEntityLabel,
  ensureAuditBackfill,
  recordAuditEvent,
  toSavingsMovementSnapshot,
  toTransactionSnapshot,
} from "@/lib/audit-service";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { normalizeLongTermPendingAmounts } from "@/lib/domain/pending-launches";
import { roundMoney } from "@/lib/domain/savings";
import { withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import {
  invalidateUserFinancialCaches,
  invalidateUserPendingLaunchesCache,
  invalidateUserSavingsCaches,
} from "@/lib/server-cache";

class PendingAlreadyProcessedError extends Error {
  constructor() {
    super("Esta pendência já foi confirmada ou removida.");
    this.name = "PendingAlreadyProcessedError";
  }
}

const dateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use YYYY-MM-DD)");

const confirmLongTermSchema = z.object({
  pillar: z.literal("LONG_TERM"),
  date: dateField,
  quantity: z.coerce
    .number()
    .refine((v) => v !== 0, "Quantidade não pode ser zero")
    .optional(),
  unitPrice: z.coerce.number().min(0).optional(),
  totalAmount: z.coerce.number().optional(),
  fixedIncomeRate: z.coerce.number().min(0).max(1000).nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

const confirmSavingsSchema = z.object({
  pillar: z.literal("SAVINGS"),
  date: dateField,
  goalId: z.string().min(1).optional(),
  vehicleId: z.string().min(1).optional(),
  destGoalId: z.string().min(1).optional(),
  destVehicleId: z.string().min(1).optional(),
  amount: z.coerce.number().positive("O valor deve ser maior que zero").optional(),
  signedAmount: z.coerce
    .number()
    .refine((v) => Math.abs(v) >= 0.01, "Informe um valor diferente de zero")
    .optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

const confirmPendingSchema = z.discriminatedUnion("pillar", [
  confirmLongTermSchema,
  confirmSavingsSchema,
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await context.params;

    return await withIdempotency({
      userId: user.id,
      request,
      endpoint: `POST /api/pending-launches/${id}/confirm`,
      handler: async () => {
        const body = await request.json();
        const parsed = confirmPendingSchema.safeParse(body);

        if (!parsed.success) {
          return NextResponse.json(
            { error: "Dados inválidos", details: parsed.error.flatten() },
            { status: 400 }
          );
        }

        const data = parsed.data;
        const executionDate = new Date(`${data.date}T12:00:00.000Z`);

        if (data.pillar === "LONG_TERM") {
          const existing = await prisma.pendingTransaction.findFirst({
            where: { id, userId: user.id },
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

          if (!existing) {
            return NextResponse.json(
              { error: "Pendência não encontrada" },
              { status: 404 }
            );
          }

          const isAdjustment = existing.type === "BALANCE_ADJUSTMENT";
          const isFixedIncomeBuy =
            existing.type === "BUY" &&
            (existing.asset.assetClass === "FIXED_INCOME" ||
              existing.asset.assetClass === "EMERGENCY_RESERVE");

          const rawQty =
            data.quantity !== undefined
              ? data.quantity
              : Number(existing.quantity);
          let rawUnit =
            data.unitPrice !== undefined
              ? data.unitPrice
              : Number(existing.unitPrice);
          let rawTotal =
            data.totalAmount !== undefined
              ? data.totalAmount
              : Number(existing.totalAmount);

          // Derive dependent value when only one side was overridden
          if (
            !isAdjustment &&
            data.unitPrice !== undefined &&
            data.totalAmount === undefined
          ) {
            rawTotal = Math.abs(rawQty) * rawUnit;
          } else if (
            !isAdjustment &&
            data.totalAmount !== undefined &&
            data.unitPrice === undefined &&
            Math.abs(rawQty) > 0
          ) {
            rawUnit = Math.abs(rawTotal / rawQty);
          } else if (
            !isAdjustment &&
            data.quantity !== undefined &&
            data.totalAmount === undefined &&
            data.unitPrice === undefined
          ) {
            rawTotal = Math.abs(rawQty) * rawUnit;
          }

          const normalized = normalizeLongTermPendingAmounts({
            type: existing.type,
            quantity: rawQty,
            unitPrice: rawUnit,
            totalAmount: rawTotal,
          });

          const nextNotes =
            data.notes !== undefined
              ? data.notes?.trim() || null
              : existing.notes;
          const nextFixedIncomeRate = isFixedIncomeBuy
            ? data.fixedIncomeRate !== undefined
              ? data.fixedIncomeRate
              : existing.fixedIncomeRate !== null
                ? Number(existing.fixedIncomeRate)
                : null
            : null;

          await ensureAuditBackfill(user.id);

          const createdTx = await prisma.$transaction(async (db) => {
            // Atomically claim the pending row so concurrent requests cannot double-confirm
            const removed = await db.pendingTransaction.deleteMany({
              where: { id: existing.id, userId: user.id },
            });
            if (removed.count !== 1) {
              throw new PendingAlreadyProcessedError();
            }

            const created = await db.transaction.create({
              data: {
                userId: user.id,
                assetId: existing.assetId,
                date: executionDate,
                type: existing.type,
                quantity: normalized.quantity,
                unitPrice: normalized.unitPrice,
                totalAmount: normalized.totalAmount,
                fixedIncomeRate: nextFixedIncomeRate,
                notes: nextNotes,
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

            const snap = toTransactionSnapshot(created);
            await recordAuditEvent(db, {
              userId: user.id,
              entityType: "TRANSACTION",
              entityId: created.id,
              entityLabel: buildTransactionEntityLabel(snap),
              action: "CREATE",
              beforeState: null,
              afterState: snap,
            });

            return created;
          });

          invalidateUserFinancialCaches(user.id);
          invalidateUserPendingLaunchesCache(user.id);

          return NextResponse.json(
            {
              confirmedPendingId: existing.id,
              transaction: {
                id: createdTx.id,
                assetId: createdTx.assetId,
                date: createdTx.date.toISOString(),
                type: createdTx.type,
                quantity: Number(createdTx.quantity),
                unitPrice: Number(createdTx.unitPrice),
                totalAmount: Number(createdTx.totalAmount),
                fixedIncomeRate:
                  createdTx.fixedIncomeRate !== null
                    ? Number(createdTx.fixedIncomeRate)
                    : null,
                notes: createdTx.notes,
                asset: {
                  ...createdTx.asset,
                  fixedIncomeRate:
                    createdTx.asset.fixedIncomeRate !== null
                      ? Number(createdTx.asset.fixedIncomeRate)
                      : null,
                },
              },
            },
            { status: 201 }
          );
        }

        // Savings pillar confirmation
        const existing = await prisma.pendingSavingsMovement.findFirst({
          where: { id, userId: user.id },
        });
        if (!existing) {
          return NextResponse.json(
            { error: "Pendência não encontrada" },
            { status: 404 }
          );
        }

        const nextGoalId = data.goalId ?? existing.goalId;
        const nextVehicleId = data.vehicleId ?? existing.vehicleId;
        const nextDestGoalId =
          existing.mode === "TRANSFER"
            ? (data.destGoalId ?? existing.destGoalId)
            : null;
        const nextDestVehicleId =
          existing.mode === "TRANSFER"
            ? (data.destVehicleId ?? existing.destVehicleId)
            : null;

        if (existing.mode === "TRANSFER") {
          if (!nextDestGoalId || !nextDestVehicleId) {
            return NextResponse.json(
              {
                error: "Informe caixinha e produto de destino para transferência",
              },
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

        const nextNotes =
          data.notes !== undefined
            ? data.notes?.trim() || null
            : existing.notes;

        if (existing.mode === "TRANSFER") {
          const amount = roundMoney(
            Math.abs(data.amount ?? Number(existing.amount))
          );
          if (amount < 0.01) {
            return NextResponse.json(
              { error: "O valor deve ser maior que zero" },
              { status: 400 }
            );
          }
          const transferGroupId = `tr_${crypto.randomUUID()}`;

          const snapshot = await prisma.$transaction(async (tx) => {
            const removed = await tx.pendingSavingsMovement.deleteMany({
              where: { id: existing.id, userId: user.id },
            });
            if (removed.count !== 1) {
              throw new PendingAlreadyProcessedError();
            }

            const outLeg = await tx.savingsMovement.create({
              data: {
                userId: user.id,
                goalId: nextGoalId,
                vehicleId: nextVehicleId,
                date: executionDate,
                type: "TRANSFER_OUT",
                signedAmount: -amount,
                transferGroupId,
                notes: nextNotes,
              },
              include: {
                goal: { select: { id: true, name: true } },
                vehicle: { select: { id: true, name: true } },
              },
            });

            const inLeg = await tx.savingsMovement.create({
              data: {
                userId: user.id,
                goalId: nextDestGoalId!,
                vehicleId: nextDestVehicleId!,
                date: executionDate,
                type: "TRANSFER_IN",
                signedAmount: amount,
                transferGroupId,
                notes: nextNotes,
              },
              include: {
                goal: { select: { id: true, name: true } },
                vehicle: { select: { id: true, name: true } },
              },
            });

            const snap = toSavingsMovementSnapshot(outLeg, inLeg);
            await recordAuditEvent(tx, {
              userId: user.id,
              entityType: "SAVINGS_MOVEMENT",
              entityId: outLeg.id,
              entityLabel: buildSavingsMovementEntityLabel(snap),
              action: "CREATE",
              beforeState: null,
              afterState: snap,
            });

            return snap;
          });

          invalidateUserSavingsCaches(user.id);
          invalidateUserPendingLaunchesCache(user.id);

          return NextResponse.json(
            { confirmedPendingId: existing.id, movement: snapshot },
            { status: 201 }
          );
        }

        // DEPOSIT | WITHDRAWAL | YIELD_ADJUSTMENT
        const singleMode = existing.mode;
        const signedAmount =
          singleMode === "DEPOSIT"
            ? roundMoney(Math.abs(data.amount ?? Number(existing.amount)))
            : singleMode === "WITHDRAWAL"
              ? -roundMoney(Math.abs(data.amount ?? Number(existing.amount)))
              : roundMoney(
                  data.signedAmount ?? data.amount ?? Number(existing.amount)
                );

        if (Math.abs(signedAmount) < 0.01) {
          return NextResponse.json(
            { error: "Informe um valor diferente de zero" },
            { status: 400 }
          );
        }

        const snapshot = await prisma.$transaction(async (tx) => {
          const removed = await tx.pendingSavingsMovement.deleteMany({
            where: { id: existing.id, userId: user.id },
          });
          if (removed.count !== 1) {
            throw new PendingAlreadyProcessedError();
          }

          const created = await tx.savingsMovement.create({
            data: {
              userId: user.id,
              goalId: nextGoalId,
              vehicleId: nextVehicleId,
              date: executionDate,
              type: singleMode,
              signedAmount,
              notes: nextNotes,
            },
            include: {
              goal: { select: { id: true, name: true } },
              vehicle: { select: { id: true, name: true } },
            },
          });

          const snap = toSavingsMovementSnapshot(created);
          await recordAuditEvent(tx, {
            userId: user.id,
            entityType: "SAVINGS_MOVEMENT",
            entityId: created.id,
            entityLabel: buildSavingsMovementEntityLabel(snap),
            action: "CREATE",
            beforeState: null,
            afterState: snap,
          });

          return snap;
        });

        invalidateUserSavingsCaches(user.id);
        invalidateUserPendingLaunchesCache(user.id);

        return NextResponse.json(
          { confirmedPendingId: existing.id, movement: snapshot },
          { status: 201 }
        );
      },
    });
  } catch (err) {
    if (err instanceof PendingAlreadyProcessedError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("POST /api/pending-launches/[id]/confirm error:", err);
    return NextResponse.json(
      { error: "Erro ao confirmar lançamento pendente" },
      { status: 500 }
    );
  }
}
