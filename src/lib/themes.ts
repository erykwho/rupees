import type { AssetClassKey } from "@/lib/domain/types";

export const THEME_STORAGE_KEY = "rupees-theme";

export const THEME_IDS = ["light", "paper", "dark", "dracula", "nord"] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export type ThemeMode = "light" | "dark";

export const DEFAULT_LIGHT_THEME: ThemeId = "light";
export const DEFAULT_DARK_THEME: ThemeId = "dark";

export interface ThemePreviewColors {
  background: string;
  surface: string;
  border: string;
  text: string;
  mutedText: string;
  accent: string;
  accentFill: string;
  positive: string;
  negative: string;
}

export interface ThemeChartPalette {
  grid: string;
  gridSoft: string;
  axisTick: string;
  refLine: string;
  positive: string;
  positiveGrad: string;
  negative: string;
  negativeGrad: string;
  secondary: string;
  secondaryGrad: string;
  nominal: string;
  cost: string;
  pension: string;
}

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  description: string;
  mode: ThemeMode;
  themeColor: string;
  preview: ThemePreviewColors;
  assetClassColors: Record<AssetClassKey, string>;
  chartPalette: ThemeChartPalette;
}

export const THEME_DEFINITIONS: Record<ThemeId, ThemeDefinition> = {
  light: {
    id: "light",
    name: "Claro",
    description: "Neutro e luminoso",
    mode: "light",
    themeColor: "#059669",
    preview: {
      background: "#f6f7f9",
      surface: "#ffffff",
      border: "#e2e8f0",
      text: "#0f172a",
      mutedText: "#64748b",
      accent: "#047857",
      accentFill: "#059669",
      positive: "#10b981",
      negative: "#f43f5e",
    },
    assetClassColors: {
      FIXED_INCOME: "#ec4899",
      BR_STOCK: "#10b981",
      BR_FII: "#8b5cf6",
      US_STOCK: "#0ea5e9",
      US_REIT: "#f59e0b",
      EMERGENCY_RESERVE: "#64748b",
    },
    chartPalette: {
      grid: "#e2e8f0",
      gridSoft: "#f1f5f9",
      axisTick: "#64748b",
      refLine: "#94a3b8",
      positive: "#10b981",
      positiveGrad: "#059669",
      negative: "#f43f5e",
      negativeGrad: "#e11d48",
      secondary: "#0ea5e9",
      secondaryGrad: "#0284c7",
      nominal: "#6366f1",
      cost: "#64748b",
      pension: "#0891b2",
    },
  },
  paper: {
    id: "paper",
    name: "Papel & Areia",
    description: "Creme quente e suave",
    mode: "light",
    themeColor: "#f2ece1",
    preview: {
      background: "#f2ece1",
      surface: "#fdfbf7",
      border: "#e3d9c8",
      text: "#231f1a",
      mutedText: "#696054",
      accent: "#22563f",
      accentFill: "#2b694e",
      positive: "#2f7a5a",
      negative: "#b53d32",
    },
    assetClassColors: {
      FIXED_INCOME: "#b84d6f",
      BR_STOCK: "#2f7a5a",
      BR_FII: "#7b5ea7",
      US_STOCK: "#2e7496",
      US_REIT: "#c48224",
      EMERGENCY_RESERVE: "#746c61",
    },
    chartPalette: {
      grid: "#e3d9c8",
      gridSoft: "#ece4d7",
      axisTick: "#696054",
      refLine: "#a39887",
      positive: "#2f7a5a",
      positiveGrad: "#22563f",
      negative: "#b53d32",
      negativeGrad: "#963027",
      secondary: "#2e7496",
      secondaryGrad: "#245d79",
      nominal: "#7b5ea7",
      cost: "#7c7265",
      pension: "#1f7a8c",
    },
  },
  dark: {
    id: "dark",
    name: "Café & Pedra",
    description: "Pedra quente de baixo contraste",
    mode: "dark",
    themeColor: "#181715",
    preview: {
      background: "#181715",
      surface: "#211f1c",
      border: "#2d2a25",
      text: "#e6e2da",
      mutedText: "#a39c92",
      accent: "#7eb88c",
      accentFill: "#4a7d5a",
      positive: "#7eb88c",
      negative: "#d4887c",
    },
    assetClassColors: {
      FIXED_INCOME: "#c77d99",
      BR_STOCK: "#7eb88c",
      BR_FII: "#a892c9",
      US_STOCK: "#7da9bf",
      US_REIT: "#d2ab67",
      EMERGENCY_RESERVE: "#8c8478",
    },
    chartPalette: {
      grid: "#2d2a25",
      gridSoft: "#2d2a25",
      axisTick: "#a39c92",
      refLine: "#554f47",
      positive: "#7eb88c",
      positiveGrad: "#7eb88c",
      negative: "#d4887c",
      negativeGrad: "#d4887c",
      secondary: "#7da9bf",
      secondaryGrad: "#7da9bf",
      nominal: "#9a99cc",
      cost: "#8c8478",
      pension: "#6fb3b8",
    },
  },
  dracula: {
    id: "dracula",
    name: "Dracula",
    description: "Escuro vibrante com roxo e néon",
    mode: "dark",
    themeColor: "#282a36",
    preview: {
      background: "#282a36",
      surface: "#313442",
      border: "#44475a",
      text: "#f8f8f2",
      mutedText: "#9aa4cf",
      accent: "#bd93f9",
      accentFill: "#7349c7",
      positive: "#50fa7b",
      negative: "#ff7a85",
    },
    assetClassColors: {
      FIXED_INCOME: "#ff79c6",
      BR_STOCK: "#50fa7b",
      BR_FII: "#bd93f9",
      US_STOCK: "#8be9fd",
      US_REIT: "#ffb86c",
      EMERGENCY_RESERVE: "#6272a4",
    },
    chartPalette: {
      grid: "#3a3d4f",
      gridSoft: "#3a3d4f",
      axisTick: "#9aa4cf",
      refLine: "#6272a4",
      positive: "#50fa7b",
      positiveGrad: "#50fa7b",
      negative: "#ff6e7a",
      negativeGrad: "#ff5555",
      secondary: "#8be9fd",
      secondaryGrad: "#8be9fd",
      nominal: "#bd93f9",
      cost: "#9aa4cf",
      pension: "#f1fa8c",
    },
  },
  nord: {
    id: "nord",
    name: "Nord",
    description: "Escuro ártico azul-acinzentado",
    mode: "dark",
    themeColor: "#2e3440",
    preview: {
      background: "#2e3440",
      surface: "#363d4c",
      border: "#434c5e",
      text: "#eceff4",
      mutedText: "#a5b2c7",
      accent: "#88c0d0",
      accentFill: "#436689",
      positive: "#a3be8c",
      negative: "#e7949c",
    },
    assetClassColors: {
      FIXED_INCOME: "#b48ead",
      BR_STOCK: "#a3be8c",
      BR_FII: "#81a1c1",
      US_STOCK: "#88c0d0",
      US_REIT: "#ebcb8b",
      EMERGENCY_RESERVE: "#616e88",
    },
    chartPalette: {
      grid: "#3b4252",
      gridSoft: "#3b4252",
      axisTick: "#a5b2c7",
      refLine: "#4c566a",
      positive: "#a3be8c",
      positiveGrad: "#a3be8c",
      negative: "#d07a82",
      negativeGrad: "#bf616a",
      secondary: "#88c0d0",
      secondaryGrad: "#81a1c1",
      nominal: "#b48ead",
      cost: "#8896ab",
      pension: "#8fbcbb",
    },
  },
};

