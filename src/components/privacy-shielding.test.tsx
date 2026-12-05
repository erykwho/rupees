import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computePortfolioSummary } from "@/lib/domain/calculations";
import type { DividendDashboardData } from "@/lib/domain/dividends";
import type { GoalInput } from "@/lib/domain/types";
import { THEME_DEFINITIONS } from "@/lib/themes";

let mockIsPrivate = true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock("@/components/theme-provider", () => ({
  useTheme: () => ({
    theme: "light",
    setTheme: vi.fn(),
    themeDefinition: THEME_DEFINITIONS.light,
  }),
}));

vi.mock("@/components/privacy-provider", () => ({
  usePrivacy: () => ({
    isPrivate: mockIsPrivate,
    togglePrivacy: vi.fn(),
  }),
}));

vi.mock("@/components/network-status-provider", () => ({
  useNetworkStatus: () => ({
    userId: "user-1",
    isOffline: false,
    isSlowMode: false,
    isLockedOffline: false,
    outboxCount: 0,
    isSyncing: false,
    enqueueOfflineMutation: vi.fn(),
  }),
}));

import { DividendAgendaTab } from "@/components/dividend-agenda-tab";
import { DividendSimulatorTab } from "@/components/dividend-simulator-tab";
import { PensionSimulatorTab } from "@/components/pension-simulator-tab";
import { PortfolioManager } from "@/components/portfolio-manager";
import { PrivacyMaskedField } from "@/components/privacy-masked-field";
import {
  TransactionsManager,
  type TransactionRow,
} from "@/components/transactions-manager";

const BASE_GOAL: GoalInput = {
  fixedIncomePct: 10,
  variableIncomePct: 90,
  brazilPct: 60,
  usaPct: 40,
  brStocksPct: 70,
  brFiisPct: 30,
  usStocksPct: 70,
  usReitsPct: 30,
};

function buildSampleDividendData(): DividendDashboardData {
  const zeroByClass = {
    BR_STOCK: 0,
    BR_FII: 0,
    US_STOCK: 0,
    US_REIT: 0,
  };
  return {
    asOfDate: "2026-06-15",
    usdBrl: 5.5,
    usdBrlUpdatedAt: "2026-06-15T12:00:00.000Z",
    monthlyGoalBRL: 4875,
    ipcaAnnualPct: 4.5,
    rvMonthlyContributionAverages: {
      3: 2900,
      6: 3120,
      12: 2800,
    },
    kpis: {
      rvMarketValueBRL: 150000,
      rvCostBasisBRL: 120000,
      estimatedAnnualNetBRL: 12000,
      estimatedAnnualGrossBRL: 12600,
      estimatedMonthlyNetBRL: 1000,
      estimatedMonthlyGrossBRL: 1050,
      received12mNetBRL: 11500,
      received12mGrossBRL: 12000,
      receivedYtdNetBRL: 5500,
      receivedYtdGrossBRL: 5800,
      receivedAllTimeNetBRL: 24000,
      receivedAllTimeGrossBRL: 25000,
      upcomingNetBRL: 925.5,
      upcomingGrossBRL: 925.5,
      upcomingCount: 1,
      dy12mNetPct: 8.0,
      dy12mGrossPct: 8.4,
      yoc12mNetPct: 10.0,
      yoc12mGrossPct: 10.5,
    },
    monthlySeries: [],
    yearlySeries: [],
    upcomingEvents: [
      {
        id: "ev-1",
        assetId: "a1",
        ticker: "ITUB4",
        assetClass: "BR_STOCK",
        currency: "BRL",
        source: "B3",
        eventType: "DIVIDEND",
        exDate: "2026-06-10",
        dataCom: "2026-06-09",
        paymentDate: "2026-06-25",
        effectiveDate: "2026-06-25",
        isEstimatedPaymentDate: false,
        isFuture: true,
        status: "CONFIRMED",
        relatedTo: "2T26",
        eligibleQty: 1234,
        amountPerShare: 0.75,
        taxRate: 0,
        grossNative: 925.5,
        netNative: 925.5,
        fxRate: 1,
        grossBRL: 925.5,
        netBRL: 925.5,
      },
    ],
    recentPaidEvents: [],
    assetSummaries: [],
    classBreakdown: [],
    seasonalityNext12Months: [
      {
        monthKey: "2026-06",
        monthIndex: 5,
        label: "Jun/26",
        shortMonth: "Jun",
        estimatedNetBRL: 1000,
        estimatedGrossBRL: 1050,
        byClassNet: { ...zeroByClass, BR_STOCK: 1000 },
        byClassGross: { ...zeroByClass, BR_STOCK: 1050 },
        topContributors: [],
      },
    ],
    coverage: {
      totalRvAssets: 1,
      syncedAssets: 1,
      b3Count: 1,
      yahooCount: 0,
      fallbackBrCount: 0,
      lastSyncedAt: "2026-06-15T12:00:00.000Z",
    },
  };
}

