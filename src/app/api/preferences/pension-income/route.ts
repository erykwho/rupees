import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { invalidateUserPensionCaches } from "@/lib/server-cache";

const pensionIncomeSchema = z.object({
  annualTaxableIncomeBRL: z.coerce
    .number()
    .finite()
    .positive("A renda bruta tributável anual deve ser maior que zero")
    .max(100_000_000, "Valor muito alto")
    .nullable(),
});

export async function PUT(request: Request) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const parsed = pensionIncomeSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        pensionAnnualTaxableIncomeBRL: parsed.data.annualTaxableIncomeBRL,
      },
      select: { pensionAnnualTaxableIncomeBRL: true },
    });

    invalidateUserPensionCaches(user.id);
    try {
      revalidatePath("/previdencia");
      revalidatePath("/");
    } catch {
      // Ignore outside Next.js server context
    }

    return NextResponse.json({
      annualTaxableIncomeBRL:
        updated.pensionAnnualTaxableIncomeBRL !== null
          ? Number(updated.pensionAnnualTaxableIncomeBRL)
          : null,
    });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("PUT /api/preferences/pension-income error:", err);
    return NextResponse.json(
      { error: "Erro ao salvar renda anual tributável" },
      { status: 500 }
    );
  }
}
