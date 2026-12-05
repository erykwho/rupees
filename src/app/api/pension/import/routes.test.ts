import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PENSION_CSV_TEMPLATE } from "@/lib/domain/pension-import";

const {
  requireUserMock,
  parsePdfMock,
  recordAuditEventMock,
  ensureAuditBackfillMock,
  invalidateUserPensionCachesMock,
  prismaMock,
  txMock,
} = vi.hoisted(() => {
  const tx = {
    pensionPlan: {
      create: vi.fn(),
    },
    pensionMovement: {
      createManyAndReturn: vi.fn(),
    },
    auditEvent: {
      createMany: vi.fn(),
    },
  };
  return {
    requireUserMock: vi.fn(),
    parsePdfMock: vi.fn(),
    recordAuditEventMock: vi.fn(),
    ensureAuditBackfillMock: vi.fn(),
    invalidateUserPensionCachesMock: vi.fn(),
    txMock: tx,
    prismaMock: {
      pensionPlan: {
        findMany: vi.fn(),
      },
      pensionMovement: {
        findMany: vi.fn(),
      },
      $transaction: vi.fn(
        async (fn: (client: typeof tx) => unknown) => fn(tx)
      ),
    },
  };
});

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
vi.mock("@/lib/pension-pdf-parser", () => ({
  parsePensionStatementPdfBuffer: parsePdfMock,
}));
vi.mock("@/lib/audit-service", () => ({
  ensureAuditBackfill: ensureAuditBackfillMock,
  recordAuditEvent: recordAuditEventMock,
  toPensionPlanSnapshot: vi.fn((p) => ({ id: p.id, name: p.name })),
  toPensionMovementSnapshot: vi.fn((m) => ({
    id: m.id,
    planId: m.planId,
    planName: m.plan?.name ?? "Fundo",
    type: m.type,
    amountBRL: Number(m.amountBRL),
  })),
  buildPensionMovementEntityLabel: vi.fn(() => "Fundo (Aporte)"),
}));
vi.mock("@/lib/server-cache", () => ({
  invalidateUserPensionCaches: invalidateUserPensionCachesMock,
}));

import { POST as postPreview } from "@/app/api/pension/import/preview/route";
import { POST as postCommit } from "@/app/api/pension/import/commit/route";

