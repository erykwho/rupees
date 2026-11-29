import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUserMock, loadUserDividendsMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
  loadUserDividendsMock: vi.fn(),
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
}));

import { GET } from "@/app/api/dividends/route";

describe("API /api/dividends", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue({ id: "user-a", email: "a@example.com" });
    loadUserDividendsMock.mockResolvedValue({
      data: { asOfDate: "2026-11-29", kpis: { estimatedMonthlyNetBRL: 250 } },
      refreshedCount: 2,
    });
  });

  it("returns 401 when unauthenticated", async () => {
    requireUserMock.mockRejectedValue(new Error("UNAUTHORIZED"));
    const res = await GET(new Request("http://localhost/api/dividends"));
    expect(res.status).toBe(401);
    expect(loadUserDividendsMock).not.toHaveBeenCalled();
  });

  it("returns 423 when app is locked", async () => {
    requireUserMock.mockRejectedValue(new Error("APP_LOCKED"));
    const res = await GET(new Request("http://localhost/api/dividends"));
    expect(res.status).toBe(423);
    expect(loadUserDividendsMock).not.toHaveBeenCalled();
  });

  it("scopes reads strictly to authenticated userId and forwards refresh flag", async () => {
    const normalRes = await GET(new Request("http://localhost/api/dividends"));
    expect(normalRes.status).toBe(200);
    expect(loadUserDividendsMock).toHaveBeenCalledWith("user-a", {
      forceRefresh: false,
    });

    const refreshRes = await GET(
      new Request("http://localhost/api/dividends?refresh=1")
    );
    expect(refreshRes.status).toBe(200);
    expect(loadUserDividendsMock).toHaveBeenCalledWith("user-a", {
      forceRefresh: true,
    });
  });
});
