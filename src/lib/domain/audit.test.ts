import { describe, expect, it } from "vitest";
import {
  type AssetSnapshot,
  type GoalSnapshot,
  type TransactionSnapshot,
  buildEventSummary,
  buildRevertDescription,
  buildUndoRedoEntrySummary,
  computeAuditDiffs,
  computeGlobalUndoRedoStacks,
  evaluateRevertEligibility,
  resolveEntityRevertibleTips,
} from "./audit";

const baseAsset: AssetSnapshot = {
  id: "asset-1",
  ticker: "PETR4",
  assetClass: "BR_STOCK",
  sector: "Petróleo",
  currency: "BRL",
  targetPctInClass: 10,
  priceMode: "AUTO_YAHOO",
  manualPrice: null,
  isActive: true,
};

const baseTx: TransactionSnapshot = {
  id: "tx-1",
  assetId: "asset-1",
  assetTicker: "PETR4",
  assetClass: "BR_STOCK",
  currency: "BRL",
  date: "2026-10-15T12:00:00.000Z",
  type: "BUY",
  quantity: 10,
  unitPrice: 35.5,
  totalAmount: 355,
  notes: "Aporte mensal",
};

const baseGoal: GoalSnapshot = {
  id: "goal-1",
  fixedIncomePct: 10,
  variableIncomePct: 90,
  brazilPct: 60,
  usaPct: 40,
  brStocksPct: 70,
  brFiisPct: 30,
  usStocksPct: 70,
  usReitsPct: 30,
};

describe("computeAuditDiffs", () => {
  it("retorna apenas os campos alterados na edição de um ativo", () => {
    const after: AssetSnapshot = {
      ...baseAsset,
      sector: "Energia",
      targetPctInClass: 15,
    };

    const diffs = computeAuditDiffs("ASSET", baseAsset, after);
    expect(diffs.map((d) => d.key)).toEqual(["sector", "targetPctInClass"]);
    expect(diffs[0]).toMatchObject({
      label: "Setor",
      before: "Petróleo",
      after: "Energia",
    });
    expect(diffs[1]).toMatchObject({
      label: "Meta na classe",
      before: "10,0%",
      after: "15,0%",
    });
  });

  it("inclui contagem de lançamentos em cascata ao excluir um ativo", () => {
    const deletedAsset: AssetSnapshot = {
      ...baseAsset,
      cascadeTransactions: [baseTx],
    };

    const diffs = computeAuditDiffs("ASSET", deletedAsset, null);
    const cascadeField = diffs.find((d) => d.key === "cascadeTransactions");
    expect(cascadeField).toMatchObject({
      label: "Lançamentos vinculados",
      before: "1 lançamento",
      after: null,
    });
  });

  it("mascara campos sensíveis de lançamento quando isPrivate é true", () => {
    const diffs = computeAuditDiffs("TRANSACTION", null, baseTx, {
      isPrivate: true,
    });

    const qty = diffs.find((d) => d.key === "quantity");
    const total = diffs.find((d) => d.key === "totalAmount");
    const ticker = diffs.find((d) => d.key === "assetTicker");

    expect(qty?.after).toBe("••••");
    expect(total?.after).toBe("R$ •••••");
    expect(ticker?.after).toBe("PETR4");
  });

  it("retorna apenas percentuais alterados na edição de objetivos", () => {
    const afterGoal: GoalSnapshot = {
      ...baseGoal,
      fixedIncomePct: 20,
      variableIncomePct: 80,
    };

    const diffs = computeAuditDiffs("GOAL", baseGoal, afterGoal);
    expect(diffs.map((d) => d.key)).toEqual([
      "fixedIncomePct",
      "variableIncomePct",
    ]);
    expect(diffs[0]).toMatchObject({
      label: "Renda Fixa",
      before: "10,0%",
      after: "20,0%",
    });
  });

  it("emite diffs de bandas de tolerância em GOAL e de tese/revisão em ASSET de forma retrocompatível", () => {
    const goalBefore: GoalSnapshot = {
      ...baseGoal,
      rebalanceAbsBandPp: 5,
      rebalanceRelBandPct: 25,
    };
    const goalAfter: GoalSnapshot = {
      ...goalBefore,
      rebalanceAbsBandPp: 4,
      rebalanceRelBandPct: 20,
    };
    const goalDiffs = computeAuditDiffs("GOAL", goalBefore, goalAfter);
    expect(goalDiffs.map((d) => d.key)).toEqual([
      "rebalanceAbsBandPp",
      "rebalanceRelBandPct",
    ]);
    expect(goalDiffs[0]).toMatchObject({
      label: "Banda absoluta",
      before: "±5,0 pp",
      after: "±4,0 pp",
    });

    const assetAfter: AssetSnapshot = {
      ...baseAsset,
      thesisStatus: "HOLD_ONLY",
      thesisSummary: "Aguardar resultado do 4T",
      lastReviewedAt: "2026-11-29",
    };
    const assetDiffs = computeAuditDiffs("ASSET", baseAsset, assetAfter);
    expect(assetDiffs.map((d) => d.key)).toEqual([
      "thesisStatus",
      "thesisSummary",
      "lastReviewedAt",
    ]);
    expect(assetDiffs[0]).toMatchObject({
      label: "Status da tese",
      after: "Quarentena",
    });
  });
});

