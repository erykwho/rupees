import { describe, expect, it } from "vitest";
import {
  aggregatePensionHistorySeries,
  buildFundKey,
  buildPensionHomeSummary,
  computeDueRecurringPeriods,
  computePensionDashboard,
  computePgblTaxBenefitSummary,
  formatCnpj,
  getNextRegressiveStepDown,
  getPensionRegressiveIrRate,
  isValidCnpj,
  normalizeCnpj,
  resolveQuotaForDate,
  type PensionMovementInput,
  type PensionPlanInput,
} from "./pension";

// Valid real-checksum CNPJ helper (11.222.333/0001-81)
const VALID_CNPJ_1 = "11222333000181";
const VALID_CNPJ_2 = "00000000000191"; // Banco do Brasil valid checksum

function makePlan(overrides: Partial<PensionPlanInput> = {}): PensionPlanInput {
  return {
    id: "plan-1",
    name: "Icatu PGBL Ativo",
    institution: "Icatu Seguros",
    planType: "PGBL",
    taxRegime: "REGRESSIVE",
    isCorporate: true,
    employerName: "Empresa X",
    vestingPct: 100,
    fundCnpj: VALID_CNPJ_1,
    fundSubClassId: "",
    fundName: "ICATU SEG PREVIDENCIA FI",
    priceMode: "AUTO_CVM",
    manualQuotaPrice: null,
    autoContributionEnabled: true,
    recurrenceMode: "AUTO_POST",
    autoContributionDay: 5,
    autoEmployeeAmountBRL: 1000,
    autoEmployerAmountBRL: 1000,
    autoContributionStartDate: "2026-01-01",
    isArchived: false,
    notes: null,
    ...overrides,
  };
}

function makeMovement(
  overrides: Partial<PensionMovementInput> = {}
): PensionMovementInput {
  return {
    id: "mov-1",
    planId: "plan-1",
    date: "2026-01-05",
    taxDate: "2026-01-05",
    type: "EMPLOYEE_CONTRIBUTION",
    amountBRL: 1000,
    employeeCostBRL: null,
    employerCostBRL: null,
    shares: null,
    quotaPrice: null,
    sharesSource: "AUTO_CVM",
    recurringPeriodKey: null,
    notes: null,
    ...overrides,
  };
}

describe("pension domain — CNPJ validation & formatting", () => {
  it("normalizes, validates checksum digits, and formats CNPJs", () => {
    expect(normalizeCnpj("11.222.333/0001-81")).toBe(VALID_CNPJ_1);
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj(VALID_CNPJ_2)).toBe(true);
    expect(isValidCnpj("11222333000182")).toBe(false); // bad check digit
    expect(isValidCnpj("11111111111111")).toBe(false); // repeated digits
    expect(isValidCnpj("123")).toBe(false);
    expect(formatCnpj(VALID_CNPJ_1)).toBe("11.222.333/0001-81");
  });
});

describe("pension domain — regressive IR table (Law 11.053/2004)", () => {
  it("evaluates exact day boundaries from 35% down to 10%", () => {
    expect(getPensionRegressiveIrRate(0)).toBe(0.35);
    expect(getPensionRegressiveIrRate(730)).toBe(0.35);
    expect(getPensionRegressiveIrRate(731)).toBe(0.3);
    expect(getPensionRegressiveIrRate(1460)).toBe(0.3);
    expect(getPensionRegressiveIrRate(1461)).toBe(0.25);
    expect(getPensionRegressiveIrRate(2190)).toBe(0.25);
    expect(getPensionRegressiveIrRate(2191)).toBe(0.2);
    expect(getPensionRegressiveIrRate(2920)).toBe(0.2);
    expect(getPensionRegressiveIrRate(2921)).toBe(0.15);
    expect(getPensionRegressiveIrRate(3650)).toBe(0.15);
    expect(getPensionRegressiveIrRate(3651)).toBe(0.1);
  });

  it("computes the next step-down date and returns null once at 10%", () => {
    const step = getNextRegressiveStepDown("2026-01-01", "2026-06-01");
    expect(step).not.toBeNull();
    expect(step?.nextRate).toBe(0.3);
    expect(step?.date).toBe("2028-01-02"); // 731 days after 2026-01-01

    const alreadyMin = getNextRegressiveStepDown("2015-01-01", "2026-06-01");
    expect(alreadyMin).toBeNull();
  });
});

