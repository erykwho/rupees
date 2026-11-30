import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requireUserMock,
  loadUserPensionMock,
  recordAuditEventMock,
  ensureAuditBackfillMock,
  invalidateUserPensionCachesMock,
  prismaMock,
  txMock,
} = vi.hoisted(() => {
  const tx = {
    pensionPlan: {
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    pensionMovement: {
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };
  return {
    requireUserMock: vi.fn(),
    loadUserPensionMock: vi.fn(),
    recordAuditEventMock: vi.fn(),
    ensureAuditBackfillMock: vi.fn(),
    invalidateUserPensionCachesMock: vi.fn(),
    txMock: tx,
    prismaMock: {
      pensionPlan: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      pensionMovement: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
      },
      user: {
        update: vi.fn(),
      },
      $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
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
vi.mock("@/lib/pension-loader", () => ({
  loadUserPension: loadUserPensionMock,
}));
vi.mock("@/lib/audit-service", () => ({
  ensureAuditBackfill: ensureAuditBackfillMock,
  recordAuditEvent: recordAuditEventMock,
  toPensionPlanSnapshot: vi.fn((p) => ({
    id: p.id,
    name: p.name,
    institution: p.institution ?? null,
    planType: p.planType ?? "PGBL",
    taxRegime: p.taxRegime ?? "REGRESSIVE",
    isCorporate: Boolean(p.isCorporate),
    employerName: p.employerName ?? null,
    vestingPct: p.vestingPct !== null && p.vestingPct !== undefined ? Number(p.vestingPct) : null,
    fundCnpj: p.fundCnpj ?? null,
    fundSubClassId: p.fundSubClassId ?? "",
    fundName: p.fundName ?? null,
    priceMode: p.priceMode ?? "AUTO_CVM",
    manualQuotaPrice: p.manualQuotaPrice !== null && p.manualQuotaPrice !== undefined ? Number(p.manualQuotaPrice) : null,
    autoContributionEnabled: Boolean(p.autoContributionEnabled),
    recurrenceMode: p.recurrenceMode ?? "AUTO_POST",
    autoContributionDay: p.autoContributionDay ?? null,
    autoEmployeeAmountBRL: p.autoEmployeeAmountBRL !== null && p.autoEmployeeAmountBRL !== undefined ? Number(p.autoEmployeeAmountBRL) : null,
    autoEmployerAmountBRL: p.autoEmployerAmountBRL !== null && p.autoEmployerAmountBRL !== undefined ? Number(p.autoEmployerAmountBRL) : null,
    autoContributionStartDate: null,
    isArchived: Boolean(p.isArchived),
    notes: p.notes ?? null,
  })),
  toPensionMovementSnapshot: vi.fn((m) => ({
    id: m.id,
    planId: m.planId,
    planName: m.plan?.name ?? "Icatu PGBL",
    date: m.date?.toISOString?.() ?? "2026-11-05T12:00:00.000Z",
    taxDate: m.taxDate?.toISOString?.() ?? "2026-11-05T12:00:00.000Z",
    type: m.type,
    amountBRL: Number(m.amountBRL),
    employeeCostBRL: m.employeeCostBRL !== null && m.employeeCostBRL !== undefined ? Number(m.employeeCostBRL) : null,
    employerCostBRL: m.employerCostBRL !== null && m.employerCostBRL !== undefined ? Number(m.employerCostBRL) : null,
    shares: m.shares !== null && m.shares !== undefined ? Number(m.shares) : null,
    quotaPrice: m.quotaPrice !== null && m.quotaPrice !== undefined ? Number(m.quotaPrice) : null,
    sharesSource: m.sharesSource ?? "AUTO_CVM",
    recurringPeriodKey: m.recurringPeriodKey ?? null,
    notes: m.notes ?? null,
  })),
  buildPensionMovementEntityLabel: vi.fn(() => "Icatu PGBL (Seu aporte)"),
}));
vi.mock("@/lib/server-cache", () => ({
  invalidateUserPensionCaches: invalidateUserPensionCachesMock,
}));

import { GET as getPension } from "@/app/api/pension/route";
import { POST as postPlan } from "@/app/api/pension/plans/route";
import {
  DELETE as deletePlan,
  PATCH as patchPlan,
} from "@/app/api/pension/plans/[id]/route";
import { POST as postMovement } from "@/app/api/pension/movements/route";
import { PATCH as patchMovement } from "@/app/api/pension/movements/[id]/route";
import { PUT as putPensionIncome } from "@/app/api/preferences/pension-income/route";

const AUTH_USER = { id: "user-1", email: "owner@example.com" };

describe("Private Pension API security & contract tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(AUTH_USER);
  });

  it("fails closed with 401 when unauthenticated across pension routes", async () => {
    requireUserMock.mockRejectedValueOnce(new Error("UNAUTHORIZED"));
    const res1 = await getPension(new Request("http://localhost/api/pension"));
    expect(res1.status).toBe(401);

    requireUserMock.mockRejectedValueOnce(new Error("UNAUTHORIZED"));
    const res2 = await putPensionIncome(
      new Request("http://localhost/api/preferences/pension-income", {
        method: "PUT",
        body: JSON.stringify({ annualTaxableIncomeBRL: 150000 }),
      })
    );
    expect(res2.status).toBe(401);
  });

  it("validates CNPJ and creates plan + initial balance with atomic AuditEvents", async () => {
    // Reject invalid CNPJ checksum
    const badRes = await postPlan(
      new Request("http://localhost/api/pension/plans", {
        method: "POST",
        body: JSON.stringify({
          name: "Icatu Inválido",
          fundCnpj: "11.222.333/0001-99",
          priceMode: "AUTO_CVM",
        }),
      })
    );
    expect(badRes.status).toBe(400);

    txMock.pensionPlan.create.mockResolvedValueOnce({
      id: "plan-new",
      userId: "user-1",
      name: "Icatu PGBL",
      planType: "PGBL",
      taxRegime: "REGRESSIVE",
      isCorporate: true,
      fundCnpj: "11222333000181",
      fundSubClassId: "",
      priceMode: "AUTO_CVM",
      autoContributionEnabled: true,
      recurrenceMode: "AUTO_POST",
      autoContributionDay: 5,
      autoEmployeeAmountBRL: 1000,
      autoEmployerAmountBRL: 1000,
      isArchived: false,
    });
    txMock.pensionMovement.create.mockResolvedValueOnce({
      id: "mov-init",
      userId: "user-1",
      planId: "plan-new",
      date: new Date("2026-01-05T12:00:00.000Z"),
      taxDate: new Date("2026-01-05T12:00:00.000Z"),
      type: "INITIAL_BALANCE",
      amountBRL: 30000,
      sharesSource: "AUTO_CVM",
      plan: { id: "plan-new", name: "Icatu PGBL" },
    });

    const okRes = await postPlan(
      new Request("http://localhost/api/pension/plans", {
        method: "POST",
        body: JSON.stringify({
          name: "Icatu PGBL",
          institution: "Icatu Seguros",
          fundCnpj: "11.222.333/0001-81",
          priceMode: "AUTO_CVM",
          autoContributionEnabled: true,
          autoContributionDay: 5,
          autoEmployeeAmountBRL: 1000,
          autoEmployerAmountBRL: 1000,
          initialBalance: {
            date: "2026-01-05",
            amountBRL: 30000,
          },
        }),
      })
    );

    expect(okRes.status).toBe(201);
    expect(recordAuditEventMock).toHaveBeenCalledTimes(2);
    expect(invalidateUserPensionCachesMock).toHaveBeenCalledWith("user-1");
  });

  it("blocks cross-user IDOR on plan update and movement creation with 404", async () => {
    prismaMock.pensionPlan.findFirst.mockResolvedValueOnce(null);
    const patchRes = await patchPlan(
      new Request("http://localhost/api/pension/plans/other-plan", {
        method: "PATCH",
        body: JSON.stringify({ name: "Hijacked" }),
      }),
      { params: Promise.resolve({ id: "other-plan" }) }
    );
    expect(patchRes.status).toBe(404);

    prismaMock.pensionPlan.findFirst.mockResolvedValueOnce(null);
    const movRes = await postMovement(
      new Request("http://localhost/api/pension/movements", {
        method: "POST",
        body: JSON.stringify({
          planId: "other-plan",
          date: "2026-11-05",
          type: "EMPLOYEE_CONTRIBUTION",
          amountBRL: 1000,
        }),
      })
    );
    expect(movRes.status).toBe(404);
  });

  it("blocks deleting a plan with existing movements with 409", async () => {
    prismaMock.pensionPlan.findFirst.mockResolvedValueOnce({
      id: "plan-1",
      userId: "user-1",
      name: "Icatu",
      _count: { movements: 3 },
    });

    const delRes = await deletePlan(
      new Request("http://localhost/api/pension/plans/plan-1", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: "plan-1" }) }
    );
    expect(delRes.status).toBe(409);
  });

  it("returns 409 on duplicate recurringPeriodKey when confirming a recurring contribution", async () => {
    prismaMock.pensionPlan.findFirst.mockResolvedValueOnce({
      id: "plan-1",
      name: "Icatu PGBL",
      priceMode: "AUTO_CVM",
    });
    txMock.pensionMovement.create.mockRejectedValueOnce({ code: "P2002" });

    const res = await postMovement(
      new Request("http://localhost/api/pension/movements", {
        method: "POST",
        body: JSON.stringify({
          mode: "RECURRING_CONFIRM",
          planId: "plan-1",
          periodKey: "2026-11",
          date: "2026-11-05",
          employeeAmountBRL: 1000,
          employerAmountBRL: 1000,
        }),
      })
    );
    expect(res.status).toBe(409);
  });

  it("blocks IDOR on movement update and allows updating annual taxable income preference", async () => {
    prismaMock.pensionMovement.findFirst.mockResolvedValueOnce(null);
    const patchMovRes = await patchMovement(
      new Request("http://localhost/api/pension/movements/other-mov", {
        method: "PATCH",
        body: JSON.stringify({ amountBRL: 500 }),
      }),
      { params: Promise.resolve({ id: "other-mov" }) }
    );
    expect(patchMovRes.status).toBe(404);

    prismaMock.user.update.mockResolvedValueOnce({
      pensionAnnualTaxableIncomeBRL: 180000,
    });
    const prefRes = await putPensionIncome(
      new Request("http://localhost/api/preferences/pension-income", {
        method: "PUT",
        body: JSON.stringify({ annualTaxableIncomeBRL: 180000 }),
      })
    );
    expect(prefRes.status).toBe(200);
    expect(await prefRes.json()).toEqual({ annualTaxableIncomeBRL: 180000 });
    expect(invalidateUserPensionCachesMock).toHaveBeenCalledWith("user-1");
    expect(recordAuditEventMock).not.toHaveBeenCalled();
  });
});
