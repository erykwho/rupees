import {
  BR_STOCK_MONTHLY_EXEMPTION_BRL,
  DEFAULT_REBALANCE_ABS_BAND_PP,
  DEFAULT_REBALANCE_REL_BAND_PCT,
  type PortfolioToleranceBandReport,
  US_MIN_INVEST_USD,
  computeContributionPlan,
  computeDerivedClassTargets,
  computePortfolioSummary,
  computePortfolioToleranceBands,
  type QuoteMapEntry,
} from "@/lib/domain/calculations";
import {
  DASHBOARD_WIDGET_METADATA,
  type DashboardPillarKey,
} from "@/lib/domain/dashboard-config";
import {
  INVESTMENT_CLASSES,
  type AssetInput,
  type ContributionPlanResult,
  type GoalInput,
  type InvestmentClassKey,
  type PortfolioSummary,
  type RebalanceStrategy,
  type TransactionInput,
} from "@/lib/domain/types";
import { THEMES } from "@/lib/themes";

export type AboutTabKey = "PILARES" | "BALANCEAMENTO" | "RECURSOS";

export interface AboutRouteLink {
  href: string;
  label: string;
  summary: string;
}

export interface AboutPillarDoc {
  pillar: DashboardPillarKey;
  title: string;
  subtitle: string;
  horizon: string;
  description: string;
  highlights: Array<{
    title: string;
    detail: string;
  }>;
  routes: AboutRouteLink[];
}

export interface AboutPillarBridge {
  from: DashboardPillarKey;
  to: DashboardPillarKey;
  title: string;
  detail: string;
  href: string;
  linkLabel: string;
}

export interface AboutFundamentalDoc {
  id: string;
  number: string;
  title: string;
  description: string;
}

export interface AboutResourceDoc {
  id: string;
  title: string;
  badge: string;
  description: string;
  bullets: string[];
  routes: AboutRouteLink[];
}

export interface SampleSimulatorPreset {
  id: string;
  label: string;
  amountBRL: number;
  maxAssets: number;
  hint: string;
}

export const PILLAR_SEPARATION_SUMMARY = {
  title: "Por que três visões separadas?",
  description:
    "O Rupees nunca soma seu saldo do mês, suas Caixinhas e sua Carteira de Longo Prazo em um único total. Cada dinheiro tem prazo, liquidez e objetivo diferentes — misturar tudo distorce a leitura do caixa e estraga os percentuais de alocação.",
  points: [
    "O dinheiro de Hoje paga contas do mês e precisa de previsibilidade imediata.",
    "O dinheiro de Amanhã protege imprevistos (Reserva de Emergência) e banca metas com prazo curto ou médio.",
    "O dinheiro de Longo Prazo busca crescimento patrimonial com aportes recorrentes e disciplina de rebalanceamento.",
  ],
};