describe("pension domain — quota resolution & recurring schedules", () => {
  it("resolves exact, prior carry-forward, and fallback earliest quota", () => {
    const map = {
      "2026-01-02": 10,
      "2026-01-05": 10.5,
      "2026-01-08": 11,
    };
    const sorted = Object.keys(map).sort();
    expect(resolveQuotaForDate(map, sorted, "2026-01-05")).toEqual({
      date: "2026-01-05",
      quota: 10.5,
    });
    // Weekend / holiday within 7-day window converts at next business day quota
    expect(resolveQuotaForDate(map, sorted, "2026-01-07")).toEqual({
      date: "2026-01-08",
      quota: 11,
    });
    // Past the latest available quote carries forward the latest known quota
    expect(resolveQuotaForDate(map, sorted, "2026-01-12")).toEqual({
      date: "2026-01-08",
      quota: 11,
    });
    // Before first available quote falls back to earliest known quote
    expect(resolveQuotaForDate(map, sorted, "2025-12-20")).toEqual({
      date: "2026-01-02",
      quota: 10,
    });
  });

  it("computes due recurring periods idempotently without duplicating existing period keys", () => {
    const plan = makePlan({
      autoContributionEnabled: true,
      autoContributionDay: 5,
      autoContributionStartDate: "2026-01-05",
      autoEmployeeAmountBRL: 1000,
      autoEmployerAmountBRL: 1000,
    });

    const existing: PensionMovementInput[] = [
      makeMovement({
        id: "m1",
        type: "EMPLOYEE_CONTRIBUTION",
        date: "2026-01-05",
        recurringPeriodKey: "2026-01",
      }),
      makeMovement({
        id: "m2",
        type: "EMPLOYER_CONTRIBUTION",
        date: "2026-01-05",
        recurringPeriodKey: "2026-01",
      }),
      // Feb has employee posted, missing employer
      makeMovement({
        id: "m3",
        type: "EMPLOYEE_CONTRIBUTION",
        date: "2026-02-05",
        recurringPeriodKey: "2026-02",
      }),
    ];

    const due = computeDueRecurringPeriods(plan, existing, "2026-03-10");
    expect(due).toHaveLength(2);
    expect(due[0]).toMatchObject({
      periodKey: "2026-02",
      missingEmployee: false,
      missingEmployer: true,
    });
    expect(due[1]).toMatchObject({
      periodKey: "2026-03",
      missingEmployee: true,
      missingEmployer: true,
    });

    // Before the contribution day of April -> April not due yet
    const dueBeforeDay = computeDueRecurringPeriods(
      plan,
      existing,
      "2026-04-04"
    );
    expect(dueBeforeDay.map((d) => d.periodKey)).toEqual([
      "2026-02",
      "2026-03",
    ]);
  });
});

describe("pension domain — PGBL 12% deduction thermometer", () => {
  it("counts strictly EMPLOYEE_CONTRIBUTION on PGBL plans and excludes employer match & VGBL", () => {
    const pgblAuto = makePlan({
      id: "pgbl-1",
      planType: "PGBL",
      autoContributionEnabled: true,
      autoContributionDay: 5,
      autoEmployeeAmountBRL: 1000,
      autoEmployerAmountBRL: 1000,
    });
    const vgbl = makePlan({
      id: "vgbl-1",
      planType: "VGBL",
      autoContributionEnabled: false,
    });

    const movements: PensionMovementInput[] = [
      // Jan–Oct employee contributions on PGBL: 10 * 1000 = 10,000
      ...Array.from({ length: 10 }).map((_, idx) =>
        makeMovement({
          id: `emp-${idx}`,
          planId: "pgbl-1",
          type: "EMPLOYEE_CONTRIBUTION",
          date: `2026-${String(idx + 1).padStart(2, "0")}-05`,
          amountBRL: 1000,
          recurringPeriodKey: `2026-${String(idx + 1).padStart(2, "0")}`,
        })
      ),
      // Employer match on PGBL: 10,000 -> MUST NOT count toward 12% cap!
      makeMovement({
        id: "er-1",
        planId: "pgbl-1",
        type: "EMPLOYER_CONTRIBUTION",
        date: "2026-05-05",
        amountBRL: 10000,
      }),
      // VGBL contribution -> MUST NOT count toward PGBL 12% cap!
      makeMovement({
        id: "vgbl-emp",
        planId: "vgbl-1",
        type: "EMPLOYEE_CONTRIBUTION",
        date: "2026-06-05",
        amountBRL: 5000,
      }),
    ];

    const benefit = computePgblTaxBenefitSummary({
      plans: [pgblAuto, vgbl],
      movements,
      annualTaxableIncomeBRL: 120000, // 12% cap = 14,400
      todayISO: "2026-10-15",
    });

    expect(benefit.hasPgblPlans).toBe(true);
    expect(benefit.deductibleCapBRL).toBe(14400);
    expect(benefit.employeeContributedYtdBRL).toBe(10000);
    expect(benefit.employerContributedYtdBRL).toBe(10000);
    // Nov & Dec scheduled auto contributions: 2 * 1000 = 2000
    expect(benefit.scheduledRemainingThisYearBRL).toBe(2000);
    expect(benefit.projectedYearEndEmployeeBRL).toBe(12000);
    expect(benefit.projectedGapToCapBRL).toBe(2400);
    // Estimated IR savings at 27.5% on projected R$ 12,000 = R$ 3,300
    expect(benefit.estimatedIrSavingsProjectedBRL).toBe(3300);
  });
});

