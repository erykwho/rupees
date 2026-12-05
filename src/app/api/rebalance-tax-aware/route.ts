import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireUser } from "@/lib/auth";
import { computeTaxAwareRebalancePlan } from "@/lib/domain/calculations";
import type { InvestmentClassKey } from "@/lib/domain/types";
import { loadCachedUserPortfolio } from "@/lib/portfolio-loader";

const investmentClassEnum = z.enum([
  "FIXED_INCOME",
  "BR_STOCK",
  "BR_FII",
  "US_STOCK",
  "US_REIT",
]);

const taxAwareSchema = z.object({
  newCashBRL: z.coerce.number().min(0).default(0),
  targetMode: z.enum(["BAND_EDGE", "EXACT_TARGET"]).default("BAND_EDGE"),
  zeroTaxOnly: z.boolean().default(false),
  respectBr20kExemption: z.boolean().default(true),
  includeExitPlannedSells: z.boolean().default(true),
  includeFixedIncomeSells: z.boolean().default(false),
  reserveTaxFromProceeds: z.boolean().default(true),
  respectSectorGoals: z.boolean().default(true),
  maxSellAssets: z.coerce.number().int().min(1).max(20).default(5),
  maxBuyAssets: z.coerce.number().int().min(1).max(20).default(3),
  buyStrategy: z.enum(["RELATIVE", "ABSOLUTE"]).default("RELATIVE"),
  ignoredSellClasses: z.array(investmentClassEnum).optional(),
  ignoredSellTickers: z.array(z.string()).optional(),
  ignoredBuyClasses: z.array(investmentClassEnum).optional(),
  ignoredBuyTickers: z.array(z.string()).optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const parsed = taxAwareSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Parâmetros inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { summary, taxContext } = await loadCachedUserPortfolio(user.id);
    const plan = computeTaxAwareRebalancePlan({
      summary,
      taxContext,
      newCashBRL: parsed.data.newCashBRL,
      targetMode: parsed.data.targetMode,
      zeroTaxOnly: parsed.data.zeroTaxOnly,
      respectBr20kExemption: parsed.data.respectBr20kExemption,
      includeExitPlannedSells: parsed.data.includeExitPlannedSells,
      includeFixedIncomeSells: parsed.data.includeFixedIncomeSells,
      reserveTaxFromProceeds: parsed.data.reserveTaxFromProceeds,
      respectSectorGoals: parsed.data.respectSectorGoals,
      maxSellAssets: parsed.data.maxSellAssets,
      maxBuyAssets: parsed.data.maxBuyAssets,
      buyStrategy: parsed.data.buyStrategy,
      ignoredSellClasses: parsed.data.ignoredSellClasses as
        | InvestmentClassKey[]
        | undefined,
      ignoredSellTickers: parsed.data.ignoredSellTickers,
      ignoredBuyClasses: parsed.data.ignoredBuyClasses as
        | InvestmentClassKey[]
        | undefined,
      ignoredBuyTickers: parsed.data.ignoredBuyTickers,
    });

    return NextResponse.json({ plan, taxContext });
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("POST /api/rebalance-tax-aware error:", err);
    return NextResponse.json(
      { error: "Erro ao calcular rebalanceamento tax-aware" },
      { status: 500 }
    );
  }
}
