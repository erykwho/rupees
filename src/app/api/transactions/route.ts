import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  buildTransactionEntityLabel,
  ensureAuditBackfill,
  recordAuditEvent,
  toTransactionSnapshot,
} from "@/lib/audit-service";
import { withIdempotency } from "@/lib/idempotency";
import { invalidateUserFinancialCaches } from "@/lib/server-cache";

const createTransactionSchema = z.object({
  assetId: z.string().min(1),
  date: z.string().min(1),
  type: z.enum(["BUY", "SELL", "BALANCE_ADJUSTMENT"]).default("BUY"),
  quantity: z.coerce.number().refine((v) => v !== 0, "Quantidade não pode ser zero"),
  unitPrice: z.coerce.number().min(0).optional(),
  totalAmount: z.coerce.number().optional(),
  fixedIncomeRate: z.coerce.number().min(0).max(1000).nullable().optional(),
  notes: z.string().max(300).nullable().optional(),
});

function parseTransactionCursor(
  raw: string | null
): { date: Date; createdAt: Date; id: string } | null {
  if (!raw) return null;
  const parts = raw.split("_");
  if (parts.length < 3) return null;
  const [dateIso, createdAtIso, ...idParts] = parts;
  const id = idParts.join("_");
  const date = new Date(dateIso);
  const createdAt = new Date(createdAtIso);
  if (
    !id ||
    Number.isNaN(date.getTime()) ||
    Number.isNaN(createdAt.getTime())
  ) {
    return null;
  }
  return { date, createdAt, id };
}

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const assetId = searchParams.get("assetId") || undefined;
    const rawType = searchParams.get("type") || undefined;
    const typeFilter =
      rawType === "BUY" || rawType === "SELL" || rawType === "BALANCE_ADJUSTMENT"
        ? rawType
        : undefined;
    const q = searchParams.get("q")?.trim() || undefined;
    const rawLimit = searchParams.get("limit");
    const parsedLimit = rawLimit ? Number(rawLimit) : undefined;
    const limit =
      parsedLimit !== undefined &&
      Number.isInteger(parsedLimit) &&
      parsedLimit >= 1 &&
      parsedLimit <= 200
        ? parsedLimit
        : undefined;
    const cursor = parseTransactionCursor(searchParams.get("cursor"));

    const where: Prisma.TransactionWhereInput = {
      userId: user.id,
      ...(assetId ? { assetId } : {}),
      ...(typeFilter ? { type: typeFilter } : {}),
      ...(q
        ? {
            OR: [
              { asset: { ticker: { contains: q, mode: "insensitive" } } },
              { notes: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(cursor
        ? {
            AND: [
              {
                OR: [
                  { date: { lt: cursor.date } },
                  {
                    date: cursor.date,
                    createdAt: { lt: cursor.createdAt },
                  },
                  {
                    date: cursor.date,
                    createdAt: cursor.createdAt,
                    id: { lt: cursor.id },
                  },
                ],
              },
            ],
          }
        : {}),
    };

    const transactions = await prisma.transaction.findMany({
      where,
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
      orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      ...(limit !== undefined ? { take: limit + 1 } : {}),
    });

    const hasMore =
      limit !== undefined ? transactions.length > limit : false;
    const pageRows =
      limit !== undefined && hasMore
        ? transactions.slice(0, limit)
        : transactions;
    const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
    const nextCursor =
      hasMore && lastRow
        ? `${lastRow.date.toISOString()}_${lastRow.createdAt.toISOString()}_${lastRow.id}`
        : null;

    return NextResponse.json({
      transactions: pageRows.map((t) => ({
        id: t.id,
        assetId: t.assetId,
        date: t.date.toISOString(),
        type: t.type,
        quantity: Number(t.quantity),
        unitPrice: Number(t.unitPrice),
        totalAmount: Number(t.totalAmount),
        fixedIncomeRate:
          t.fixedIncomeRate !== null ? Number(t.fixedIncomeRate) : null,
        notes: t.notes,
        asset: {
          ...t.asset,
          fixedIncomeRate:
            t.asset.fixedIncomeRate !== null
              ? Number(t.asset.fixedIncomeRate)
              : null,
        },
      })),
      ...(limit !== undefined ? { hasMore, nextCursor } : {}),
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    return NextResponse.json(
      { error: "Erro ao listar lançamentos" },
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
      endpoint: "POST /api/transactions",
      handler: async () => {
        const body = await request.json();
    const parsed = createTransactionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const asset = await prisma.asset.findFirst({
      where: { id: parsed.data.assetId, userId: user.id },
    });
    if (!asset) {
      return NextResponse.json({ error: "Ativo não encontrado" }, { status: 404 });
    }

    const isAdjustment = parsed.data.type === "BALANCE_ADJUSTMENT";
    const isFixedIncomeBuy =
      parsed.data.type === "BUY" &&
      (asset.assetClass === "FIXED_INCOME" ||
        asset.assetClass === "EMERGENCY_RESERVE");
    const quantity = isAdjustment
      ? parsed.data.quantity
      : Math.abs(parsed.data.quantity);

    let totalAmount =
      parsed.data.totalAmount !== undefined
        ? isAdjustment
          ? parsed.data.totalAmount
          : Math.abs(parsed.data.totalAmount)
        : 0;
    let unitPrice = parsed.data.unitPrice ?? 0;

    if (totalAmount === 0 && unitPrice > 0) {
      totalAmount = quantity * unitPrice;
    } else if (unitPrice === 0 && Math.abs(quantity) > 0) {
      unitPrice = Math.abs(totalAmount / quantity);
    }

    const parsedDate = new Date(
      parsed.data.date.includes("T")
        ? parsed.data.date
        : `${parsed.data.date}T12:00:00.000Z`
    );

    await ensureAuditBackfill(user.id);

    const tx = await prisma.$transaction(async (db) => {
      const created = await db.transaction.create({
        data: {
          userId: user.id,
          assetId: asset.id,
          date: parsedDate,
          type: parsed.data.type,
          quantity,
          unitPrice: isAdjustment ? 1 : unitPrice,
          totalAmount,
          fixedIncomeRate: isFixedIncomeBuy
            ? (parsed.data.fixedIncomeRate ?? null)
            : null,
          notes: parsed.data.notes ?? null,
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
    return NextResponse.json(
      {
        transaction: {
          id: tx.id,
          assetId: tx.assetId,
          date: tx.date.toISOString(),
          type: tx.type,
          quantity: Number(tx.quantity),
          unitPrice: Number(tx.unitPrice),
          totalAmount: Number(tx.totalAmount),
          fixedIncomeRate:
            tx.fixedIncomeRate !== null ? Number(tx.fixedIncomeRate) : null,
          notes: tx.notes,
          asset: {
            ...tx.asset,
            fixedIncomeRate:
              tx.asset.fixedIncomeRate !== null
                ? Number(tx.asset.fixedIncomeRate)
                : null,
          },
        },
      },
      { status: 201 }
    );
      },
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("POST /api/transactions error:", err);
    return NextResponse.json(
      { error: "Erro ao registrar lançamento" },
      { status: 500 }
    );
  }
}