describe("buildEventSummary & buildRevertDescription", () => {
  it("gera resumo legível respeitando modo privacidade", () => {
    const visible = buildEventSummary(
      "TRANSACTION",
      "CREATE",
      "PETR4",
      null,
      baseTx,
      false
    );
    const hidden = buildEventSummary(
      "TRANSACTION",
      "CREATE",
      "PETR4",
      null,
      baseTx,
      true
    );

    expect(visible).toContain("Compra");
    expect(visible).toContain("PETR4");
    expect(visible).toContain("355,00");
    expect(hidden).toContain("••••");
    expect(hidden).not.toContain("355,00");
  });

  it("descreve restauração em cascata ao reverter exclusão de ativo", () => {
    const desc = buildRevertDescription(
      "ASSET",
      { ...baseAsset, cascadeTransactions: [baseTx, { ...baseTx, id: "tx-2" }] },
      null
    );
    expect(desc).toContain("Restaurar o ativo PETR4");
    expect(desc).toContain("2 lançamentos");
  });
});

describe("evaluateRevertEligibility", () => {
  it("bloqueia evento já revertido", () => {
    const res = evaluateRevertEligibility({
      entityType: "ASSET",
      action: "UPDATE",
      beforeState: baseAsset,
      afterState: { ...baseAsset, targetPctInClass: 20 },
      isLatestForEntity: false,
      isReverted: true,
      currentEntityExists: true,
    });
    expect(res.canRevert).toBe(false);
    expect(res.reason).toContain("já foi revertido");
  });

  it("bloqueia quando existe alteração mais recente no mesmo item", () => {
    const res = evaluateRevertEligibility({
      entityType: "ASSET",
      action: "UPDATE",
      beforeState: baseAsset,
      afterState: { ...baseAsset, targetPctInClass: 20 },
      isLatestForEntity: false,
      isReverted: false,
      currentEntityExists: true,
    });
    expect(res.canRevert).toBe(false);
    expect(res.reason).toContain("mais recente");
  });

  it("bloqueia reversão da criação inicial de objetivos", () => {
    const res = evaluateRevertEligibility({
      entityType: "GOAL",
      action: "CREATE",
      beforeState: null,
      afterState: baseGoal,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: true,
    });
    expect(res.canRevert).toBe(false);
    expect(res.reason).toContain("objetivo inicial");
  });

  it("bloqueia reversão de criação de ativo quando há lançamentos vinculados", () => {
    const res = evaluateRevertEligibility({
      entityType: "ASSET",
      action: "CREATE",
      beforeState: null,
      afterState: baseAsset,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: true,
      currentAssetTransactionIds: ["tx-1"],
    });
    expect(res.canRevert).toBe(false);
    expect(res.reason).toContain("lançamentos vinculados");
  });

  it("permite desfazer uma restauração de ativo quando os lançamentos são os mesmos restaurados", () => {
    const res = evaluateRevertEligibility({
      entityType: "ASSET",
      action: "REVERT",
      beforeState: null,
      afterState: { ...baseAsset, cascadeTransactions: [baseTx] },
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: true,
      currentAssetTransactionIds: ["tx-1"],
    });
    expect(res.canRevert).toBe(true);
  });

  it("bloqueia desfazer restauração de ativo se novo lançamento foi adicionado depois", () => {
    const res = evaluateRevertEligibility({
      entityType: "ASSET",
      action: "REVERT",
      beforeState: null,
      afterState: { ...baseAsset, cascadeTransactions: [baseTx] },
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: true,
      currentAssetTransactionIds: ["tx-1", "tx-2"],
    });
    expect(res.canRevert).toBe(false);
    expect(res.reason).toContain("lançamentos vinculados");
  });

  it("bloqueia restaurar ativo excluído quando há conflito de ticker", () => {
    const res = evaluateRevertEligibility({
      entityType: "ASSET",
      action: "DELETE",
      beforeState: baseAsset,
      afterState: null,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: false,
      tickerConflictExists: true,
    });
    expect(res.canRevert).toBe(false);
    expect(res.reason).toContain("PETR4");
  });

  it("bloqueia restaurar lançamento excluído quando ativo pai não existe", () => {
    const res = evaluateRevertEligibility({
      entityType: "TRANSACTION",
      action: "DELETE",
      beforeState: baseTx,
      afterState: null,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: false,
      parentAssetExists: false,
    });
    expect(res.canRevert).toBe(false);
    expect(res.reason).toContain("não existe mais");
  });

  it("permite reverter exclusão de lançamento quando ativo pai existe", () => {
    const res = evaluateRevertEligibility({
      entityType: "TRANSACTION",
      action: "DELETE",
      beforeState: baseTx,
      afterState: null,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: false,
      parentAssetExists: true,
    });
    expect(res.canRevert).toBe(true);
  });

  it("calcula diffs e bloqueia reversão de SECTOR_GOAL com ativos vinculados ou conflito de nome", () => {
    const beforeSector = {
      id: "sg1",
      assetClass: "BR_STOCK" as const,
      name: "Energia",
      targetPct: 7,
    };
    const afterSector = {
      id: "sg1",
      assetClass: "BR_STOCK" as const,
      name: "Energia Elétrica",
      targetPct: 10,
    };

    const diffs = computeAuditDiffs("SECTOR_GOAL", beforeSector, afterSector);
    expect(diffs.map((d) => d.key)).toEqual(["name", "targetPct"]);

    const summary = buildEventSummary(
      "SECTOR_GOAL",
      "CREATE",
      "Energia (Ação)",
      null,
      beforeSector
    );
    expect(summary).toContain("Novo setor: Energia");

    const blockedDeleteCreate = evaluateRevertEligibility({
      entityType: "SECTOR_GOAL",
      action: "CREATE",
      beforeState: null,
      afterState: beforeSector,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: true,
      sectorHasLinkedAssets: true,
    });
    expect(blockedDeleteCreate.canRevert).toBe(false);
    expect(blockedDeleteCreate.reason).toContain("ativos vinculados");

    const blockedConflict = evaluateRevertEligibility({
      entityType: "SECTOR_GOAL",
      action: "DELETE",
      beforeState: beforeSector,
      afterState: null,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: false,
      sectorNameConflictExists: true,
    });
    expect(blockedConflict.canRevert).toBe(false);
    expect(blockedConflict.reason).toContain("Energia");

    const allowedUpdateRevert = evaluateRevertEligibility({
      entityType: "SECTOR_GOAL",
      action: "UPDATE",
      beforeState: beforeSector,
      afterState: afterSector,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: true,
      sectorNameConflictExists: false,
    });
    expect(allowedUpdateRevert.canRevert).toBe(true);
  });

  it("gera diffs, resumos mascarados e regras de reversão para SAVINGS_GOAL e SAVINGS_MOVEMENT (incluindo transferência)", () => {
    const goalBefore = {
      id: "sg-1",
      name: "Reserva de Emergência",
      targetAmount: 100000,
      targetDate: "2028-07-01",
      isEmergencyReserve: true,
      isClosed: false,
      sortOrder: 0,
    };
    const goalAfter = {
      ...goalBefore,
      targetAmount: 120000,
      isClosed: false,
    };

    const goalDiffs = computeAuditDiffs("SAVINGS_GOAL", goalBefore, goalAfter, {
      isPrivate: true,
    });
    expect(goalDiffs).toHaveLength(1);
    expect(goalDiffs[0]).toMatchObject({
      key: "targetAmount",
      before: "R$ •••••",
      after: "R$ •••••",
      sensitive: true,
    });

    const blockedGoalCreateRevert = evaluateRevertEligibility({
      entityType: "SAVINGS_GOAL",
      action: "CREATE",
      beforeState: null,
      afterState: goalAfter,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: true,
      savingsGoalHasMovements: true,
    });
    expect(blockedGoalCreateRevert.canRevert).toBe(false);
    expect(blockedGoalCreateRevert.reason).toContain("movimentações");

    const transferSnap = {
      id: "mov-out",
      goalId: "sg-1",
      goalName: "Fundo Gatos",
      vehicleId: "v-1",
      vehicleName: "Tesouro Selic 2031",
      date: "2026-10-01T12:00:00.000Z",
      type: "TRANSFER_OUT" as const,
      signedAmount: -500,
      transferGroupId: "tr-1",
      notes: "Remanejamento",
      counterpart: {
        id: "mov-in",
        goalId: "sg-2",
        goalName: "Fundo reforma",
        vehicleId: "v-1",
        vehicleName: "Tesouro Selic 2031",
        date: "2026-10-01T12:00:00.000Z",
        type: "TRANSFER_IN" as const,
        signedAmount: 500,
        transferGroupId: "tr-1",
        notes: "Remanejamento",
      },
    };

    const summary = buildEventSummary(
      "SAVINGS_MOVEMENT",
      "CREATE",
      "Fundo Gatos → Fundo reforma",
      null,
      transferSnap
    );
    expect(summary).toContain("Transferência: Fundo Gatos → Fundo reforma");

    const desc = buildRevertDescription("SAVINGS_MOVEMENT", null, transferSnap);
    expect(desc).toContain("Fundo Gatos");
    expect(desc).toContain("Fundo reforma");

    const blockedRestoreMissingParent = evaluateRevertEligibility({
      entityType: "SAVINGS_MOVEMENT",
      action: "DELETE",
      beforeState: transferSnap,
      afterState: null,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: false,
      savingsParentsExist: false,
    });
    expect(blockedRestoreMissingParent.canRevert).toBe(false);
  });

  it("computes diffs, summaries, and revert eligibility for PENSION_PLAN and PENSION_MOVEMENT", () => {
    const planBefore = {
      id: "pp-1",
      name: "Icatu PGBL",
      institution: "Icatu Seguros",
      planType: "PGBL" as const,
      taxRegime: "REGRESSIVE" as const,
      isCorporate: true,
      employerName: "Empresa X",
      vestingPct: 50,
      fundCnpj: "11222333000181",
      fundSubClassId: "",
      fundName: "ICATU FI",
      priceMode: "AUTO_CVM" as const,
      manualQuotaPrice: null,
      autoContributionEnabled: true,
      recurrenceMode: "AUTO_POST" as const,
      autoContributionDay: 5,
      autoEmployeeAmountBRL: 1000,
      autoEmployerAmountBRL: 1000,
      autoContributionStartDate: "2026-01-01T12:00:00.000Z",
      isArchived: false,
      notes: null,
    };
    const planAfter = {
      ...planBefore,
      vestingPct: 100,
      autoEmployeeAmountBRL: 1200,
    };

    const diffs = computeAuditDiffs("PENSION_PLAN", planBefore, planAfter);
    expect(diffs.map((d) => d.key)).toEqual([
      "autoEmployeeAmountBRL",
      "vestingPct",
    ]);

    const maskedDiffs = computeAuditDiffs(
      "PENSION_PLAN",
      planBefore,
      planAfter,
      { isPrivate: true }
    );
    expect(
      maskedDiffs.find((d) => d.key === "autoEmployeeAmountBRL")?.after
    ).toBe("R$ •••••");

    const movSnap = {
      id: "pm-1",
      planId: "pp-1",
      planName: "Icatu PGBL",
      date: "2026-11-05T12:00:00.000Z",
      taxDate: "2026-11-05T12:00:00.000Z",
      type: "EMPLOYER_CONTRIBUTION" as const,
      amountBRL: 1000,
      employeeCostBRL: null,
      employerCostBRL: null,
      shares: null,
      quotaPrice: null,
      sharesSource: "AUTO_CVM" as const,
      recurringPeriodKey: "2026-11",
      notes: null,
    };

    const movSummary = buildEventSummary(
      "PENSION_MOVEMENT",
      "CREATE",
      "Icatu PGBL (Match empresa)",
      null,
      movSnap
    );
    expect(movSummary).toContain("Match empresa");
    expect(movSummary).toContain("Icatu PGBL");

    const blockedPlanRevert = evaluateRevertEligibility({
      entityType: "PENSION_PLAN",
      action: "CREATE",
      beforeState: null,
      afterState: planBefore,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: true,
      pensionPlanHasMovements: true,
    });
    expect(blockedPlanRevert.canRevert).toBe(false);

    const blockedMovRestore = evaluateRevertEligibility({
      entityType: "PENSION_MOVEMENT",
      action: "DELETE",
      beforeState: movSnap,
      afterState: null,
      isLatestForEntity: true,
      isReverted: false,
      currentEntityExists: false,
      pensionParentPlanExists: false,
    });
    expect(blockedMovRestore.canRevert).toBe(false);
  });
});

