import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { invalidateUserFinancialCaches } from "@/lib/server-cache";

const dividendGoalSchema = z.object({
  dividendMonthlyGoalBRL: z
    .number()
    .finite("Informe um valor numérico válido.")
    .positive("A meta mensal deve ser maior que zero.")
    .max(10_000_000, "A meta mensal excede o limite permitido.")
    .nullable(),
});

function revalidateDividendRoutes(): void {
  if (process.env.NODE_ENV === "test") return;
  try {
    revalidatePath("/proventos");
    revalidatePath("/");
  } catch {
    // Ignore outside Next.js request lifecycle
  }
}

export async function GET() {
  try {
    const user = await requireUser();
    const dividendMonthlyGoalBRL =
      user.dividendMonthlyGoalBRL !== null &&
      user.dividendMonthlyGoalBRL !== undefined
        ? Number(user.dividendMonthlyGoalBRL)
        : null;
    return NextResponse.json({ dividendMonthlyGoalBRL });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/preferences/dividend-goal error:", err);
    return NextResponse.json(
      { error: "Erro ao carregar meta mensal de proventos." },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser();

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "JSON inválido na requisição." },
        { status: 400 }
      );
    }

    const parsed = dividendGoalSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return NextResponse.json(
        { error: firstIssue || "Meta mensal de proventos inválida." },
        { status: 400 }
      );
    }

    const nextGoal =
      parsed.data.dividendMonthlyGoalBRL !== null
        ? Math.round((parsed.data.dividendMonthlyGoalBRL + Number.EPSILON) * 100) /
          100
        : null;

    await prisma.user.update({
      where: { id: user.id },
      data: {
        dividendMonthlyGoalBRL: nextGoal,
      },
      select: { id: true },
    });

    invalidateUserFinancialCaches(user.id);
    revalidateDividendRoutes();

    return NextResponse.json({ dividendMonthlyGoalBRL: nextGoal });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("PUT /api/preferences/dividend-goal error:", err);
    return NextResponse.json(
      { error: "Erro ao salvar meta mensal de proventos." },
      { status: 500 }
    );
  }
}