export const ABOUT_PILLARS: AboutPillarDoc[] = [
  {
    pillar: "TODAY",
    title: "Hoje — Controle do Mês",
    subtitle: "Fluxo de caixa mensal sem surpresas",
    horizon: "Curto prazo · Mês corrente",
    description:
      "Separa o desempenho gerencial do mês (Receitas − Despesas e Aporte líquido) do fluxo de caixa da conta corrente, evitando confundir saques de caixinhas ou saldo anterior com superávit.",
    highlights: [
      {
        title: "Visão gerencial vs. Fluxo de caixa",
        detail:
          "Resultado do mês = Receitas − Despesas (Superávit ou Déficit real, com visão sem extras) e Aporte líquido = Aportes − Saques; no caixa, Caixa disponível = Conta corrente + Receitas e saques pendentes e Saldo projetado = Caixa disponível − Despesas pendentes − Aportes pendentes.",
      },
      {
        title: "Virada de mês, adiamento e ordenação",
        detail:
          "Novos meses clonam itens recorrentes (exceto imprevistos e caixinhas encerradas), preservando suas notas e a ordem definida ao segurar e arrastar cada seção. Lançamentos em aberto podem ser movidos diretamente para um mês futuro — com confirmação para criar o mês caso ainda não exista.",
      },
      {
        title: "Notas expansíveis por entrada",
        detail:
          "Cada receita, despesa ou aporte/saque pode guardar anotações livres (multilinha, expansíveis ao toque na própria linha ou pelo modal) para registrar vencimentos, chaves Pix, parcelas ou lembretes — levadas automaticamente adiante em lançamentos recorrentes.",
      },
      {
        title: "Baixa com atualização da conta",
        detail:
          "Ao marcar ou reabrir itens pagos/recebidos, você pode optar por atualizar automaticamente o saldo em conta corrente após confirmação.",
      },
    ],
    routes: [
      {
        href: "/mes",
        label: "Controle do Mês",
        summary: "Resultado gerencial, fluxo de caixa, receitas, despesas e aportes",
      },
    ],
  },
  {
    pillar: "TOMORROW",
    title: "Amanhã — Caixinhas e Reserva",
    subtitle: "Objetivos com data e proteção contra imprevistos",
    horizon: "Curto e médio prazo · Liquidez",
    description:
      "Reúne a Reserva de Emergência oficial e objetivos específicos (viagens, impostos anuais, troca de bens ou fundos contínuos sem teto) totalmente blindados da carteira de longo prazo.",
    highlights: [
      {
        title: "Metas flexíveis, ordem livre e encerrados ocultáveis",
        detail:
          "Crie caixinhas com valor/data alvo ou sem teto, reordene caixinhas e produtos segurando e arrastando (incluindo a Reserva) e oculte totalmente caixinhas e produtos encerrados quando não precisar visualizá-los.",
      },
      {
        title: "Matriz de custódia e transferências",
        detail:
          "Concilia saldos por Caixinha × Produto na sua ordem personalizada e registra transferências entre caixinhas ou produtos de forma atômica (saída e entrada pareadas).",
      },
      {
        title: "Calculadora de Reserva de Emergência",
        detail:
          "Avalia múltiplos cenários (meses de custo mensal ou valor fixo), calcula o maior cenário (MÁX) e aplica à Reserva oficial em 1 clique.",
      },
      {
        title: "Evolução histórica total e por caixinha",
        detail:
          "Reconstrói a trajetória diária ou mensal do saldo consolidado, da composição empilhada e de cada caixinha individualmente — com filtros por objetivo e período, aportes líquidos vs. rendimentos e linha de meta.",
      },
    ],
    routes: [
      {
        href: "/caixinhas",
        label: "Caixinhas",
        summary: "Objetivos, evolução gráfica, reserva de emergência, custódia e extrato",
      },
    ],
  },
  {
    pillar: "LONG_TERM",
    title: "Longo Prazo — Patrimônio",
    subtitle: "Alocação estratégica, rebalanceamento e evolução",
    horizon: "Longo prazo · Multiplicação patrimonial",
    description:
      "Consolida sua carteira de investimentos (Renda Fixa, Ações e FIIs na B3, Stocks e REITs nos EUA) em reais, orientando onde investir cada novo aporte com base nas suas metas.",
    highlights: [
      {
        title: "Alocação por classes, setores e bandas 5/25",
        detail:
          "Define a estratégia em camadas (Macro → Geografia → Subclasse → Setor → Ativo) com Bandas de Tolerância configuráveis (Regra 5/25) para sinalizar apenas desvios reais.",
      },
      {
        title: "Rebalanceamento via aportes e Tax-Aware",
        detail:
          "O Plano de Aporte nivela classes, setores e ativos em 3 estágios (Water-Filling), respeita a Trava de Tese (Liberado, Quarentena e Saída gradual) e oferece modo opcional Aporte + Vendas otimizado para IR.",
      },
      {
        title: "Evolução histórica e projeções",
        detail:
          "Reconstrói patrimônio, ganho e retorno histórico, projeta rendimentos de Renda Fixa (CDI, Selic, IPCA e Prefixado com IR) e simula o longo prazo.",
      },
      {
        title: "Proventos automáticos e renda passiva",
        detail:
          "Estima dividendos, JCP (-15% IR), rendimentos de FIIs e dividendos dos EUA (-30% IR) pela quantidade exata na Data-Com via B3 + Yahoo, com DY, Yield on Cost, agenda, sazonalidade e meta mensal.",
      },
      {
        title: "Previdência Privada fora do rebalanceamento",
        detail:
          "Acompanha múltiplos fundos PGBL/VGBL (como planos empresariais com desconto em folha e match mensal) com atualização automática de cotas via Dados Abertos da CVM, importação nativa de extratos (PDF da Icatu ou CSV) com cotas exatas e deduplicação, lançamentos recorrentes automáticos, termômetro de 12% do PGBL, escada de IR regressivo (35% → 10%) e toggle opcional na Evolução — sem interferir nas metas da carteira.",
      },
    ],
    routes: [
      {
        href: "/objetivos",
        label: "Alocação",
        summary: "Hierarquia de metas por classe, bandas 5/25 e setores de RV",
      },
      {
        href: "/carteira",
        label: "Carteira",
        summary: "Posição atual, preço médio, cotações, tese/revisão, DY/YoC e desvios",
      },
      {
        href: "/aporte",
        label: "Plano de Aporte",
        summary: "Aporte consciente de setores e modo opcional Aporte + Vendas (IR)",
      },
      {
        href: "/lancamentos",
        label: "Lançamentos",
        summary: "Registro de compras, vendas e ajustes de rendimento",
      },
      {
        href: "/evolucao",
        label: "Evolução",
        summary: "Histórico patrimonial (com toggle de Previdência e Reserva), Projeção RF e Longo Prazo",
      },
      {
        href: "/proventos",
        label: "Proventos",
        summary: "Dividendos estimados, DY/YoC, agenda, sazonalidade e simulador",
      },
      {
        href: "/previdencia",
        label: "Previdência",
        summary: "Fundos PGBL/VGBL via CVM, aportes automáticos + match, teto 12% e IR regressivo",
      },
    ],
  },
];