describe("Privacy Mode shielding (PR 1.4)", () => {
  beforeEach(() => {
    mockIsPrivate = true;
  });

  it("PrivacyMaskedField omits pre-filled input values from DOM markup when private and renders them when public", () => {
    const privateHtml = renderToStaticMarkup(
      <PrivacyMaskedField isPrivate={true} label="Patrimônio inicial (R$)">
        <input type="text" value="987654" readOnly />
      </PrivacyMaskedField>
    );
    expect(privateHtml).toContain("•••••");
    expect(privateHtml).not.toContain("987654");

    const publicHtml = renderToStaticMarkup(
      <PrivacyMaskedField isPrivate={false} label="Patrimônio inicial (R$)">
        <input type="text" value="987654" readOnly />
      </PrivacyMaskedField>
    );
    expect(publicHtml).toContain('value="987654"');
  });

  it("masks eligibleQty in DividendAgendaTab when Privacy Mode is enabled", () => {
    const data = buildSampleDividendData();

    mockIsPrivate = true;
    const privateHtml = renderToStaticMarkup(
      <DividendAgendaTab data={data} taxMode="NET" />
    );
    expect(privateHtml).toContain("••••");
    expect(privateHtml).not.toContain("1.234");
    expect(privateHtml).not.toContain("1234");

    mockIsPrivate = false;
    const publicHtml = renderToStaticMarkup(
      <DividendAgendaTab data={data} taxMode="NET" />
    );
    expect(publicHtml).toContain("1.234");
  });

  it("masks avgPriceNative in PortfolioManager when Privacy Mode is enabled", () => {
    const summary = computePortfolioSummary({
      assets: [
        {
          id: "a1",
          ticker: "WEGE3",
          assetClass: "BR_STOCK",
          currency: "BRL",
          sector: "Indústria",
          targetPctInClass: 100,
          priceMode: "AUTO_YAHOO",
          manualPrice: null,
          isActive: true,
        },
      ],
      transactions: [
        {
          id: "t1",
          assetId: "a1",
          date: "2026-01-10",
          type: "BUY",
          quantity: 100,
          unitPrice: 42.87,
          totalAmount: 4287,
        },
      ],
      goal: BASE_GOAL,
      quotes: {
        "WEGE3.SA": { price: 51.2, updatedAt: "2026-06-15" },
      },
      usdBrl: 5.5,
      asOfDateISO: "2026-06-15",
    });

    mockIsPrivate = true;
    const privateHtml = renderToStaticMarkup(
      <PortfolioManager initialSummary={summary} />
    );
    expect(privateHtml).not.toContain("42,87");
    expect(privateHtml).toContain("R$ •••••");

    mockIsPrivate = false;
    const publicHtml = renderToStaticMarkup(
      <PortfolioManager initialSummary={summary} />
    );
    expect(publicHtml).toContain("42,87");
  });

  it("masks unitPrice in TransactionsManager when Privacy Mode is enabled", () => {
    const txRows: TransactionRow[] = [
      {
        id: "tx-1",
        assetId: "a1",
        date: "2026-06-10T00:00:00.000Z",
        type: "BUY",
        quantity: 50,
        unitPrice: 37.45,
        totalAmount: 1872.5,
        notes: null,
        asset: {
          id: "a1",
          ticker: "BBAS3",
          assetClass: "BR_STOCK",
          currency: "BRL",
          sector: "Bancos",
        },
      },
    ];

    mockIsPrivate = true;
    const privateHtml = renderToStaticMarkup(
      <TransactionsManager
        initialTransactions={txRows}
        assets={[
          {
            id: "a1",
            ticker: "BBAS3",
            assetClass: "BR_STOCK",
            currency: "BRL",
          },
        ]}
      />
    );
    expect(privateHtml).not.toContain("37,45");
    expect(privateHtml).toContain("R$ •••••");

    mockIsPrivate = false;
    const publicHtml = renderToStaticMarkup(
      <TransactionsManager
        initialTransactions={txRows}
        assets={[
          {
            id: "a1",
            ticker: "BBAS3",
            assetClass: "BR_STOCK",
            currency: "BRL",
          },
        ]}
      />
    );
    expect(publicHtml).toContain("37,45");
  });

  it("masks pre-filled inputs in PensionSimulatorTab when Privacy Mode is enabled", () => {
    const privateHtml = renderToStaticMarkup(
      <PensionSimulatorTab
        initialBalanceBRL={187654}
        initialCostBasisBRL={150000}
        defaultEmployeeMonthlyBRL={2345}
        defaultEmployerMonthlyBRL={1987}
        defaultIpcaPct={4.5}
        defaultPlanType="PGBL"
        defaultTaxRegime="REGRESSIVE"
        isPrivate={true}
      />
    );
    expect(privateHtml).toContain("•••••");
    expect(privateHtml).not.toContain("187654");
    expect(privateHtml).not.toContain("2345");
    expect(privateHtml).not.toContain("1987");

    const publicHtml = renderToStaticMarkup(
      <PensionSimulatorTab
        initialBalanceBRL={187654}
        initialCostBasisBRL={150000}
        defaultEmployeeMonthlyBRL={2345}
        defaultEmployerMonthlyBRL={1987}
        defaultIpcaPct={4.5}
        defaultPlanType="PGBL"
        defaultTaxRegime="REGRESSIVE"
        isPrivate={false}
      />
    );
    expect(publicHtml).toContain('value="187654"');
    expect(publicHtml).toContain('value="2345"');
    expect(publicHtml).toContain('value="1987"');
  });

  it("masks pre-filled goal and RV contribution inputs in DividendSimulatorTab when Privacy Mode is enabled", () => {
    const data = buildSampleDividendData();
    const onGoalSaved = vi.fn();

    mockIsPrivate = true;
    const privateHtml = renderToStaticMarkup(
      <DividendSimulatorTab
        data={data}
        taxMode="NET"
        savedGoalBRL={4875}
        onGoalSaved={onGoalSaved}
      />
    );
    expect(privateHtml).toContain("•••••");
    expect(privateHtml).not.toContain("4875");
    expect(privateHtml).not.toContain("4.875");
    expect(privateHtml).not.toContain("3120");
    expect(privateHtml).not.toContain("3.120");

    mockIsPrivate = false;
    const publicHtml = renderToStaticMarkup(
      <DividendSimulatorTab
        data={data}
        taxMode="NET"
        savedGoalBRL={4875}
        onGoalSaved={onGoalSaved}
      />
    );
    expect(publicHtml).toContain('value="4875"');
    expect(publicHtml).toContain('value="3120"');
  });
});
