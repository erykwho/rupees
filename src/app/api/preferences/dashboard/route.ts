import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  dashboardConfigInputSchema,
  normalizeDashboardConfig,
} from "@/lib/domain/dashboard-config";
import { prisma } from "@/lib/prisma";

function revalidateOverviewRoutes(): void {
  if (process.env.NODE_ENV === "test") return;
  try {
    revalidatePath("/");
    revalidatePath("/configuracoes");
  } catch {
    // Ignore outside Next.js server request lifecycle
  }
}

export async function GET() {
  try {
    const user = await requireUser();
    const config = normalizeDashboardConfig(user.dashboardConfigJson);
    return NextResponse.json({ config });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/preferences/dashboard error:", err);
    return NextResponse.json(
      { error: "Erro ao carregar preferências da Visão Geral." },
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

    const parsed = dashboardConfigInputSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return NextResponse.json(
        { error: firstIssue || "Configuração da Visão Geral inválida." },
        { status: 400 }
      );
    }

    const normalized = normalizeDashboardConfig(parsed.data);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        dashboardConfigJson: normalized as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });

    revalidateOverviewRoutes();

    return NextResponse.json({ config: normalized });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("PUT /api/preferences/dashboard error:", err);
    return NextResponse.json(
      { error: "Erro ao salvar preferências da Visão Geral." },
      { status: 500 }
    );
  }
}