export const ABOUT_PILLAR_BRIDGES: AboutPillarBridge[] = [
  {
    from: "TODAY",
    to: "TOMORROW",
    title: "Ponte 1-clique para Caixinhas",
    detail:
      "Uma destinação planejada no Mês pode ser efetivada direto na Caixinha escolhida em 1 clique — gravando a movimentação, o evento auditável e evitando duplicidade.",
    href: "/mes",
    linkLabel: "Ver no Mês",
  },
  {
    from: "TODAY",
    to: "LONG_TERM",
    title: "Aporte do Mês direto no Plano de Aporte",
    detail:
      "Destinações de Longo Prazo no Mês oferecem um atalho que abre o Plano de Aporte já preenchido com o valor exato a investir.",
    href: "/aporte",
    linkLabel: "Abrir Aporte",
  },
];

export const LONG_TERM_FUNDAMENTALS: AboutFundamentalDoc[] = [
  {
    id: "layered-allocation",
    number: "01",
    title: "Alocação em camadas + Bandas 5/25",
    description:
      "A estratégia nasce do macro para o específico (RF × RV, Brasil × EUA, Ações × FIIs, Stocks × REITs, metas setoriais na RV e peso por ativo), com Bandas de Tolerância 5/25 configuráveis para evitar giro em ruído de curto prazo.",
  },
  {
    id: "contribution-rebalancing",
    number: "02",
    title: "Aportes em 3 estágios, Trava de Tese e Tax-Aware",
    description:
      "O padrão Buy & Hold nivela Classe → Setor → Ativo via Water-Filling respeitando ativos em Quarentena/Saída. Quando o patrimônio amadurece e uma classe estoura a banda, o modo opcional Tax-Aware otimiza vendas (isenção R$ 20k/mês, prejuízo compensável e menor IR).",
  },
  {
    id: "multi-currency",
    number: "03",
    title: "Dolarização consolidada em BRL",
    description:
      "Ativos nos EUA são registrados e têm preço médio em dólar (USD), mas são consolidados em reais pelo câmbio USDBRL=X. Assim a variação cambial entra automaticamente na conta dos desvios de alocação.",
  },
  {
    id: "reserve-isolation",
    number: "04",
    title: "Reserva de Emergência 100% blindada",
    description:
      "A reserva oficial vive nas Caixinhas. Mesmo quando existe saldo na classe legada de Reserva dentro da Carteira, ela nunca entra no patrimônio investido usado para calcular % Atual, % Alvo ou sugestões de aporte.",
  },
];

