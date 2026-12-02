import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { getSessionUndoRedoStack } from "@/lib/audit-service";

const querySchema = z
  .object({
    sinceCreatedAt: z
      .string()
      .datetime({ offset: true })
      .optional(),
    sinceId: z.string().trim().min(1).max(128).optional(),
  })
  .refine(
    (data) => !data.sinceId || Boolean(data.sinceCreatedAt),
    {
      message: "sinceCreatedAt é obrigatório quando sinceId é informado",
      path: ["sinceCreatedAt"],
    }
  );

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);

    const rawSinceCreatedAt = searchParams.get("sinceCreatedAt");
    const rawSinceId = searchParams.get("sinceId");

    const parsed = querySchema.safeParse({
      sinceCreatedAt:
        rawSinceCreatedAt && rawSinceCreatedAt.length > 0
          ? rawSinceCreatedAt
          : undefined,
      sinceId:
        rawSinceId && rawSinceId.length > 0 ? rawSinceId : undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Parâmetros inválidos para a pilha de desfazer/refazer",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const result = await getSessionUndoRedoStack(user.id, {
      sinceCreatedAt: parsed.data.sinceCreatedAt,
      sinceId: parsed.data.sinceId ?? null,
    });

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/events/undo-stack error:", err);
    return NextResponse.json(
      { error: "Erro ao carregar pilha de desfazer/refazer" },
      { status: 500 }
    );
  }
}
