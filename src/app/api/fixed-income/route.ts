import { NextResponse } from "next/server";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  loadCachedUserFixedIncome,
  loadUserFixedIncome,
} from "@/lib/fixed-income-loader";
import { invalidateUserFinancialCaches } from "@/lib/server-cache";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const refreshParam = searchParams.get("refresh");
    const forceRefresh = refreshParam === "true" || refreshParam === "1";

    const data = forceRefresh
      ? await loadUserFixedIncome(user.id, { forceRefreshBenchmarks: true })
      : await loadCachedUserFixedIncome(user.id);
    if (forceRefresh) {
      // Fresh BCB benchmarks affect fixed income and evolution projections.
      invalidateUserFinancialCaches(user.id);
    }

    return NextResponse.json(data);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/fixed-income error:", err);
    return NextResponse.json(
      { error: "Erro ao carregar projeção de renda fixa" },
      { status: 500 }
    );
  }
}