// Illustrative R$ 100,000 portfolio (+ R$ 15,000 legacy reserve excluded from targets)
// All numbers are computed through the real domain engine so examples stay exact.
export const SAMPLE_USD_BRL = 5.5;
export const SAMPLE_WORKED_EXAMPLE_AMOUNT_BRL = 3000;
export const SAMPLE_WORKED_EXAMPLE_MAX_ASSETS = 3;

export const SAMPLE_GOAL: GoalInput = {
  fixedIncomePct: 40,
  variableIncomePct: 60,
  brazilPct: 60,
  usaPct: 40,
  brStocksPct: 60,
  brFiisPct: 40,
  usStocksPct: 70,
  usReitsPct: 30,
};

export const SAMPLE_ASSETS: AssetInput[] = [
  {
    id: "sample-rf",
    ticker: "TESOURO-IPCA",
    assetClass: "FIXED_INCOME",
    sector: "Tesouro Direto",
    currency: "BRL",
    priceMode: "MANUAL",
    manualPrice: 1,
    targetPctInClass: 100,
    isActive: true,
    fixedIncomeIndex: "IPCA_PLUS",
    fixedIncomeRate: 6.5,
  },
  {
    id: "sample-itub4",
    ticker: "ITUB4",
    assetClass: "BR_STOCK",
    sector: "Bancos",
    currency: "BRL",
    priceMode: "AUTO_YAHOO",
    manualPrice: null,
    targetPctInClass: 60,
    isActive: true,
  },
  {
    id: "sample-wege3",
    ticker: "WEGE3",
    assetClass: "BR_STOCK",
    sector: "Indústria",
    currency: "BRL",
    priceMode: "AUTO_YAHOO",
    manualPrice: null,
    targetPctInClass: 40,
    isActive: true,
  },
  {
    id: "sample-hglg11",
    ticker: "HGLG11",
    assetClass: "BR_FII",
    sector: "Logística",
    currency: "BRL",
    priceMode: "AUTO_YAHOO",
    manualPrice: null,
    targetPctInClass: 100,
    isActive: true,
  },
  {
    id: "sample-aapl",
    ticker: "AAPL",
    assetClass: "US_STOCK",
    sector: "Tecnologia",
    currency: "USD",
    priceMode: "AUTO_YAHOO",
    manualPrice: null,
    targetPctInClass: 50,
    isActive: true,
  },
  {
    id: "sample-msft",
    ticker: "MSFT",
    assetClass: "US_STOCK",
    sector: "Tecnologia",
    currency: "USD",
    priceMode: "AUTO_YAHOO",
    manualPrice: null,
    targetPctInClass: 50,
    isActive: true,
  },
  {
    id: "sample-o",
    ticker: "O",
    assetClass: "US_REIT",
    sector: "Varejo",
    currency: "USD",
    priceMode: "AUTO_YAHOO",
    manualPrice: null,
    targetPctInClass: 100,
    isActive: true,
  },
  {
    id: "sample-reserve",
    ticker: "RESERVA-CDB",
    assetClass: "EMERGENCY_RESERVE",
    sector: "Reserva",
    currency: "BRL",
    priceMode: "MANUAL",
    manualPrice: 1,
    targetPctInClass: 0,
    isActive: true,
  },
];

