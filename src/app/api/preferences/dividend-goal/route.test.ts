import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUserMock, prismaMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
  prismaMock: {
    user: {
      update: vi.fn(),
    },
  },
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

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import { GET, PUT } from "@/app/api/preferences/dividend-goal/route";

function putRequest(body: unknown): Request {
  return new Request("http://localhost/api/preferences/dividend-goal", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("API /api/preferences/dividend-goal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue({
      id: "user-a",
      email: "a@example.com",
      dividendMonthlyGoalBRL: null,
    });
    prismaMock.user.update.mockResolvedValue({ id: "user-a" });
  });

  it("returns 401 when unauthenticated on GET and PUT", async () => {
    requireUserMock.mockRejectedValue(new Error("UNAUTHORIZED"));
    expect((await GET()).status).toBe(401);
    expect((await PUT(putRequest({ dividendMonthlyGoalBRL: 5000 }))).status).toBe(
      401
    );
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("returns 423 when app is locked on GET and PUT", async () => {
    requireUserMock.mockRejectedValue(new Error("APP_LOCKED"));
    expect((await GET()).status).toBe(423);
    expect((await PUT(putRequest({ dividendMonthlyGoalBRL: 5000 }))).status).toBe(
      423
    );
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("rejects non-positive, NaN, or out-of-range values with 400", async () => {
    expect((await PUT(putRequest({ dividendMonthlyGoalBRL: 0 }))).status).toBe(
      400
    );
    expect((await PUT(putRequest({ dividendMonthlyGoalBRL: -100 }))).status).toBe(
      400
    );
    expect(
      (await PUT(putRequest({ dividendMonthlyGoalBRL: 99_999_999 }))).status
    ).toBe(400);
    expect(
      (await PUT(putRequest({ dividendMonthlyGoalBRL: "5000" }))).status
    ).toBe(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("persists valid positive goal or null strictly scoped to user.id", async () => {
    const saveRes = await PUT(
      putRequest({ dividendMonthlyGoalBRL: 3500.556 })
    );
    expect(saveRes.status).toBe(200);
    expect(await saveRes.json()).toEqual({ dividendMonthlyGoalBRL: 3500.56 });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "user-a" },
      data: { dividendMonthlyGoalBRL: 3500.56 },
      select: { id: true },
    });

    const clearRes = await PUT(putRequest({ dividendMonthlyGoalBRL: null }));
    expect(clearRes.status).toBe(200);
    expect(await clearRes.json()).toEqual({ dividendMonthlyGoalBRL: null });
  });
});
