import { NextResponse } from "next/server";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  loadCachedUserDividends,
  loadUserDividends,
} from "@/lib/dividends-loader";
import { invalidateUserDividendsCache } from "@/lib/server-cache";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const forceRefresh =
      searchParams.get("refresh") === "1" ||
      searchParams.get("refresh") === "true";

    const result = forceRefresh
      ? await loadUserDividends(user.id, { forceRefresh: true })
      : await loadCachedUserDividends(user.id);
    if (forceRefresh) {
      invalidateUserDividendsCache(user.id);
    }
    return NextResponse.json(result);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/dividends error:", err);
    return NextResponse.json(
      { error: "Erro ao carregar proventos da carteira." },
      { status: 500 }
    );
  }
}