export const SAMPLE_TRANSACTIONS: TransactionInput[] = [
  {
    id: "tx-rf",
    assetId: "sample-rf",
    date: "2025-01-10",
    type: "BUY",
    quantity: 43200,
    unitPrice: 1,
    totalAmount: 43200,
  },
  {
    id: "tx-itub4",
    assetId: "sample-itub4",
    date: "2025-01-10",
    type: "BUY",
    quantity: 300,
    unitPrice: 34,
    totalAmount: 10200,
  },
  {
    id: "tx-wege3",
    assetId: "sample-wege3",
    date: "2025-01-10",
    type: "BUY",
    quantity: 200,
    unitPrice: 42,
    totalAmount: 8400,
  },
  {
    id: "tx-hglg11",
    assetId: "sample-hglg11",
    date: "2025-01-10",
    type: "BUY",
    quantity: 100,
    unitPrice: 145,
    totalAmount: 14500,
  },
  {
    id: "tx-aapl",
    assetId: "sample-aapl",
    date: "2025-01-10",
    type: "BUY",
    quantity: 6,
    unitPrice: 190,
    totalAmount: 1140,
  },
  {
    id: "tx-msft",
    assetId: "sample-msft",
    date: "2025-01-10",
    type: "BUY",
    quantity: 4,
    unitPrice: 380,
    totalAmount: 1520,
  },
  {
    id: "tx-o",
    assetId: "sample-o",
    date: "2025-01-10",
    type: "BUY",
    quantity: 20,
    unitPrice: 58,
    totalAmount: 1160,
  },
  {
    id: "tx-reserve",
    assetId: "sample-reserve",
    date: "2025-01-10",
    type: "BUY",
    quantity: 15000,
    unitPrice: 1,
    totalAmount: 15000,
  },
];

export const SAMPLE_QUOTES: Record<string, QuoteMapEntry> = {
  "ITUB4.SA": { price: 36, updatedAt: null },
  "WEGE3.SA": { price: 45, updatedAt: null },
  "HGLG11.SA": { price: 150, updatedAt: null },
  AAPL: { price: 200, updatedAt: null },
  MSFT: { price: 400, updatedAt: null },
  O: { price: 60, updatedAt: null },
};

export const SAMPLE_SIMULATOR_PRESETS: SampleSimulatorPreset[] = [
  {
    id: "compact",
    label: "R$ 500",
    amountBRL: 500,
    maxAssets: 3,
    hint: "Mesmo com aporte menor, nivela as 3 classes atrasadas (ITUB4 inteiro na B3 + AAPL e O fracionados nos EUA) sem deixar troco.",
  },
  {
    id: "worked",
    label: "R$ 3.000",
    amountBRL: 3000,
    maxAssets: 3,
    hint: "Exemplo guiado: nivela Ações BR (39 ITUB4), Stocks (AAPL) e REITs (O) juntos — sem zerar O e reduzindo o desvio de 3,8 para 2,1 pp.",
  },
  {
    id: "surplus",
    label: "R$ 6.000",
    amountBRL: 6000,
    maxAssets: 3,
    hint: "Cobre os déficits das 3 classes atrasadas e rateia qualquer excedente proporcionalmente às metas.",
  },
  {
    id: "with-fixed-income",
    label: "R$ 12.000",
    amountBRL: 12000,
    maxAssets: 5,
    hint: "Com 5 ativos, alcança todas as 5 classes (B3, EUA e TESOURO-IPCA) e derruba o desvio total para perto de 0 pp.",
  },
];

export function getSamplePortfolioSummary(): PortfolioSummary {
  return computePortfolioSummary({
    assets: SAMPLE_ASSETS,
    transactions: SAMPLE_TRANSACTIONS,
    goal: SAMPLE_GOAL,
    quotes: SAMPLE_QUOTES,
    usdBrl: SAMPLE_USD_BRL,
  });
}

export function computeSampleContributionPlan(params: {
  amountBRL: number;
  maxAssets: number;
  ignoredClasses?: InvestmentClassKey[];
  ignoredTickers?: string[];
  strategy?: RebalanceStrategy;
}): ContributionPlanResult {
  return computeContributionPlan({
    summary: getSamplePortfolioSummary(),
    amountBRL: params.amountBRL,
    maxAssets: params.maxAssets,
    ignoredClasses: params.ignoredClasses,
    ignoredTickers: params.ignoredTickers,
    strategy: params.strategy,
  });
}

export interface AboutRebalancingShowcase {
  summary: PortfolioSummary;
  derivedTargets: Record<InvestmentClassKey, number>;
  toleranceBandReport: PortfolioToleranceBandReport;
  defaultAbsBandPp: number;
  defaultRelBandPct: number;
  brStockExemptionBRL: number;
  workedAmountBRL: number;
  futureTotalBRL: number;
  workedPlan: ContributionPlanResult;
  usMinInvestUSD: number;
  usMinInvestBRL: number;
  classDeficitsAtWorkedAmount: Array<{
    assetClass: InvestmentClassKey;
    label: string;
    targetPct: number;
    currentValueBRL: number;
    futureTargetBRL: number;
    deficitBRL: number;
    fillPct: number;
    allocatedBRL: number;
  }>;
}