describe("resolveEntityRevertibleTips", () => {
  it("tracks sequential multi-step undo and redo tips on the same entity", () => {
    expect(
      resolveEntityRevertibleTips([
        { id: "e1", action: "CREATE", revertsEventId: null },
        { id: "e2", action: "UPDATE", revertsEventId: null },
        { id: "e3", action: "UPDATE", revertsEventId: null },
      ])
    ).toEqual({ undoTipId: "e3", redoTipId: null });

    // Undo #1 (e3 -> r1): e2 becomes undo tip and r1 becomes redo tip
    expect(
      resolveEntityRevertibleTips([
        { id: "e1", action: "CREATE", revertsEventId: null },
        { id: "e2", action: "UPDATE", revertsEventId: null },
        { id: "e3", action: "UPDATE", revertsEventId: null },
        { id: "r1", action: "REVERT", revertsEventId: "e3" },
      ])
    ).toEqual({ undoTipId: "e2", redoTipId: "r1" });

    // Undo #2 (e2 -> r2): e1 becomes undo tip and r2 becomes the only valid redo tip
    expect(
      resolveEntityRevertibleTips([
        { id: "e1", action: "CREATE", revertsEventId: null },
        { id: "e2", action: "UPDATE", revertsEventId: null },
        { id: "e3", action: "UPDATE", revertsEventId: null },
        { id: "r1", action: "REVERT", revertsEventId: "e3" },
        { id: "r2", action: "REVERT", revertsEventId: "e2" },
      ])
    ).toEqual({ undoTipId: "e1", redoTipId: "r2" });

    // Redo #1 (r2 -> rr2): rr2 becomes undo tip and r1 returns to redo tip
    expect(
      resolveEntityRevertibleTips([
        { id: "e1", action: "CREATE", revertsEventId: null },
        { id: "e2", action: "UPDATE", revertsEventId: null },
        { id: "e3", action: "UPDATE", revertsEventId: null },
        { id: "r1", action: "REVERT", revertsEventId: "e3" },
        { id: "r2", action: "REVERT", revertsEventId: "e2" },
        { id: "rr2", action: "REVERT", revertsEventId: "r2" },
      ])
    ).toEqual({ undoTipId: "rr2", redoTipId: "r1" });

    // New mutation e4 clears redo tip
    expect(
      resolveEntityRevertibleTips([
        { id: "e1", action: "CREATE", revertsEventId: null },
        { id: "e2", action: "UPDATE", revertsEventId: null },
        { id: "r1", action: "REVERT", revertsEventId: "e2" },
        { id: "e4", action: "UPDATE", revertsEventId: null },
      ])
    ).toEqual({ undoTipId: "e4", redoTipId: null });
  });
});

