export type NavIconKey =
  | "layout-dashboard"
  | "calendar-clock"
  | "calendar-check"
  | "piggy-bank"
  | "pie-chart"
  | "trending-up"
  | "coins"
  | "landmark"
  | "arrow-left-right"
  | "compass"
  | "target"
  | "history"
  | "settings"
  | "shield"
  | "info";

export interface AppNavItem {
  href: string;
  label: string;
  fullLabel: string;
  iconKey: NavIconKey;
}

export interface AppNavGroup {
  id: "overview" | "today" | "tomorrow" | "long-term" | "system";
  title?: string;
  items: AppNavItem[];
}

export const APP_NAV_GROUPS: AppNavGroup[] = [
  {
    id: "overview",
    items: [
      {
        href: "/",
        label: "Início",
        fullLabel: "Início",
        iconKey: "layout-dashboard",
      },
      {
        href: "/pendentes",
        label: "Pendentes",
        fullLabel: "Pendentes",
        iconKey: "calendar-clock",
      },
    ],
  },
  {
    id: "today",
    title: "Hoje",
    items: [
      {
        href: "/mes",
        label: "Mês",
        fullLabel: "Controle do Mês",
        iconKey: "calendar-check",
      },
    ],
  },
  {
    id: "tomorrow",
    title: "Amanhã",
    items: [
      {
        href: "/caixinhas",
        label: "Caixinhas",
        fullLabel: "Caixinhas",
        iconKey: "piggy-bank",
      },
    ],
  },
  {
    id: "long-term",
    title: "Longo Prazo",
    items: [
      {
        href: "/carteira",
        label: "Carteira",
        fullLabel: "Carteira",
        iconKey: "pie-chart",
      },
      {
        href: "/evolucao",
        label: "Evolução",
        fullLabel: "Evolução",
        iconKey: "trending-up",
      },
      {
        href: "/proventos",
        label: "Proventos",
        fullLabel: "Proventos",
        iconKey: "coins",
      },
      {
        href: "/previdencia",
        label: "Previdência",
        fullLabel: "Previdência Privada",
        iconKey: "landmark",
      },
      {
        href: "/lancamentos",
        label: "Lançamentos",
        fullLabel: "Lançamentos",
        iconKey: "arrow-left-right",
      },
      {
        href: "/aporte",
        label: "Aporte",
        fullLabel: "Plano de Aporte",
        iconKey: "compass",
      },
      {
        href: "/objetivos",
        label: "Alocação",
        fullLabel: "Alocação",
        iconKey: "target",
      },
    ],
  },
  {
    id: "system",
    title: "Sistema",
    items: [
      {
        href: "/eventos",
        label: "Eventos",
        fullLabel: "Eventos",
        iconKey: "history",
      },
      {
        href: "/configuracoes",
        label: "Configurações",
        fullLabel: "Configurações",
        iconKey: "settings",
      },
      {
        href: "/seguranca",
        label: "Segurança",
        fullLabel: "Segurança",
        iconKey: "shield",
      },
      {
        href: "/sobre",
        label: "Sobre",
        fullLabel: "Sobre",
        iconKey: "info",
      },
    ],
  },
];

export const APP_NAV_ITEMS: AppNavItem[] = APP_NAV_GROUPS.flatMap(
  (group) => group.items
);

export const APP_NAV_ROUTES: string[] = APP_NAV_ITEMS.map((item) => item.href);

export const MOBILE_NAV_HREFS = ["/", "/mes", "/caixinhas", "/aporte"] as const;
