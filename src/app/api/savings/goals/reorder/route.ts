import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { resolvePartitionedReorderUpdates } from "@/lib/domain/reorder";
import { prisma } from "@/lib/prisma";
import { invalidateUserSavingsCaches } from "@/lib/server-cache";

const reorderSavingsGoalsSchema = z.object({
  orderedIds: z
    .array(z.string().min(1))
    .min(1, "Informe ao menos uma caixinha para reordenar")
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "IDs duplicados não são permitidos",
    }),
});

/**
 * Persists display order (`sortOrder`) for the authenticated user's active SavingsGoals.
 * Intentionally does NOT create AuditEvent rows to avoid flooding /eventos with visual-only edits.
 */
export async function PUT(request: Request) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const parsed = reorderSavingsGoalsSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const activeGoals = await prisma.savingsGoal.findMany({
      where: { userId: user.id, isClosed: false },
      orderBy: [
        { sortOrder: "asc" },
        { isEmergencyReserve: "desc" },
        { name: "asc" },
      ],
      select: { id: true, sortOrder: true },
    });

    const resolved = resolvePartitionedReorderUpdates({
      targetExisting: activeGoals,
      orderedIds: parsed.data.orderedIds,
    });

    if (!resolved.ok) {
      return NextResponse.json(
        { error: resolved.message },
        { status: resolved.code === "DUPLICATE_IDS" ? 400 : 404 }
      );
    }

    if (resolved.updates.length > 0) {
      await prisma.$transaction(async (tx) => {
        await Promise.all(
          resolved.updates.map((item) =>
            tx.savingsGoal.updateMany({
              where: { id: item.id, userId: user.id, isClosed: false },
              data: { sortOrder: item.sortOrder },
            })
          )
        );
      });
    }

    invalidateUserSavingsCaches(user.id);
    return NextResponse.json({
      ok: true,
      orderedIds: resolved.orderedTargetIds,
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("PUT /api/savings/goals/reorder error:", err);
    return NextResponse.json(
      { error: "Erro ao salvar a ordem das caixinhas" },
      { status: 500 }
    );
  }
}