describe("computeGlobalUndoRedoStacks", () => {
  it("builds multi-entity undo/redo stacks and clears redo on new mutation", () => {
    const events = [
      {
        id: "e1",
        entityType: "ASSET" as const,
        action: "CREATE" as const,
        beforeState: null,
        revertsEventId: null,
      },
      {
        id: "e2",
        entityType: "TRANSACTION" as const,
        action: "CREATE" as const,
        beforeState: null,
        revertsEventId: null,
      },
      {
        id: "r2",
        entityType: "TRANSACTION" as const,
        action: "REVERT" as const,
        beforeState: baseTx,
        revertsEventId: "e2",
      },
      {
        id: "r1",
        entityType: "ASSET" as const,
        action: "REVERT" as const,
        beforeState: baseAsset,
        revertsEventId: "e1",
      },
    ];

    const afterUndos = computeGlobalUndoRedoStacks(events);
    expect(afterUndos.undoStack.map((e) => e.id)).toEqual([]);
    expect(afterUndos.redoStack.map((e) => e.id)).toEqual(["r2", "r1"]);

    const afterRedoOne = computeGlobalUndoRedoStacks([
      ...events,
      {
        id: "rr1",
        entityType: "ASSET" as const,
        action: "REVERT" as const,
        beforeState: null,
        revertsEventId: "r1",
      },
    ]);
    expect(afterRedoOne.undoStack.map((e) => e.id)).toEqual(["rr1"]);
    expect(afterRedoOne.redoStack.map((e) => e.id)).toEqual(["r2"]);

    const afterNewEdit = computeGlobalUndoRedoStacks([
      ...events,
      {
        id: "rr1",
        entityType: "ASSET" as const,
        action: "REVERT" as const,
        beforeState: null,
        revertsEventId: "r1",
      },
      {
        id: "e3",
        entityType: "ASSET" as const,
        action: "UPDATE" as const,
        beforeState: baseAsset,
        revertsEventId: null,
      },
    ]);
    expect(afterNewEdit.undoStack.map((e) => e.id)).toEqual(["rr1", "e3"]);
    expect(afterNewEdit.redoStack).toEqual([]);
  });

  it("skips initial GOAL bootstrap and handles out-of-order manual /eventos reverts", () => {
    const result = computeGlobalUndoRedoStacks([
      {
        id: "g0",
        entityType: "GOAL" as const,
        action: "CREATE" as const,
        beforeState: null,
        revertsEventId: null,
      },
      {
        id: "e1",
        entityType: "ASSET" as const,
        action: "CREATE" as const,
        beforeState: null,
        revertsEventId: null,
      },
      {
        id: "e2",
        entityType: "SAVINGS_GOAL" as const,
        action: "CREATE" as const,
        beforeState: null,
        revertsEventId: null,
      },
      // Manual revert of e1 while e2 is on top
      {
        id: "r1",
        entityType: "ASSET" as const,
        action: "REVERT" as const,
        beforeState: baseAsset,
        revertsEventId: "e1",
      },
    ]);

    expect(result.undoStack.map((e) => e.id)).toEqual(["e2", "r1"]);
    expect(result.redoStack).toEqual([]);
  });
});

