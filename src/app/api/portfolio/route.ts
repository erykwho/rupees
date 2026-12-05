import { NextResponse } from "next/server";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  loadCachedUserPortfolio,
  loadUserPortfolio,
} from "@/lib/portfolio-loader";
import { invalidateUserFinancialCaches } from "@/lib/server-cache";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const refreshParam = searchParams.get("refresh");
    const forceRefreshQuotes = refreshParam === "1" || refreshParam === "true";

    const data = forceRefreshQuotes
      ? await loadUserPortfolio(user.id, { forceRefreshQuotes: true })
      : await loadCachedUserPortfolio(user.id);
    if (forceRefreshQuotes) {
      // Fresh quotes make every cached long-term snapshot stale; the client
      // renders this response directly instead of issuing router.refresh().
      invalidateUserFinancialCaches(user.id);
    }
    return NextResponse.json(data);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/portfolio error:", err);
    return NextResponse.json(
      { error: "Erro ao carregar carteira" },
      { status: 500 }
    );
  }
}
