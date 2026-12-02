import { describe, expect, it } from "vitest";
import {
  aggregateSavingsEvolution,
  buildSavingsEvolutionDays,
  getDefaultSavingsEvolutionGranularity,
  getSavingsGoalColor,
} from "@/lib/domain/savings-evolution";
import type { SavingsGoalInput, SavingsMovementInput } from "@/lib/domain/savings";
import { THEME_IDS } from "@/lib/themes";

function makeGoal(
  overrides: Partial<SavingsGoalInput> & { id: string; name: string }
): SavingsGoalInput {
  return {
    targetAmount: null,
    targetDate: null,
    isEmergencyReserve: false,
    isClosed: false,
    sortOrder: 0,
    ...overrides,
  };
}

function makeMovement(
  overrides: Partial<SavingsMovementInput> & {
    id: string;
    goalId: string;
    date: string;
    signedAmount: number;
  }
): SavingsMovementInput {
  return {
    vehicleId: "veh-1",
    type: "DEPOSIT",
    transferGroupId: null,
    notes: null,
    ...overrides,
  };
}

describe("savings-evolution domain engine", () => {
  it("returns empty series and zero KPIs when there are no movements", () => {
    const goals = [
      makeGoal({ id: "g1", name: "Reserva", isEmergencyReserve: true }),
    ];

    const result = aggregateSavingsEvolution({
      goals,
      movements: [],
      range: "ALL",
      granularity: "MONTHLY",
      referenceDate: new Date("2026-06-15T12:00:00Z"),
    });

    expect(result.series).toEqual([]);
    expect(result.kpis.currentBalanceBRL).toBe(0);
    expect(result.kpis.periodDeltaBRL).toBe(0);
    expect(result.kpis.periodDeltaPct).toBeNull();
    expect(result.firstMovementDate).toBeNull();
  });

  it("tracks deposits, withdrawals, yields, and transfers across total and per-goal balances", () => {
    const goals = [
      makeGoal({
        id: "reserve",
        name: "Reserva de Emergência",
        isEmergencyReserve: true,
        sortOrder: 0,
      }),
      makeGoal({
        id: "trip",
        name: "Viagem",
        targetAmount: 10000,
        sortOrder: 1,
      }),
    ];

    const movements: SavingsMovementInput[] = [
      makeMovement({
        id: "m1",
        goalId: "reserve",
        date: "2026-01-10T12:00:00Z",
        type: "DEPOSIT",
        signedAmount: 5000,
      }),
      makeMovement({
        id: "m2",
        goalId: "trip",
        date: "2026-01-10T12:00:00Z",
        type: "DEPOSIT",
        signedAmount: 1000,
      }),
      // Monthly yield on Reserve
      makeMovement({
        id: "m3",
        goalId: "reserve",
        date: "2026-02-01T12:00:00Z",
        type: "YIELD_ADJUSTMENT",
        signedAmount: 50,
      }),
      // Paired transfer from Reserve -> Trip (net 0 on total, -1000 / +1000 per goal)
      makeMovement({
        id: "m4",
        goalId: "reserve",
        date: "2026-02-15T12:00:00Z",
        type: "TRANSFER_OUT",
        signedAmount: -1000,
        transferGroupId: "tr-1",
      }),
      makeMovement({
        id: "m5",
        goalId: "trip",
        date: "2026-02-15T12:00:00Z",
        type: "TRANSFER_IN",
        signedAmount: 1000,
        transferGroupId: "tr-1",
      }),
      // Same-goal cross-vehicle transfer (net 0 on both goal and total)
      makeMovement({
        id: "m6",
        goalId: "reserve",
        vehicleId: "veh-1",
        date: "2026-02-20T12:00:00Z",
        type: "TRANSFER_OUT",
        signedAmount: -500,
        transferGroupId: "tr-2",
      }),
      makeMovement({
        id: "m7",
        goalId: "reserve",
        vehicleId: "veh-2",
        date: "2026-02-20T12:00:00Z",
        type: "TRANSFER_IN",
        signedAmount: 500,
        transferGroupId: "tr-2",
      }),
      // Withdrawal from Trip
      makeMovement({
        id: "m8",
        goalId: "trip",
        date: "2026-03-05T12:00:00Z",
        type: "WITHDRAWAL",
        signedAmount: -400,
      }),
    ];

    const result = aggregateSavingsEvolution({
      goals,
      movements,
      range: "ALL",
      granularity: "MONTHLY",
      referenceDate: new Date("2026-03-20T12:00:00Z"),
    });

    // Jan, Feb, Mar monthly snapshots
    expect(result.series).toHaveLength(3);
    expect(result.series.map((p) => p.label)).toEqual([
      "Jan/26",
      "Fev/26",
      "Mar/26",
    ]);

    // Jan end: Reserve 5000, Trip 1000 -> Total 6000
    expect(result.series[0].totalBalanceBRL).toBe(6000);
    expect(result.series[0].byGoal).toEqual({ reserve: 5000, trip: 1000 });

    // Feb end: Reserve 4050 (5000 + 50 - 1000), Trip 2000 (1000 + 1000) -> Total 6050
    expect(result.series[1].totalBalanceBRL).toBe(6050);
    expect(result.series[1].totalNetDepositsBRL).toBe(6000);
    expect(result.series[1].totalYieldBRL).toBe(50);
    expect(result.series[1].byGoal).toEqual({ reserve: 4050, trip: 2000 });

    // Mar end: Reserve 4050, Trip 1600 -> Total 5650
    expect(result.series[2].totalBalanceBRL).toBe(5650);
    expect(result.series[2].totalNetDepositsBRL).toBe(5600);
    expect(result.series[2].totalYieldBRL).toBe(50);
    expect(result.series[2].byGoal).toEqual({ reserve: 4050, trip: 1600 });

    expect(result.kpis.currentBalanceBRL).toBe(5650);
    expect(result.kpis.totalNetDepositsBRL).toBe(5600);
    expect(result.kpis.totalYieldBRL).toBe(50);
    expect(result.kpis.hasYieldHistory).toBe(true);
    expect(result.kpis.isSubPeriod).toBe(false);

    // Shares sum to 100%
    const reserveBreakdown = result.goalBreakdowns.find(
      (b) => b.goalId === "reserve"
    );
    const tripBreakdown = result.goalBreakdowns.find(
      (b) => b.goalId === "trip"
    );
    expect(reserveBreakdown?.currentBalanceBRL).toBe(4050);
    expect(tripBreakdown?.currentBalanceBRL).toBe(1600);
    expect(
      (reserveBreakdown?.sharePct ?? 0) + (tripBreakdown?.sharePct ?? 0)
    ).toBeCloseTo(100, 1);
  });

  it("computes accurate sub-period KPIs using the baseline day right before rangeStart", () => {
    const goals = [makeGoal({ id: "g1", name: "Reserva", isEmergencyReserve: true })];
    const movements: SavingsMovementInput[] = [
      makeMovement({
        id: "m1",
        goalId: "g1",
        date: "2025-10-01T12:00:00Z",
        type: "DEPOSIT",
        signedAmount: 10000,
      }),
      makeMovement({
        id: "m2",
        goalId: "g1",
        date: "2026-01-15T12:00:00Z",
        type: "DEPOSIT",
        signedAmount: 2000,
      }),
      makeMovement({
        id: "m3",
        goalId: "g1",
        date: "2026-02-15T12:00:00Z",
        type: "YIELD_ADJUSTMENT",
        signedAmount: 500,
      }),
    ];

    const ytd = aggregateSavingsEvolution({
      goals,
      movements,
      range: "YTD",
      granularity: "MONTHLY",
      referenceDate: new Date("2026-03-10T12:00:00Z"),
    });

    expect(ytd.kpis.isSubPeriod).toBe(true);
    expect(ytd.kpis.periodStartBalanceBRL).toBe(10000);
    expect(ytd.kpis.currentBalanceBRL).toBe(12500);
    expect(ytd.kpis.periodDeltaBRL).toBe(2500);
    expect(ytd.kpis.periodDeltaPct).toBe(25);
    expect(ytd.kpis.periodNetDepositsBRL).toBe(2000);
    expect(ytd.kpis.periodYieldBRL).toBe(500);
    expect(ytd.kpis.totalNetDepositsBRL).toBe(12000);
    expect(ytd.kpis.totalYieldBRL).toBe(500);
    expect(ytd.series.map((p) => p.label)).toEqual(["Jan/26", "Fev/26", "Mar/26"]);
  });

  it("filters to a single goal or subset and excludes closed goals unless requested", () => {
    const goals = [
      makeGoal({ id: "g1", name: "Reserva", isEmergencyReserve: true, sortOrder: 0 }),
      makeGoal({ id: "g2", name: "Carro", sortOrder: 1 }),
      makeGoal({ id: "g3", name: "Viagem Antiga", isClosed: true, sortOrder: 2 }),
      makeGoal({ id: "g4", name: "Vazia", sortOrder: 3 }),
    ];
    const movements: SavingsMovementInput[] = [
      makeMovement({ id: "m1", goalId: "g1", date: "2026-01-05T12:00:00Z", signedAmount: 4000 }),
      makeMovement({ id: "m2", goalId: "g2", date: "2026-01-05T12:00:00Z", signedAmount: 2000 }),
      makeMovement({ id: "m3", goalId: "g3", date: "2026-01-05T12:00:00Z", signedAmount: 3000 }),
      makeMovement({ id: "m4", goalId: "g3", date: "2026-02-01T12:00:00Z", type: "WITHDRAWAL", signedAmount: -3000 }),
    ];

    // Default: active goals only, omits g4 (no movements) from plotted activeGoals
    const allActive = aggregateSavingsEvolution({
      goals,
      movements,
      range: "ALL",
      granularity: "MONTHLY",
      referenceDate: new Date("2026-02-10T12:00:00Z"),
    });
    expect(allActive.eligibleGoals.map((g) => g.id)).toEqual(["g1", "g2", "g4"]);
    expect(allActive.activeGoals.map((g) => g.id)).toEqual(["g1", "g2"]);
    expect(allActive.series[0].totalBalanceBRL).toBe(6000);
    expect(allActive.series[1].totalBalanceBRL).toBe(6000);

    // Include closed goals: Jan peak shows 9000, Feb shows 6000 after g3 withdrawal
    const withClosed = aggregateSavingsEvolution({
      goals,
      movements,
      includeClosedGoals: true,
      range: "ALL",
      granularity: "MONTHLY",
      referenceDate: new Date("2026-02-10T12:00:00Z"),
    });
    expect(withClosed.activeGoals.map((g) => g.id)).toEqual(["g1", "g2", "g3"]);
    expect(withClosed.series[0].totalBalanceBRL).toBe(9000);
    expect(withClosed.series[1].totalBalanceBRL).toBe(6000);

    // Filter single goal g2
    const singleGoal = aggregateSavingsEvolution({
      goals,
      movements,
      selectedGoalIds: ["g2"],
      range: "ALL",
      granularity: "MONTHLY",
      referenceDate: new Date("2026-02-10T12:00:00Z"),
    });
    expect(singleGoal.activeGoals.map((g) => g.id)).toEqual(["g2"]);
    expect(singleGoal.kpis.currentBalanceBRL).toBe(2000);
  });

  it("clamps negative balances in byGoalStacked while keeping signed values in byGoal", () => {
    const goals = [makeGoal({ id: "g1", name: "Teste" })];
    const movements: SavingsMovementInput[] = [
      makeMovement({
        id: "m1",
        goalId: "g1",
        date: "2026-03-01T12:00:00Z",
        type: "WITHDRAWAL",
        signedAmount: -200,
      }),
      makeMovement({
        id: "m2",
        goalId: "g1",
        date: "2026-03-03T12:00:00Z",
        type: "DEPOSIT",
        signedAmount: 500,
      }),
    ];

    const res = aggregateSavingsEvolution({
      goals,
      movements,
      range: "ALL",
      granularity: "DAILY",
      referenceDate: new Date("2026-03-03T12:00:00Z"),
    });

    expect(res.series).toHaveLength(3);
    expect(res.kpis.hasNegativeBalanceInRange).toBe(true);
    expect(res.series[0].byGoal.g1).toBe(-200);
    expect(res.series[0].byGoalStacked.g1).toBe(0);
    expect(res.series[2].byGoal.g1).toBe(300);
    expect(res.series[2].byGoalStacked.g1).toBe(300);
  });

  it("picks DAILY default for short history and MONTHLY for >= 4 calendar months", () => {
    expect(
      getDefaultSavingsEvolutionGranularity(
        [{ date: "2026-02-01T12:00:00Z" }],
        new Date("2026-03-15T12:00:00Z")
      )
    ).toBe("DAILY");

    expect(
      getDefaultSavingsEvolutionGranularity(
        [{ date: "2025-11-01T12:00:00Z" }],
        new Date("2026-03-15T12:00:00Z")
      )
    ).toBe("MONTHLY");
  });

  it("produces valid hex colors across all 5 themes for both reserve and regular goals", () => {
    for (const theme of THEME_IDS) {
      const reserveColor = getSavingsGoalColor(
        { isEmergencyReserve: true },
        0,
        theme
      );
      expect(reserveColor).toMatch(/^#[0-9a-f]{6}$/i);

      for (let idx = 0; idx < 12; idx++) {
        const goalColor = getSavingsGoalColor(
          { isEmergencyReserve: false },
          idx,
          theme
        );
        expect(goalColor).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it("builds daily series up to future movement date if latest movement is after referenceDate", () => {
    const days = buildSavingsEvolutionDays({
      goals: [makeGoal({ id: "g1", name: "Meta" })],
      movements: [
        makeMovement({
          id: "m1",
          goalId: "g1",
          date: "2026-05-10T12:00:00Z",
          signedAmount: 100,
        }),
      ],
      referenceDate: new Date("2026-05-01T12:00:00Z"),
    });
    expect(days).toHaveLength(1);
    expect(days[0].date).toBe("2026-05-10");
    expect(days[0].byGoal.g1.balanceBRL).toBe(100);
  });
});
