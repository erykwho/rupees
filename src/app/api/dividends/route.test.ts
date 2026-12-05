import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUserMock, loadUserDividendsMock, loadCachedUserDividendsMock } =
  vi.hoisted(() => ({
    requireUserMock: vi.fn(),
    loadUserDividendsMock: vi.fn(),
    loadCachedUserDividendsMock: vi.fn(),
  }));

vi.mock("@/lib/auth", () => ({
  requireUser: requireUserMock,
  authErrorResponse: (err: unknown) => {
    if (err instanceof Error && err.message === "UNAUTHORIZED") {
      return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
    }
    if (err instanceof Error && err.message === "APP_LOCKED") {
      return NextResponse.json(
        { error: "Aplicativo bloqueado", code: "APP_LOCKED" },
        { status: 423 }
      );
    }
    return null;
  },
}));

vi.mock("@/lib/dividends-loader", () => ({
  loadUserDividends: loadUserDividendsMock,
  loadCachedUserDividends: loadCachedUserDividendsMock,
}));

import { GET } from "@/app/api/dividends/route";

describe("API /api/dividends", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue({ id: "user-a", email: "a@example.com" });
    const result = {
      data: { asOfDate: "2026-11-29", kpis: { estimatedMonthlyNetBRL: 250 } },
      refreshedCount: 2,
    };
    loadUserDividendsMock.mockResolvedValue(result);
    loadCachedUserDividendsMock.mockResolvedValue(result);
  });

  it("returns 401 when unauthenticated", async () => {
    requireUserMock.mockRejectedValue(new Error("UNAUTHORIZED"));
    const res = await GET(new Request("http://localhost/api/dividends"));
    expect(res.status).toBe(401);
    expect(loadUserDividendsMock).not.toHaveBeenCalled();
    expect(loadCachedUserDividendsMock).not.toHaveBeenCalled();
  });

  it("returns 423 when app is locked", async () => {
    requireUserMock.mockRejectedValue(new Error("APP_LOCKED"));
    const res = await GET(new Request("http://localhost/api/dividends"));
    expect(res.status).toBe(423);
    expect(loadUserDividendsMock).not.toHaveBeenCalled();
    expect(loadCachedUserDividendsMock).not.toHaveBeenCalled();
  });

  it("reads through the per-user cache by default and bypasses it only on ?refresh", async () => {
    const normalRes = await GET(new Request("http://localhost/api/dividends"));
    expect(normalRes.status).toBe(200);
    expect(loadCachedUserDividendsMock).toHaveBeenCalledWith("user-a");
    expect(loadUserDividendsMock).not.toHaveBeenCalled();

    const refreshRes = await GET(
      new Request("http://localhost/api/dividends?refresh=1")
    );
    expect(refreshRes.status).toBe(200);
    expect(loadUserDividendsMock).toHaveBeenCalledWith("user-a", {
      forceRefresh: true,
    });
  });
});