export function buildAboutRebalancingShowcase(): AboutRebalancingShowcase {
  const summary = getSamplePortfolioSummary();
  const derivedTargets = computeDerivedClassTargets(SAMPLE_GOAL);
  const toleranceBandReport = computePortfolioToleranceBands(summary);
  const workedAmountBRL = SAMPLE_WORKED_EXAMPLE_AMOUNT_BRL;
  const futureTotalBRL = summary.totalInvestedValueBRL + workedAmountBRL;
  const workedPlan = computeContributionPlan({
    summary,
    amountBRL: workedAmountBRL,
    maxAssets: SAMPLE_WORKED_EXAMPLE_MAX_ASSETS,
  });
  const impactByClass = new Map(
    workedPlan.classImpacts.map((c) => [c.assetClass, c])
  );

  const classDeficitsAtWorkedAmount = summary.classes
    .map((cls) => {
      const futureTargetBRL =
        Math.round((cls.targetPct / 100) * futureTotalBRL * 100) / 100;
      const deficitBRL =
        Math.round((futureTargetBRL - cls.currentValueBRL) * 100) / 100;
      const fillPct =
        futureTargetBRL > 0
          ? Math.round((cls.currentValueBRL / futureTargetBRL) * 1000) / 10
          : 100;
      return {
        assetClass: cls.assetClass,
        label: cls.label,
        targetPct: cls.targetPct,
        currentValueBRL: cls.currentValueBRL,
        futureTargetBRL,
        deficitBRL,
        fillPct,
        allocatedBRL: impactByClass.get(cls.assetClass)?.allocatedBRL ?? 0,
      };
    })
    .sort((a, b) => {
      if (Math.abs(a.fillPct - b.fillPct) > 0.05) {
        return a.fillPct - b.fillPct;
      }
      return b.deficitBRL - a.deficitBRL;
    });

  return {
    summary,
    derivedTargets,
    toleranceBandReport,
    defaultAbsBandPp: DEFAULT_REBALANCE_ABS_BAND_PP,
    defaultRelBandPct: DEFAULT_REBALANCE_REL_BAND_PCT,
    brStockExemptionBRL: BR_STOCK_MONTHLY_EXEMPTION_BRL,
    workedAmountBRL,
    futureTotalBRL,
    workedPlan,
    usMinInvestUSD: US_MIN_INVEST_USD,
    usMinInvestBRL: Math.round(US_MIN_INVEST_USD * SAMPLE_USD_BRL * 100) / 100,
    classDeficitsAtWorkedAmount,
  };
}

