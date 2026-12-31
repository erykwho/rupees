import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  normalizeLongTermPendingAmounts,
  parseOptionalScheduledDate,
  type PendingLaunchSourceKey,
  type PendingTransactionDTO,
} from "@/lib/domain/pending-launches";
import type {
  AssetClassKey,
  CurrencyCode,
  FixedIncomeIndexKey,
  TransactionTypeKey,
} from "@/lib/domain/types";
import { withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { invalidateUserPendingLaunchesCache } from "@/lib/server-cache";

const batchItemSchema = z.object({
  assetId: z.string().min(1),
  type: z.enum(["BUY", "SELL", "BALANCE_ADJUSTMENT"]).default("BUY"),
  quantity: z.coerce
    .number()
    .refine((v) => v !== 0, "Quantidade não pode ser zero"),
  unitPrice: z.coerce.number().min(0).optional(),
  totalAmount: z.coerce.number().optional(),
  fixedIncomeRate: z.coerce.number().min(0).max(1000).nullable().optional(),
  scheduledDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use YYYY-MM-DD)")
    .or(z.literal(""))
    .nullable()
    .optional(),
  source: z
    .enum(["MANUAL", "CONTRIBUTION_PLAN", "TAX_AWARE"])
    .default("CONTRIBUTION_PLAN"),
  notes: z.string().trim().max(300).nullable().optional(),
});

const batchCreateSchema = z.object({
  items: z
    .array(batchItemSchema)
    .min(1, "Informe pelo menos um lançamento para agendar")
    .max(20, "Máximo de 20 lançamentos por agendamento em lote"),
});

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    return await withIdempotency({
      userId: user.id,
      request,
      endpoint: "POST /api/pending-launches/batch",
      handler: async () => {
        const body = await request.json();
        const parsed = batchCreateSchema.safeParse(body);

        if (!parsed.success) {
          return NextResponse.json(
            { error: "Dados inválidos", details: parsed.error.flatten() },
            { status: 400 }
          );
        }

        const uniqueAssetIds = [
          ...new Set(parsed.data.items.map((item) => item.assetId)),
        ];
        const ownedAssets = await prisma.asset.findMany({
          where: { userId: user.id, id: { in: uniqueAssetIds } },
          select: { id: true, assetClass: true },
        });

        if (ownedAssets.length !== uniqueAssetIds.length) {
          return NextResponse.json(
            { error: "Um ou mais ativos não foram encontrados" },
            { status: 404 }
          );
        }

        const assetClassById = new Map(
          ownedAssets.map((a) => [a.id, a.assetClass])
        );

        const createdRows = await prisma.$transaction(async (tx) => {
          const results = [];
          for (const item of parsed.data.items) {
            const assetClass = assetClassById.get(item.assetId);
            const isFixedIncomeBuy =
              item.type === "BUY" &&
              (assetClass === "FIXED_INCOME" ||
                assetClass === "EMERGENCY_RESERVE");
            const normalized = normalizeLongTermPendingAmounts({
              type: item.type,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              totalAmount: item.totalAmount,
            });
            const row = await tx.pendingTransaction.create({
              data: {
                userId: user.id,
                assetId: item.assetId,
                type: item.type,
                quantity: normalized.quantity,
                unitPrice: normalized.unitPrice,
                totalAmount: normalized.totalAmount,
                fixedIncomeRate: isFixedIncomeBuy
                  ? (item.fixedIncomeRate ?? null)
                  : null,
                scheduledDate: parseOptionalScheduledDate(item.scheduledDate),
                source: item.source,
                notes: item.notes?.trim() || null,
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
            results.push(row);
          }
          return results;
        });

        invalidateUserPendingLaunchesCache(user.id);

        const items: PendingTransactionDTO[] = createdRows.map((created) => ({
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
        }));

        return NextResponse.json(
          { items, count: items.length },
          { status: 201 }
        );
      },
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("POST /api/pending-launches/batch error:", err);
    return NextResponse.json(
      { error: "Erro ao agendar lançamentos em lote" },
      { status: 500 }
    );
  }
}
