import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultDashboardConfig } from "@/lib/domain/dashboard-config";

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

import { GET, PUT } from "@/app/api/preferences/dashboard/route";

const USER_A = {
  id: "user-a",
  email: "a@example.com",
  dashboardConfigJson: null as unknown,
};

function putRequest(body: unknown): Request {
  return new Request("http://localhost/api/preferences/dashboard", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("API /api/preferences/dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue({ ...USER_A });
    prismaMock.user.update.mockResolvedValue({ id: USER_A.id });
  });

  it("returns 401 when unauthenticated on GET and PUT", async () => {
    requireUserMock.mockRejectedValue(new Error("UNAUTHORIZED"));

    expect((await GET()).status).toBe(401);
    expect(
      (await PUT(putRequest(createDefaultDashboardConfig()))).status
    ).toBe(401);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("returns 423 when app is locked on GET and PUT", async () => {
    requireUserMock.mockRejectedValue(new Error("APP_LOCKED"));

    const getRes = await GET();
    expect(getRes.status).toBe(423);

    const putRes = await PUT(putRequest(createDefaultDashboardConfig()));
    expect(putRes.status).toBe(423);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("returns the default configuration when user has no saved preference", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { config: unknown };
    expect(body.config).toEqual(createDefaultDashboardConfig());
  });

  it("returns normalized saved configuration scoped to the authenticated user", async () => {
    const custom = createDefaultDashboardConfig();
    custom.showQuickTransactionButton = false;
    custom.widgets = custom.widgets.map((w) =>
      w.id === "allocation_overview"
        ? { ...w, enabled: true, options: { mode: "macro" } }
        : w
    );
    requireUserMock.mockResolvedValue({
      ...USER_A,
      dashboardConfigJson: custom,
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { config: typeof custom };
    expect(body.config.showQuickTransactionButton).toBe(false);
    expect(
      body.config.widgets.find((w) => w.id === "allocation_overview")
    ).toEqual({
      id: "allocation_overview",
      enabled: true,
      options: { mode: "macro" },
    });
  });

  it("rejects malformed JSON and invalid payloads with 400", async () => {
    const badJsonReq = new Request("http://localhost/api/preferences/dashboard", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    });
    expect((await PUT(badJsonReq)).status).toBe(400);

    const badWidgetReq = putRequest({
      version: 1,
      showQuickTransactionButton: true,
      widgets: [{ id: "unknown_widget", enabled: true, options: {} }],
    });
    expect((await PUT(badWidgetReq)).status).toBe(400);

    const emptyMetrics = createDefaultDashboardConfig();
    emptyMetrics.widgets = emptyMetrics.widgets.map((w) =>
      w.id === "portfolio_summary" ? { ...w, options: { metrics: [] } } : w
    );
    expect((await PUT(putRequest(emptyMetrics))).status).toBe(400);

    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("persists normalized configuration strictly scoped by authenticated userId", async () => {
    const payload = createDefaultDashboardConfig();
    payload.showQuickTransactionButton = false;
    payload.widgets = payload.widgets.map((w) =>
      w.id === "rebalance_next"
        ? { ...w, enabled: true, options: { limit: 5 } }
        : w
    );

    const res = await PUT(putRequest(payload));
    expect(res.status).toBe(200);

    expect(prismaMock.user.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: "user-a" },
      data: {
        dashboardConfigJson: payload,
      },
      select: { id: true },
    });

    const body = (await res.json()) as { config: typeof payload };
    expect(body.config).toEqual(payload);
  });
});
