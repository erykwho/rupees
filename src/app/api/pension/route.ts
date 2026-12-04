import { NextResponse } from "next/server";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { loadCachedUserPension, loadUserPension } from "@/lib/pension-loader";
import { invalidateUserPensionCaches } from "@/lib/server-cache";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const refreshParam = searchParams.get("refresh");
    const forceRefresh = refreshParam === "1" || refreshParam === "true";

    const result = forceRefresh
      ? await loadUserPension(user.id, { forceRefresh: true })
      : await loadCachedUserPension(user.id);
    if (forceRefresh) {
      invalidateUserPensionCaches(user.id);
    }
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