export function getAboutResourcesCatalog(): AboutResourceDoc[] {
  const widgetCount = Object.keys(DASHBOARD_WIDGET_METADATA).length;
  const themeCount = THEMES.length;
  const themeNames = THEMES.map((t) => t.name).join(", ");

  return [
    {
      id: "overview-widgets",
      title: "Início personalizável",
      badge: `${widgetCount} widgets`,
      description:
        "Monte sua tela inicial escolhendo quais cards exibir, a ordem de prioridade e as métricas de cada pilar — sempre preservando os totais separados.",
      bullets: [
        `Catálogo modular com ${widgetCount} widgets cobrindo Hoje, Amanhã e Longo Prazo.`,
        "Carrega no servidor apenas os pilares que possuem ao menos um widget ativo.",
        "Permite ativar ou ocultar o botão rápido de + Lançamento no topo do Início.",
      ],
      routes: [
        {
          href: "/",
          label: "Abrir Início",
          summary: "Painel modular com os widgets ativos",
        },
        {
          href: "/configuracoes",
          label: "Personalizar em Configurações",
          summary: "Ative, ordene e ajuste opções dos widgets",
        },
      ],
    },
    {
      id: "market-data-projections",
      title: "Cotações automáticas, BCB, CVM e Projeções",
      badge: "B3 · EUA · BCB · CVM",
      description:
        "Preços de ativos da B3, ações/REITs nos EUA, dólar (USDBRL=X), taxas oficiais do Banco Central e cotas diárias de fundos de previdência na CVM são atualizados com cache e revalidação em segundo plano.",
      bullets: [
        "Validação de tickers na criação/edição e cache de 15 minutos com fallback para a última cotação válida.",
        "Atualização em segundo plano (Stale-While-Revalidate) para manter a navegação rápida no celular.",
        "Proventos automáticos da Renda Variável via B3 + Yahoo (cache de 12h), separando Dividendos, JCP (-15% IR), FIIs e EUA (-30% IR).",
        "Cotas diárias oficiais de fundos PGBL/VGBL via Dados Abertos da CVM (cache de 12h), com suporte a ICVM 555 e RCVM 175.",
        "Projeção de Renda Fixa (CDI, Selic, IPCA e Prefixado com IR progressivo ou isento), Previdência e Longo Prazo com inflação.",
      ],
      routes: [
        {
          href: "/carteira",
          label: "Ver cotações na Carteira",
          summary: "Valores atualizados em BRL e USD",
        },
        {
          href: "/evolucao",
          label: "Abrir Evolução e Projeções",
          summary: "Série histórica, Projeção RF e Longo Prazo",
        },
        {
          href: "/proventos",
          label: "Abrir Proventos",
          summary: "Dividendos estimados, DY/YoC, agenda e simulador",
        },
        {
          href: "/previdencia",
          label: "Abrir Previdência",
          summary: "Fundos PGBL/VGBL, cotas CVM, teto 12% e simulador",
        },
      ],
    },
    {
      id: "pending-launches",
      title: "Lançamentos Agendados e Pendentes",
      badge: "Pendências",
      description:
        "Agende aportes, vendas ou movimentações de Caixinhas sem precisar definir data e confirme somente quando a operação for executada — podendo ajustar o preço unitário real antes de efetivar.",
      bullets: [
        "Agende direto no Plano de Aporte (item individual ou o plano inteiro em 1 clique), nos modais de Lançamentos e Caixinhas ou pela própria tela de Pendentes.",
        "Pendências ficam 100% isoladas em tabelas dedicadas e nunca alteram o saldo da carteira, preço médio, evolução, proventos ou Caixinhas até você confirmar.",
        "Ao confirmar um aporte de Longo Prazo, edite o preço unitário executado com recálculo automático do total (ou da quantidade em ativos fracionados dos EUA), diferença frente ao valor agendado e atalho para a cotação em cache.",
        "A confirmação efetiva o lançamento atomicamente com registro em Eventos e suporte ao Desfazer/Refazer global.",
      ],
      routes: [
        {
          href: "/pendentes",
          label: "Abrir Pendentes",
          summary: "Central de confirmação para Longo Prazo e Caixinhas",
        },
      ],
    },
    {
      id: "audit-trail",
      title: "Histórico de Eventos e Desfazer/Refazer",
      badge: "Auditoria",
      description:
        "Toda criação, edição, exclusão ou reversão em Ativos, Lançamentos, Metas, Setores, Previdência Privada, Caixinhas e alterações diretas no Caixa do Mês gera um evento transacional na mesma operação de banco — permitindo corrigir erros de input na hora ou auditar tudo depois.",
      bullets: [
        "Botões globais de Voltar (Desfazer) e Avançar (Refazer) no topo mobile e na barra lateral desktop para desfazer ou refazer em 1 toque as alterações da sessão atual (incluindo o saldo do caixa em /mes), com aviso flutuante respeitando o Modo Privacidade e atalhos Ctrl/Cmd+Z no desktop.",
        "Filtro por pilar (Todos, Mês, Caixinhas ou Longo Prazo) na linha do tempo de Eventos para revisar decisões sem ruído.",
        "Alterações rotineiras de receitas, despesas e alocações do Controle do Mês, reordenação visual, aparência e segurança ficam fora da linha do tempo de auditoria.",
        "Suporte a reversão segura de múltiplos passos no mesmo item, movimentações e transferências pareadas.",
      ],
      routes: [
        {
          href: "/eventos",
          label: "Abrir Eventos",
          summary: "Linha do tempo auditável por pilar",
        },
      ],
    },
    {
      id: "appearance-privacy",
      title: "Aparência, Cópia Rápida e Modo Privacidade",
      badge: `${themeCount} temas`,
      description:
        "Adapte o visual ao seu conforto no celular ou desktop, copie valores numéricos com um toque e oculte seus saldos reais em ambientes públicos.",
      bullets: [
        `${themeCount} temas salvos localmente no dispositivo: ${themeNames}.`,
        "Cores semânticas consistentes em gráficos, classes de ativos e barra do navegador PWA.",
        "Toque em valores no Controle do Mês, Caixinhas, Longo Prazo e widgets da Home para copiar o número limpo (ex.: 1234,56) sem interferir na ordenação por arraste.",
        "Modo Privacidade mascara valores monetários em todas as telas e bloqueia a cópia rápida enquanto ativo (os exemplos didáticos desta página usam apenas valores fictícios).",
      ],
      routes: [
        {
          href: "/configuracoes",
          label: "Ajustar Aparência",
          summary: "Escolha o tema e ative o Modo Privacidade",
        },
      ],
    },
    {
      id: "security-lock",
      title: "Segurança e Bloqueio do App",
      badge: "PIN + Biometria",
      description:
        "Acesso fechado por conta Google autorizada e camada opcional de bloqueio local com PIN de 6 dígitos e biometria (WebAuthn).",
      bullets: [
        "Isolamento estrito por usuário em todas as rotas de página e API.",
        "Bloqueio fail-closed com janela deslizante de inatividade e proteção progressiva contra tentativas incorretas de PIN.",
        "Suporte a desbloqueio biométrico (Face ID, Touch ID ou impressão digital) via passkeys/WebAuthn.",
      ],
      routes: [
        {
          href: "/seguranca",
          label: "Configurar Segurança",
          summary: "PIN, tempo de bloqueio e dispositivos biométricos",
        },
      ],
    },
    {
      id: "offline-resilience",
      title: "Modo Offline e Internet Fraca",
      badge: "PWA Offline",
      description:
        "Consulte seus números, rode simuladores locais e registre movimentações do dia a dia mesmo em elevadores, metrô ou modo avião — com sincronização automática protegida contra duplicidades.",
      bullets: [
        "Service Worker e cache por usuário pré-carregam automaticamente em segundo plano todas as 14 telas de consulta do app ao abrir no Wi-Fi/4G (priorizando Início, Mês, Caixinhas, Carteira e Aporte), sem precisar visitá-las antes.",
        "Simuladores de Plano de Aporte (Compra e IR), Proventos, Previdência, Projeção de Longo Prazo e esta página funcionam no navegador com o último snapshot salvo (em Evolução, a aba Projeção RF e o filtro opcional de Previdência carregam sob demanda quando online ou via última consulta salva).",
        "Fila offline (Outbox) para ações do dia a dia no Controle do Mês, Caixinhas, Lançamentos e agendamentos pendentes, com preview imediato, respeito ao Modo Privacidade e proteção de idempotência no servidor.",
        "Integração fail-closed com o Bloqueio do App: mantém acesso durante a janela ativa e oculta imediatamente os dados em cache se o tempo expirar offline, além de painel de controle em Configurações.",
      ],
      routes: [
        {
          href: "/configuracoes",
          label: "Gerenciar Cache Offline",
          summary: "Atualizar telas salvas, pré-carregamento e limpeza local",
        },
      ],
    },
  ];
}

export function getDocumentedAboutRoutes(): string[] {
  const routes = new Set<string>();
  for (const pillar of ABOUT_PILLARS) {
    for (const route of pillar.routes) {
      routes.add(route.href);
    }
  }
  for (const bridge of ABOUT_PILLAR_BRIDGES) {
    routes.add(bridge.href);
  }
  for (const resource of getAboutResourcesCatalog()) {
    for (const route of resource.routes) {
      routes.add(route.href);
    }
  }
  return Array.from(routes).sort();
}

export const ABOUT_INVESTMENT_CLASS_COUNT = INVESTMENT_CLASSES.length;