describe("Pension statement import API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue({ id: "user-1", email: "user@test.com" });
    prismaMock.pensionPlan.findMany.mockResolvedValue([]);
    prismaMock.pensionMovement.findMany.mockResolvedValue([]);
  });

  it("returns 401 when unauthenticated on preview and commit", async () => {
    requireUserMock.mockRejectedValue(new Error("UNAUTHORIZED"));

    const resPreview = await postPreview(
      new Request("http://localhost/api/pension/import/preview", {
        method: "POST",
      })
    );
    expect(resPreview.status).toBe(401);

    const resCommit = await postCommit(
      new Request("http://localhost/api/pension/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    expect(resCommit.status).toBe(401);
  });

  it("returns 400 on non-multipart or unsupported file extensions in preview", async () => {
    const resNonMultipart = await postPreview(
      new Request("http://localhost/api/pension/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    expect(resNonMultipart.status).toBe(400);

    const badForm = new FormData();
    badForm.append(
      "files",
      new File(["hello"], "notes.docx", {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      })
    );
    const resBadExt = await postPreview(
      new Request("http://localhost/api/pension/import/preview", {
        method: "POST",
        body: badForm,
      })
    );
    expect(resBadExt.status).toBe(400);
  });

  it("parses CSV and mocked PDF in preview and scopes existing lookups by userId", async () => {
    parsePdfMock.mockResolvedValue({
      fileSummary: {
        fileName: "icatu-2025.pdf",
        format: "ICATU_PDF",
        periodFrom: "2024-05-30",
        periodTo: "2025-05-30",
        parsedCount: 1,
        declaredInflowsBRL: 2418.46,
        declaredOutflowsBRL: 0,
        declaredEndingBalanceBRL: 2500,
        parsedInflowsBRL: 2418.46,
        parsedOutflowsBRL: 0,
        warnings: [],
      },
      rows: [
        {
          tempId: "icatu-2025.pdf#1",
          sourceFileName: "icatu-2025.pdf",
          date: "2025-04-10",
          taxDate: "2025-04-10",
          direction: "IN",
          rawOperation: "Contribuição",
          type: "EMPLOYER_CONTRIBUTION",
          originBucket: "EMPLOYER",
          originTag: "BÁSICA EMPR.",
          certificate: "000003945362",
          fundKey: "ICATU SEG FIC CORPORATE RF",
          fundName: "ICATU SEG FIC CORPORATE RF",
          planType: "PGBL",
          taxRegime: "REGRESSIVE",
          amountBRL: 2418.46,
          employeeCostBRL: null,
          employerCostBRL: null,
          shares: 1553.9393,
          quotaPrice: 1.5563413,
          notes: "Cert. 000003945362 · BÁSICA EMPR.",
          isDuplicate: false,
          duplicateReason: null,
          warnings: [],
        },
      ],
    });

    const form = new FormData();
    form.append(
      "files",
      new File([PENSION_CSV_TEMPLATE], "modelo.csv", { type: "text/csv" })
    );
    form.append(
      "files",
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "icatu-2025.pdf", {
        type: "application/pdf",
      })
    );

    const res = await postPreview(
      new Request("http://localhost/api/pension/import/preview", {
        method: "POST",
        body: form,
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.files).toHaveLength(2);
    expect(json.rows).toHaveLength(3);
    expect(prismaMock.pensionPlan.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1" } })
    );
    expect(prismaMock.pensionMovement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1" } })
    );
  });

  it("enforces Zero-IDOR (404) when committing against a foreign EXISTING planId", async () => {
    prismaMock.pensionPlan.findMany.mockResolvedValue([]);

    const res = await postCommit(
      new Request("http://localhost/api/pension/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fundMappings: {
            "ICATU SEG FIC CORPORATE RF": {
              action: "EXISTING",
              planId: "plan-owned-by-other-user",
            },
          },
          movements: [
            {
              fundKey: "ICATU SEG FIC CORPORATE RF",
              date: "2025-05-12",
              type: "EMPLOYEE_CONTRIBUTION",
              amountBRL: 2630.77,
              shares: 1673.00005437,
              quotaPrice: 1.5724865,
            },
          ],
        }),
      })
    );

    expect(res.status).toBe(404);
    expect(txMock.pensionMovement.createManyAndReturn).not.toHaveBeenCalled();
    expect(txMock.auditEvent.createMany).not.toHaveBeenCalled();
    expect(invalidateUserPensionCachesMock).not.toHaveBeenCalled();
  });

  it("atomically creates inline fund + movements with AuditEvents, seeds MANUAL quotaPrice, and skips server-side duplicates", async () => {
    // Existing plan for fund B has one existing movement to test server-side skip
    prismaMock.pensionPlan.findMany.mockResolvedValue([
      {
        id: "plan-existing",
        name: "ICATU SEG FIC CORPORATE RF",
        priceMode: "AUTO_CVM",
      },
    ]);
    prismaMock.pensionMovement.findMany.mockResolvedValue([
      {
        id: "db-dup-1",
        planId: "plan-existing",
        date: new Date("2025-05-12T12:00:00.000Z"),
        type: "EMPLOYEE_CONTRIBUTION",
        amountBRL: 2630.77,
        shares: 1673.00005437,
        notes: "Cert. 000003945363 · BÁSICA PARTICIP.",
      },
    ]);

    txMock.pensionPlan.create.mockResolvedValue({
      id: "plan-created-1",
      name: "ICATU VANGUARDA ABSOLUTO",
      priceMode: "MANUAL",
    });
    txMock.pensionMovement.createManyAndReturn.mockImplementation(
      async ({ data }: { data: Array<Record<string, unknown>> }) =>
        data.map((row, idx) => ({
          id: `mov-${idx + 1}`,
          ...row,
        }))
    );
    txMock.auditEvent.createMany.mockResolvedValue({ count: 2 });

    const res = await postCommit(
      new Request("http://localhost/api/pension/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fundMappings: {
            "ICATU VANGUARDA ABSOLUTO": {
              action: "CREATE",
              name: "ICATU VANGUARDA ABSOLUTO",
              institution: "Icatu Seguros",
              planType: "PGBL",
              taxRegime: "REGRESSIVE",
              isCorporate: true,
              priceMode: "MANUAL",
            },
            "ICATU SEG FIC CORPORATE RF": {
              action: "EXISTING",
              planId: "plan-existing",
            },
          },
          movements: [
            {
              fundKey: "ICATU VANGUARDA ABSOLUTO",
              date: "2024-12-04",
              taxDate: "2024-12-04",
              type: "EMPLOYEE_CONTRIBUTION",
              amountBRL: 11000,
              shares: 4623.91084831,
              quotaPrice: 2.3789386,
              certificate: "000004041942",
              notes: "Cert. 000004041942 · LIVRE PARTICIP.",
            },
            // Duplicate against db-dup-1 -> must be skipped server-side
            {
              fundKey: "ICATU SEG FIC CORPORATE RF",
              date: "2025-05-12",
              type: "EMPLOYEE_CONTRIBUTION",
              amountBRL: 2630.77,
              shares: 1673.00005437,
              quotaPrice: 1.5724865,
              certificate: "000003945363",
              notes: "Cert. 000003945363 · BÁSICA PARTICIP.",
            },
            // New portability inflow with explicit employer attribution
            {
              fundKey: "ICATU SEG FIC CORPORATE RF",
              date: "2025-02-11",
              taxDate: "2024-12-13",
              type: "PORTABILITY_IN",
              amountBRL: 2321.88,
              employeeCostBRL: 0,
              employerCostBRL: 2321.88,
              shares: 1523.01654723,
              quotaPrice: 1.5245271,
              certificate: "000003945362",
              notes: "Cert. 000003945362 · BÁSICA EMPR.",
            },
          ],
          skipDuplicates: true,
        }),
      })
    );

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toEqual({
      createdPlansCount: 1,
      createdMovementsCount: 2,
      skippedDuplicatesCount: 1,
    });

    // Newly created MANUAL plan seeded with latest imported quotaPrice (2.3789386)
    expect(txMock.pensionPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "user-1",
          priceMode: "MANUAL",
          manualQuotaPrice: 2.3789386,
        }),
      })
    );

    // Movements created in 1 batch with USER_EXACT shares and recurringPeriodKey: null
    expect(txMock.pensionMovement.createManyAndReturn).toHaveBeenCalledTimes(1);
    const batchData =
      txMock.pensionMovement.createManyAndReturn.mock.calls[0][0].data;
    expect(batchData).toHaveLength(2);
    expect(batchData[1]).toEqual(
      expect.objectContaining({
        type: "PORTABILITY_IN",
        employeeCostBRL: 0,
        employerCostBRL: 2321.88,
        sharesSource: "USER_EXACT",
        recurringPeriodKey: null,
      })
    );

    // 1 PENSION_PLAN audit event + 1 batched createMany with 2 PENSION_MOVEMENT audit events inside transaction
    expect(recordAuditEventMock).toHaveBeenCalledTimes(1);
    expect(txMock.auditEvent.createMany).toHaveBeenCalledTimes(1);
    expect(txMock.auditEvent.createMany.mock.calls[0][0].data).toHaveLength(2);
    expect(invalidateUserPensionCachesMock).toHaveBeenCalledWith("user-1");
  });
});
