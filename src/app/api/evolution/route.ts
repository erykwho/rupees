import { NextResponse } from "next/server";
import { authErrorResponse, requireUser } from "@/lib/auth";
import {
  loadCachedUserEvolution,
  loadUserEvolution,
} from "@/lib/evolution-loader";
import { invalidateUserEvolutionCache } from "@/lib/server-cache";

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const refreshParam = searchParams.get("refresh");
    const forceRefresh = refreshParam === "1" || refreshParam === "true";
    const includePension = searchParams.get("includePension") === "1";

    const data = forceRefresh
      ? await loadUserEvolution(user.id, { forceRefresh: true, includePension })
      : await loadCachedUserEvolution(user.id, { includePension });
    if (forceRefresh) {
      invalidateUserEvolutionCache(user.id);
    }
    return NextResponse.json(data);
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("GET /api/evolution error:", err);
    return NextResponse.json(
      { error: "Erro ao carregar evolução patrimonial" },
      { status: 500 }
    );
  }
}