describe("buildUndoRedoEntrySummary", () => {
  it("normalizes redo REVERT snapshots to forward action copy and respects privacy mode", () => {
    const redoEntry = {
      entityType: "TRANSACTION" as const,
      entityLabel: "PETR4 (Compra)",
      action: "REVERT" as const,
      // Undo of CREATE stores created tx in beforeState and null in afterState
      beforeState: baseTx,
      afterState: null,
    };

    const visibleRedo = buildUndoRedoEntrySummary("redo", redoEntry, false);
    expect(visibleRedo).toContain("Compra");
    expect(visibleRedo).toContain("PETR4");
    expect(visibleRedo).toContain("355,00");

    const privateRedo = buildUndoRedoEntrySummary("redo", redoEntry, true);
    expect(privateRedo).toContain("PETR4");
    expect(privateRedo).toContain("••••");
    expect(privateRedo).not.toContain("355,00");
  });
});

describe("MONTHLY_BUDGET audit diffs, summary, and revert eligibility", () => {
  const beforeBudget = {
    id: "mb-1",
    year: 2026,
    month: 12,
    checkingBalance: 5000,
    reportDate: "2026-12-01T12:00:00.000Z",
    notes: null,
  };
  const afterBudget = {
    ...beforeBudget,
    checkingBalance: 4200,
    reportDate: "2026-12-02T12:00:00.000Z",
  };

  it("computes privacy-aware diffs, summary, and revert description for checkingBalance updates", () => {
    const visibleDiffs = computeAuditDiffs(
      "MONTHLY_BUDGET",
      beforeBudget,
      afterBudget,
      { isPrivate: false }
    );
    expect(visibleDiffs.find((d) => d.key === "checkingBalance")).toMatchObject({
      label: "Dinheiro atual",
      sensitive: true,
    });
    expect(
      visibleDiffs.find((d) => d.key === "checkingBalance")?.before
    ).toContain("5.000,00");
    expect(
      visibleDiffs.find((d) => d.key === "checkingBalance")?.after
    ).toContain("4.200,00");

    const privateSummary = buildEventSummary(
      "MONTHLY_BUDGET",
      "UPDATE",
      "Caixa · Dez/2026",
      beforeBudget,
      afterBudget,
      true
    );
    expect(privateSummary).toContain("Caixa · Dez/2026");
    expect(privateSummary).toContain("R$ •••••");
    expect(privateSummary).not.toContain("5.000,00");

    const revertDesc = buildRevertDescription(
      "MONTHLY_BUDGET",
      beforeBudget,
      afterBudget
    );
    expect(revertDesc).toContain("Dez/2026");
  });

  it("allows reverting MONTHLY_BUDGET updates when month exists and blocks create/delete", () => {
    expect(
      evaluateRevertEligibility({
        entityType: "MONTHLY_BUDGET",
        action: "UPDATE",
        beforeState: beforeBudget,
        afterState: afterBudget,
        isLatestForEntity: true,
        isReverted: false,
        currentEntityExists: true,
      })
    ).toEqual({ canRevert: true, reason: null });

    expect(
      evaluateRevertEligibility({
        entityType: "MONTHLY_BUDGET",
        action: "UPDATE",
        beforeState: beforeBudget,
        afterState: afterBudget,
        isLatestForEntity: true,
        isReverted: false,
        currentEntityExists: false,
      }).canRevert
    ).toBe(false);

    expect(
      evaluateRevertEligibility({
        entityType: "MONTHLY_BUDGET",
        action: "CREATE",
        beforeState: null,
        afterState: afterBudget,
        isLatestForEntity: true,
        isReverted: false,
        currentEntityExists: true,
      }).canRevert
    ).toBe(false);
  });
});