export const THEMES: readonly ThemeDefinition[] = THEME_IDS.map(
  (id) => THEME_DEFINITIONS[id]
);

export const LIGHT_THEMES: readonly ThemeDefinition[] = THEMES.filter(
  (theme) => theme.mode === "light"
);

export const DARK_THEMES: readonly ThemeDefinition[] = THEMES.filter(
  (theme) => theme.mode === "dark"
);

export function isThemeId(value: unknown): value is ThemeId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(THEME_DEFINITIONS, value)
  );
}

export function resolveTheme(
  stored: string | null | undefined,
  prefersDark: boolean
): ThemeId {
  if (isThemeId(stored)) {
    return stored;
  }
  return prefersDark ? DEFAULT_DARK_THEME : DEFAULT_LIGHT_THEME;
}

export function getThemeDefinition(theme: ThemeId): ThemeDefinition {
  return THEME_DEFINITIONS[theme];
}

export function isDarkTheme(theme: ThemeId): boolean {
  return THEME_DEFINITIONS[theme].mode === "dark";
}

/**
 * Generates the inline head script that applies data-theme, .dark, colorScheme,
 * and meta[name="theme-color"] synchronously before React hydration (zero FOUC).
 */
export function buildThemeInitScript(): string {
  const map: Record<ThemeId, { d: number; c: string }> = {
    light: { d: 0, c: THEME_DEFINITIONS.light.themeColor },
    paper: { d: 0, c: THEME_DEFINITIONS.paper.themeColor },
    dark: { d: 1, c: THEME_DEFINITIONS.dark.themeColor },
    dracula: { d: 1, c: THEME_DEFINITIONS.dracula.themeColor },
    nord: { d: 1, c: THEME_DEFINITIONS.nord.themeColor },
  };
  return `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var M=${JSON.stringify(map)};var s=localStorage.getItem(k);var t=s&&Object.prototype.hasOwnProperty.call(M,s)?s:(window.matchMedia("(prefers-color-scheme: dark)").matches?"${DEFAULT_DARK_THEME}":"${DEFAULT_LIGHT_THEME}");var cfg=M[t];var r=document.documentElement;r.dataset.theme=t;if(cfg.d){r.classList.add("dark");r.style.colorScheme="dark";}else{r.classList.remove("dark");r.style.colorScheme="light";}var m=document.querySelector('meta[name="theme-color"]');if(m){m.setAttribute("content",cfg.c);}}catch(e){}})();`;
}
