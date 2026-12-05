import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildPensionMovementEntityLabel,
  toPensionMovementSnapshot,
} from "@/lib/audit-service";

const {
  requireUserMock,
  ensureAuditBackfillMock,
  recordAuditEventMock,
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
    ensureAuditBackfillMock: vi.fn(),
    recordAuditEventMock: vi.fn(),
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

vi.mock("@/lib/audit-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/audit-service")>();
  return {
    ...actual,
    ensureAuditBackfill: ensureAuditBackfillMock,
    recordAuditEvent: recordAuditEventMock,
  };
});

vi.mock("@/lib/server-cache", () => ({
  invalidateUserPensionCaches: invalidateUserPensionCachesMock,
}));

import { POST } from "@/app/api/pension/import/commit/route";

describe("POST /api/pension/import/commit batched transaction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue({ id: "user-1", email: "user@test.com" });
    prismaMock.pensionPlan.findMany.mockResolvedValue([]);
    prismaMock.pensionMovement.findMany.mockResolvedValue([]);
    txMock.auditEvent.createMany.mockResolvedValue({ count: 0 });
  });

  it("imports 150 movements using 1 createManyAndReturn + 1 auditEvent.createMany with 15s timeout and accurate snapshots", async () => {
    prismaMock.pensionPlan.findMany.mockResolvedValue([
      {
        id: "plan-existing-1",
        name: "Icatu Corporate RF",
        priceMode: "AUTO_CVM",
      },
    ]);

    // 2 existing movements in DB to test multiset duplicate skipping out of 150 incoming rows
    prismaMock.pensionMovement.findMany.mockResolvedValue([
      {
        id: "existing-dup-1",
        planId: "plan-existing-1",
        date: new Date("2025-01-01T12:00:00.000Z"),
        type: "EMPLOYEE_CONTRIBUTION",
        amountBRL: 1001,
        shares: 501,
        notes: "Cert. 000001 · BÁSICA PARTICIP.",
      },
      {
        id: "existing-dup-2",
        planId: "plan-existing-1",
        date: new Date("2025-01-02T12:00:00.000Z"),
        type: "EMPLOYER_CONTRIBUTION",
        amountBRL: 1002,
        shares: 502,
        notes: "Cert. 000002 · BÁSICA EMPR.",
      },
    ]);

    txMock.pensionPlan.create.mockResolvedValue({
      id: "plan-inline-1",
      userId: "user-1",
      name: "Icatu Vanguarda Absoluto",
      institution: "Icatu Seguros",
      planType: "PGBL",
      taxRegime: "REGRESSIVE",
      isCorporate: true,
      employerName: null,
      vestingPct: null,
      fundCnpj: null,
      fundSubClassId: "",
      fundName: "Icatu Vanguarda Absoluto",
      priceMode: "MANUAL",
      manualQuotaPrice: 2.5,
      autoContributionEnabled: false,
      recurrenceMode: "AUTO_POST",
      autoContributionDay: null,
      autoEmployeeAmountBRL: null,
      autoEmployerAmountBRL: null,
      autoContributionStartDate: null,
      isArchived: false,
      notes: null,
    });

    txMock.pensionMovement.createManyAndReturn.mockImplementation(
      async ({ data }: { data: Prisma.PensionMovementCreateManyInput[] }) =>
        data.map((row, idx) => ({
          id: `mov-bulk-${idx + 1}`,
          userId: row.userId,
          planId: row.planId,
          date: row.date as Date,
          taxDate: (row.taxDate ?? null) as Date | null,
          type: row.type,
          amountBRL: row.amountBRL,
          employeeCostBRL: row.employeeCostBRL ?? null,
          employerCostBRL: row.employerCostBRL ?? null,
          shares: row.shares ?? null,
          quotaPrice: row.quotaPrice ?? null,
          sharesSource: row.sharesSource ?? "AUTO_CVM",
          recurringPeriodKey: row.recurringPeriodKey ?? null,
          notes: row.notes ?? null,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        }))
    );

    const movements = Array.from({ length: 150 }, (_, idx) => {
      const dayOffset = idx % 28;
      const monthOffset = Math.floor(idx / 28);
      const year = 2025 + Math.floor(monthOffset / 12);
      const month = String((monthOffset % 12) + 1).padStart(2, "0");
      const day = String(dayOffset + 1).padStart(2, "0");
      const isInlinePlan = idx >= 100;
      const isEmployer = idx % 2 === 1;
      return {
        fundKey: isInlinePlan ? "INLINE_FUND" : "EXISTING_FUND",
        date: `${year}-${month}-${day}`,
        taxDate: `${year}-${month}-${day}`,
        type: isEmployer ? "EMPLOYER_CONTRIBUTION" : "EMPLOYEE_CONTRIBUTION",
        amountBRL: 1001 + idx,
        shares: 501 + idx,
        quotaPrice: isInlinePlan ? 2.5 : 2.0,
        certificate: `00000${idx + 1}`,
        notes: `Cert. 00000${idx + 1} · ${isEmployer ? "BÁSICA EMPR." : "BÁSICA PARTICIP."}`,
      };
    });

    const res = await POST(
      new Request("http://localhost/api/pension/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fundMappings: {
            EXISTING_FUND: {
              action: "EXISTING",
              planId: "plan-existing-1",
            },
            INLINE_FUND: {
              action: "CREATE",
              name: "Icatu Vanguarda Absoluto",
              institution: "Icatu Seguros",
              planType: "PGBL",
              taxRegime: "REGRESSIVE",
              isCorporate: true,
              priceMode: "MANUAL",
            },
          },
          movements,
          skipDuplicates: true,
        }),
      })
    );

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toEqual({
      createdPlansCount: 1,
      createdMovementsCount: 148,
      skippedDuplicatesCount: 2,
    });

    // Verify ownedPlans selects name: true with strict userId scoping
    expect(prismaMock.pensionPlan.findMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        id: { in: ["plan-existing-1"] },
      },
      select: { id: true, name: true, priceMode: true },
    });

    // Verify transaction timeout & maxWait options
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 15_000,
      maxWait: 5_000,
    });

    // Verify exactly 1 bulk movement insert and 1 bulk audit insert inside the same transaction
    expect(txMock.pensionMovement.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(txMock.auditEvent.createMany).toHaveBeenCalledTimes(1);
    // Inline plan creation still records its PENSION_PLAN audit event once
    expect(recordAuditEventMock).toHaveBeenCalledTimes(1);
    expect(recordAuditEventMock).toHaveBeenCalledWith(
      txMock,
      expect.objectContaining({
        userId: "user-1",
        entityType: "PENSION_PLAN",
        entityId: "plan-inline-1",
        entityLabel: "Icatu Vanguarda Absoluto",
        action: "CREATE",
      })
    );

    const insertedMovements =
      txMock.pensionMovement.createManyAndReturn.mock.calls[0][0].data;
    expect(insertedMovements).toHaveLength(148);

    const insertedAudits =
      txMock.auditEvent.createMany.mock.calls[0][0].data;
    expect(insertedAudits).toHaveLength(148);

    // Check first audit row (existing plan — index 2 in incoming array because 0 and 1 were skipped)
    const firstAudit = insertedAudits[0];
    const expectedFirstSnap = toPensionMovementSnapshot({
      id: "mov-bulk-1",
      userId: "user-1",
      planId: "plan-existing-1",
      date: new Date("2025-01-03T12:00:00.000Z"),
      taxDate: new Date("2025-01-03T12:00:00.000Z"),
      type: "EMPLOYEE_CONTRIBUTION",
      amountBRL: 1003 as unknown as Prisma.Decimal,
      employeeCostBRL: null,
      employerCostBRL: null,
      shares: 503 as unknown as Prisma.Decimal,
      quotaPrice: 2.0 as unknown as Prisma.Decimal,
      sharesSource: "USER_EXACT",
      recurringPeriodKey: null,
      notes: "Cert. 000003 · BÁSICA PARTICIP.",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      plan: { id: "plan-existing-1", name: "Icatu Corporate RF" },
    });
    expect(firstAudit).toEqual({
      userId: "user-1",
      entityType: "PENSION_MOVEMENT",
      entityId: "mov-bulk-1",
      entityLabel: buildPensionMovementEntityLabel(expectedFirstSnap),
      action: "CREATE",
      beforeState: Prisma.DbNull,
      afterState: expectedFirstSnap,
      revertsEventId: null,
    });
    expect(firstAudit.entityLabel).toContain("Icatu Corporate RF");

    // Check inline-plan audit row (index 98 in inserted array, corresponding to incoming idx 100)
    const inlinePlanAudit = insertedAudits[98];
    expect(inlinePlanAudit.entityId).toBe("mov-bulk-99");
    expect(inlinePlanAudit.entityLabel).toContain("Icatu Vanguarda Absoluto");
    expect(inlinePlanAudit.beforeState).toBe(Prisma.DbNull);
    expect(inlinePlanAudit.revertsEventId).toBeNull();
    expect(inlinePlanAudit.afterState).toEqual(
      expect.objectContaining({
        id: "mov-bulk-99",
        planId: "plan-inline-1",
        planName: "Icatu Vanguarda Absoluto",
        type: "EMPLOYEE_CONTRIBUTION",
        amountBRL: 1101,
        shares: 601,
        sharesSource: "USER_EXACT",
      })
    );

    expect(invalidateUserPensionCachesMock).toHaveBeenCalledTimes(1);
    expect(invalidateUserPensionCachesMock).toHaveBeenCalledWith("user-1");
  });

  it("skips bulk movement and audit writes when all incoming movements are duplicates", async () => {
    prismaMock.pensionPlan.findMany.mockResolvedValue([
      {
        id: "plan-existing-1",
        name: "Icatu Corporate RF",
        priceMode: "AUTO_CVM",
      },
    ]);
    prismaMock.pensionMovement.findMany.mockResolvedValue([
      {
        id: "existing-dup-1",
        planId: "plan-existing-1",
        date: new Date("2025-05-12T12:00:00.000Z"),
        type: "EMPLOYEE_CONTRIBUTION",
        amountBRL: 2630.77,
        shares: 1673.00005437,
        notes: "Cert. 000003945363 · BÁSICA PARTICIP.",
      },
    ]);

    const res = await POST(
      new Request("http://localhost/api/pension/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fundMappings: {
            EXISTING_FUND: {
              action: "EXISTING",
              planId: "plan-existing-1",
            },
          },
          movements: [
            {
              fundKey: "EXISTING_FUND",
              date: "2025-05-12",
              type: "EMPLOYEE_CONTRIBUTION",
              amountBRL: 2630.77,
              shares: 1673.00005437,
              quotaPrice: 1.5724865,
              certificate: "000003945363",
              notes: "Cert. 000003945363 · BÁSICA PARTICIP.",
            },
          ],
          skipDuplicates: true,
        }),
      })
    );

    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual({
      createdPlansCount: 0,
      createdMovementsCount: 0,
      skippedDuplicatesCount: 1,
    });
    expect(txMock.pensionMovement.createManyAndReturn).not.toHaveBeenCalled();
    expect(txMock.auditEvent.createMany).not.toHaveBeenCalled();
    expect(invalidateUserPensionCachesMock).toHaveBeenCalledWith("user-1");
  });
});