describe("pension domain — multi-fund consolidation, FIFO tax lots, vesting & reconciliation", () => {
  it("consolidates 2 funds (1 active auto + 1 legacy accumulated), computes PGBL vs VGBL tax, FIFO redemptions, vesting, and reconciliation", () => {
    const fundActive = makePlan({
      id: "fund-active",
      name: "Icatu Fundo Ativo",
      planType: "PGBL",
      taxRegime: "REGRESSIVE",
      vestingPct: 50,
      fundCnpj: VALID_CNPJ_1,
      autoContributionEnabled: true,
      autoEmployeeAmountBRL: 1000,
      autoEmployerAmountBRL: 1000,
    });

    const fundLegacy = makePlan({
      id: "fund-legacy",
      name: "Icatu Fundo Acumulado",
      planType: "VGBL",
      taxRegime: "REGRESSIVE",
      vestingPct: 100,
      fundCnpj: VALID_CNPJ_2,
      autoContributionEnabled: false,
      autoEmployeeAmountBRL: null,
      autoEmployerAmountBRL: null,
    });

    const key1 = buildFundKey(VALID_CNPJ_1, "");
    const key2 = buildFundKey(VALID_CNPJ_2, "");

    const quotasByFundKey: Record<string, Record<string, number>> = {
      [key1]: {
        "2026-01-05": 10, // 100 employee shares + 100 employer shares
        "2026-06-05": 12, // +20% quota appreciation
      },
      [key2]: {
        "2026-01-05": 20, // initial balance 20,000 -> 1,000 shares
        "2026-06-05": 25, // +25% appreciation -> 25,000 gross
      },
    };

    const movements: PensionMovementInput[] = [
      makeMovement({
        id: "m-emp",
        planId: "fund-active",
        type: "EMPLOYEE_CONTRIBUTION",
        date: "2026-01-05",
        taxDate: "2026-01-05",
        amountBRL: 1000,
      }),
      makeMovement({
        id: "m-er",
        planId: "fund-active",
        type: "EMPLOYER_CONTRIBUTION",
        date: "2026-01-05",
        taxDate: "2026-01-05",
        amountBRL: 1000,
      }),
      // Small reconciliation +R$ 120 (+10 shares at quota 12) -> must NOT inflate contributed cost
      makeMovement({
        id: "m-rec",
        planId: "fund-active",
        type: "RECONCILIATION",
        date: "2026-06-05",
        amountBRL: 120,
      }),
      // Legacy VGBL fund with initial balance held > 10 years (10% regressive IR on gains only!)
      makeMovement({
        id: "m-leg-init",
        planId: "fund-legacy",
        type: "INITIAL_BALANCE",
        date: "2026-01-05",
        taxDate: "2015-01-01",
        amountBRL: 20000,
        employeeCostBRL: 12000,
        employerCostBRL: 8000,
      }),
      // Partial redemption of R$ 2,500 on 2026-06-05 (100 shares at quota 25)
      makeMovement({
        id: "m-leg-red",
        planId: "fund-legacy",
        type: "REDEMPTION",
        date: "2026-06-05",
        amountBRL: 2500,
      }),
    ];

    const dashboard = computePensionDashboard({
      plans: [fundActive, fundLegacy],
      movements,
      quotasByFundKey,
      syncMetaByFundKey: {},
      annualTaxableIncomeBRL: 200000,
      todayISO: "2026-06-05",
      ipcaAnnualPct: 4.5,
    });

    expect(dashboard.totals.activePlansCount).toBe(2);

    const activeSummary = dashboard.plans.find((p) => p.id === "fund-active")!;
    // Active fund: 100 + 100 + 10 = 210 shares @ R$ 12 = R$ 2,520 gross
    expect(activeSummary.totalShares).toBeCloseTo(210, 4);
    expect(activeSummary.grossBalanceBRL).toBeCloseTo(2520, 2);
    // Contributed stays 1000 + 1000 = 2000 (reconciliation excluded)
    expect(activeSummary.employeeContributedBRL).toBe(1000);
    expect(activeSummary.employerContributedBRL).toBe(1000);
    // Reconciliation scales existing lots proportionally (105 employee + 105 employer shares @ R$ 12 = 1260 each)
    // Vesting 50% on employer portion (1260 * 0.5 = 630 unvested -> 1890 vested)
    expect(activeSummary.unvestedEmployerBRL).toBeCloseTo(630, 2);
    expect(activeSummary.vestedBalanceBRL).toBeCloseTo(1890, 2);
    // PGBL regressive < 2y -> 35% tax on total gross (2520 * 0.35 = 882)
    expect(activeSummary.estimatedTaxBRL).toBeCloseTo(882, 2);
    expect(activeSummary.netBalanceBRL).toBeCloseTo(1638, 2);

    const legacySummary = dashboard.plans.find((p) => p.id === "fund-legacy")!;
    // Legacy fund: 1,000 - 100 redeemed = 900 shares @ R$ 25 = R$ 22,500 gross
    expect(legacySummary.totalShares).toBeCloseTo(900, 4);
    expect(legacySummary.grossBalanceBRL).toBeCloseTo(22500, 2);
    // Remaining cost basis after 10% FIFO redemption: 18,000 (gain = 4,500)
    // VGBL > 10y -> 10% tax ONLY on gains (4,500 * 0.10 = 450)
    expect(legacySummary.estimatedTaxBRL).toBeCloseTo(450, 2);
    expect(legacySummary.netBalanceBRL).toBeCloseTo(22050, 2);

    // Consolidated totals
    expect(dashboard.totals.grossBalanceBRL).toBeCloseTo(25020, 2);
    expect(dashboard.totals.netBalanceBRL).toBeCloseTo(23688, 2);

    // Home summary + aggregated chart series
    const home = buildPensionHomeSummary(dashboard);
    expect(home.activePlansCount).toBe(2);
    expect(home.grossBalanceBRL).toBeCloseTo(25020, 2);

    const series = aggregatePensionHistorySeries(dashboard.dailySeries, "ALL");
    expect(series.length).toBeGreaterThan(0);
    expect(series[series.length - 1].grossBalanceBRL).toBeCloseTo(25020, 2);
  });

  it("preserves explicit employerCostBRL attribution and vesting on PORTABILITY_IN", () => {
    const plan = makePlan({
      id: "plan-icatu",
      name: "ICATU SEG FIC CORPORATE RF",
      planType: "PGBL",
      taxRegime: "REGRESSIVE",
      isCorporate: true,
      vestingPct: 50,
    });

    const movements: PensionMovementInput[] = [
      // Employer-origin internal portability (BÁSICA EMPR.)
      makeMovement({
        id: "port-empr",
        planId: "plan-icatu",
        type: "PORTABILITY_IN",
        date: "2025-02-11",
        taxDate: "2024-12-13",
        amountBRL: 2321.88,
        employeeCostBRL: 0,
        employerCostBRL: 2321.88,
        shares: 1523.01654723,
        quotaPrice: 1.5245271,
        sharesSource: "USER_EXACT",
      }),
      // Participant-origin internal portability (BÁSICA PARTICIP.)
      makeMovement({
        id: "port-part",
        planId: "plan-icatu",
        type: "PORTABILITY_IN",
        date: "2025-02-04",
        taxDate: "2024-12-13",
        amountBRL: 2322.83,
        employeeCostBRL: 2322.83,
        employerCostBRL: 0,
        shares: 1527.19118664,
        quotaPrice: 1.5209818,
        sharesSource: "USER_EXACT",
      }),
    ];

    const dashboard = computePensionDashboard({
      plans: [plan],
      movements,
      quotasByFundKey: {
        [buildFundKey(plan.fundCnpj!, plan.fundSubClassId)]: {
          "2025-02-04": 1.5209818,
          "2025-02-11": 1.5245271,
          "2025-05-30": 1.6,
        },
      },
      syncMetaByFundKey: {},
      annualTaxableIncomeBRL: null,
      todayISO: "2025-05-30",
      ipcaAnnualPct: 4.5,
    });

    const summary = dashboard.plans[0];
    expect(summary.employeeContributedBRL).toBeCloseTo(2322.83, 2);
    expect(summary.employerContributedBRL).toBeCloseTo(2321.88, 2);
    // Employer lot at quota 1.60 = 1523.01654723 * 1.6 = 2436.82647557 -> 50% unvested = 1218.41
    expect(summary.unvestedEmployerBRL).toBeCloseTo(1218.41, 2);
    expect(summary.vestedBalanceBRL).toBeCloseTo(
      summary.grossBalanceBRL - summary.unvestedEmployerBRL,
      2
    );
  });
});
