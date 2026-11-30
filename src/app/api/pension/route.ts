import { NextResponse } from "next/server";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { loadUserPension } from "@/lib/pension-loader";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const refreshParam = searchParams.get("refresh");
    const forceRefresh = refreshParam === "1" || refreshParam === "true";

    const result = await loadUserPension(user.id, { forceRefresh });
    return NextResponse.json(result);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/pension error:", err);
    return NextResponse.json(
      { error: "Erro ao carregar dados de previdência" },
      { status: 500 }
    );
  }
}
