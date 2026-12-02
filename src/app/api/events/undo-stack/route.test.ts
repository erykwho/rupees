import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUserMock, getSessionUndoRedoStackMock } = vi.hoisted(() => ({
  requireUserMock: vi.fn(),
  getSessionUndoRedoStackMock: vi.fn(),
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

vi.mock("@/lib/audit-service", () => ({
  getSessionUndoRedoStack: getSessionUndoRedoStackMock,
}));

import { GET } from "./route";

describe("GET /api/events/undo-stack", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    requireUserMock.mockRejectedValue(new Error("UNAUTHORIZED"));

    const res = await GET(
      new Request("http://localhost/api/events/undo-stack")
    );
    expect(res.status).toBe(401);
    expect(getSessionUndoRedoStackMock).not.toHaveBeenCalled();
  });

  it("returns 423 when app is locked", async () => {
    requireUserMock.mockRejectedValue(new Error("APP_LOCKED"));

    const res = await GET(
      new Request("http://localhost/api/events/undo-stack")
    );
    expect(res.status).toBe(423);
    const body = await res.json();
    expect(body.code).toBe("APP_LOCKED");
    expect(getSessionUndoRedoStackMock).not.toHaveBeenCalled();
  });

  it("returns 400 when sinceCreatedAt is invalid or sinceId is passed without sinceCreatedAt", async () => {
    requireUserMock.mockResolvedValue({ id: "user-1" });

    const invalidDateRes = await GET(
      new Request(
        "http://localhost/api/events/undo-stack?sinceCreatedAt=not-a-date"
      )
    );
    expect(invalidDateRes.status).toBe(400);

    const orphanIdRes = await GET(
      new Request("http://localhost/api/events/undo-stack?sinceId=evt-1")
    );
    expect(orphanIdRes.status).toBe(400);
    expect(getSessionUndoRedoStackMock).not.toHaveBeenCalled();
  });

  it("scopes query strictly by authenticated userId and disables caching", async () => {
    requireUserMock.mockResolvedValue({ id: "user-abc" });
    getSessionUndoRedoStackMock.mockResolvedValue({
      watermark: { id: "evt-10", createdAt: "2026-12-01T10:00:00.000Z" },
      undoStack: [],
      redoStack: [],
    });

    const res = await GET(
      new Request(
        "http://localhost/api/events/undo-stack?sinceCreatedAt=2026-12-01T10:00:00.000Z&sinceId=evt-10"
      )
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(getSessionUndoRedoStackMock).toHaveBeenCalledWith("user-abc", {
      sinceCreatedAt: "2026-12-01T10:00:00.000Z",
      sinceId: "evt-10",
    });

    const body = await res.json();
    expect(body.watermark).toEqual({
      id: "evt-10",
      createdAt: "2026-12-01T10:00:00.000Z",
    });
  });
});
