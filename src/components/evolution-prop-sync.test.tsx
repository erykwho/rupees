import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { EvolutionData } from "@/lib/domain/evolution";
import type { FixedIncomeInitialData } from "@/lib/fixed-income-loader";
import { THEME_DEFINITIONS } from "@/lib/themes";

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
    isPrivate: false,
    togglePrivacy: vi.fn(),
  }),
}));

import { EvolutionView } from "@/components/evolution-view";
import { FixedIncomeProjectionView } from "@/components/fixed-income-projection-view";

function buildFixedIncomeData(
  ticker: string,
  valueBRL: number
): FixedIncomeInitialData {
  return {
    benchmarks: {
      selic: 14.25,
      cdi: 14.15,
      ipca: 4.5,
      updatedAt: "2026-06-15T12:00:00.000Z",
      source: "bcb",
    },
    assets: [
      {
        id: "fi-1",
        ticker,
        assetClass: "FIXED_INCOME",
        sector: "Renda Fixa",
        currentValueBRL: valueBRL,
        investedCostBRL: valueBRL,
        firstBuyDate: "2025-01-10",
        isActive: true,
        fixedIncomeIndex: "CDI_PCT",
        fixedIncomeRate: 110,
        effectiveContractedRate: 110,
        hasLotRateOverride: false,
        lotsWithRateCount: 0,
        maturityDate: "2028-06-15",
        taxExempt: false,
      },
    ],
  };
}

function buildEvolutionData(marketValueBRL: number): EvolutionData {
  const zero = {
    marketValueBRL: 0,
    investedCostBRL: 0,
    netContributionBRL: 0,
  };
  return {
    points: [
      {
        date: "2026-06-15",
        usdBrl: 5.5,
        byClass: {
          FIXED_INCOME: zero,
          BR_STOCK: {
            marketValueBRL,
            investedCostBRL: 10000,
            netContributionBRL: 10000,
          },
          BR_FII: zero,
          US_STOCK: zero,
          US_REIT: zero,
          EMERGENCY_RESERVE: zero,
        },
      },
    ],
    firstTransactionDate: "2026-06-15",
    lastDate: "2026-06-15",
    usdBrl: 5.5,
    usdBrlUpdatedAt: "2026-06-15T12:00:00.000Z",
    hasEstimatedFixedIncome: false,
    hasPensionData: false,
  };
}

describe("Evolution & Fixed Income prop-sync rendering (PR 1.4)", () => {
  it("renders fresh FixedIncomeProjectionView snapshots cleanly across distinct initialData props", () => {
    const firstHtml = renderToStaticMarkup(
      <FixedIncomeProjectionView
        initialData={buildFixedIncomeData("CDB BANCO A", 25000)}
      />
    );
    expect(firstHtml).toContain("CDB BANCO A");

    const updatedHtml = renderToStaticMarkup(
      <FixedIncomeProjectionView
        initialData={buildFixedIncomeData("LCI BANCO B", 42000)}
      />
    );
    expect(updatedHtml).toContain("LCI BANCO B");
    expect(updatedHtml).not.toContain("CDB BANCO A");
  });

  it("renders fresh EvolutionView snapshots cleanly across distinct initialData props", () => {
    const fixedIncome = buildFixedIncomeData("CDB TESTE", 10000);
    const firstHtml = renderToStaticMarkup(
      <EvolutionView
        initialData={buildEvolutionData(15000)}
        initialFixedIncome={fixedIncome}
      />
    );
    expect(firstHtml).toContain("15.000");

    const updatedHtml = renderToStaticMarkup(
      <EvolutionView
        initialData={buildEvolutionData(32500)}
        initialFixedIncome={fixedIncome}
      />
    );
    expect(updatedHtml).toContain("32.500");
  });
});
