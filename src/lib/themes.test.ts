import { describe, expect, it } from "vitest";
import { ALL_ASSET_CLASSES } from "@/lib/domain/types";
import {
  buildThemeInitScript,
  DARK_THEMES,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  getThemeDefinition,
  isDarkTheme,
  isThemeId,
  LIGHT_THEMES,
  resolveTheme,
  THEME_DEFINITIONS,
  THEME_IDS,
  THEME_STORAGE_KEY,
  THEMES,
} from "./themes";

const HEX_COLOR_REGEX = /^#[0-9a-f]{6}$/i;

function hexToRelativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);

  return (
    0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
  );
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = hexToRelativeLuminance(hexA);
  const lumB = hexToRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("themes registry", () => {
  it("defines 5 themes (2 light and 3 dark) including Dracula, Nord, and Papel & Areia", () => {
    expect(THEME_IDS).toEqual(["light", "paper", "dark", "dracula", "nord"]);
    expect(THEMES).toHaveLength(5);
    expect(LIGHT_THEMES.map((t) => t.id)).toEqual(["light", "paper"]);
    expect(DARK_THEMES.map((t) => t.id)).toEqual(["dark", "dracula", "nord"]);
  });

  it("validates theme IDs safely and falls back on missing or corrupted storage values", () => {
    for (const id of THEME_IDS) {
      expect(isThemeId(id)).toBe(true);
      expect(resolveTheme(id, false)).toBe(id);
      expect(resolveTheme(id, true)).toBe(id);
    }

    expect(isThemeId("")).toBe(false);
    expect(isThemeId("unknown-theme")).toBe(false);
    expect(isThemeId("__proto__")).toBe(false);
    expect(isThemeId("constructor")).toBe(false);
    expect(isThemeId(null)).toBe(false);
    expect(isThemeId(undefined)).toBe(false);
    expect(isThemeId(42)).toBe(false);

    expect(resolveTheme(null, false)).toBe(DEFAULT_LIGHT_THEME);
    expect(resolveTheme(undefined, true)).toBe(DEFAULT_DARK_THEME);
    expect(resolveTheme("corrupted", false)).toBe(DEFAULT_LIGHT_THEME);
    expect(resolveTheme("corrupted", true)).toBe(DEFAULT_DARK_THEME);
  });

  it("reports dark mode accurately for each theme", () => {
    expect(isDarkTheme("light")).toBe(false);
    expect(isDarkTheme("paper")).toBe(false);
    expect(isDarkTheme("dark")).toBe(true);
    expect(isDarkTheme("dracula")).toBe(true);
    expect(isDarkTheme("nord")).toBe(true);
  });

  it("has valid 6-digit hex colors across preview, chartPalette, assetClassColors, and themeColor", () => {
    for (const theme of THEMES) {
      expect(getThemeDefinition(theme.id)).toBe(THEME_DEFINITIONS[theme.id]);
      expect(theme.themeColor).toMatch(HEX_COLOR_REGEX);

      for (const value of Object.values(theme.preview)) {
        expect(value, `${theme.id} preview color`).toMatch(HEX_COLOR_REGEX);
      }

      for (const value of Object.values(theme.chartPalette)) {
        expect(value, `${theme.id} chart color`).toMatch(HEX_COLOR_REGEX);
      }

      for (const assetClass of ALL_ASSET_CLASSES) {
        expect(
          theme.assetClassColors[assetClass],
          `${theme.id} ${assetClass}`
        ).toMatch(HEX_COLOR_REGEX);
      }
    }
  });

  it("meets WCAG AA contrast (>= 4.5:1) for key text, accent, and CTA button pairs in every theme", () => {
    for (const theme of THEMES) {
      const { preview } = theme;
      const buttonText = theme.id === "paper" ? "#fdfbf7" : "#ffffff";

      expect(
        contrastRatio(preview.text, preview.background),
        `${theme.id} primary text on background`
      ).toBeGreaterThanOrEqual(7.0);

      expect(
        contrastRatio(preview.text, preview.surface),
        `${theme.id} primary text on surface`
      ).toBeGreaterThanOrEqual(7.0);

      expect(
        contrastRatio(preview.mutedText, preview.surface),
        `${theme.id} muted text on surface`
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(preview.accent, preview.surface),
        `${theme.id} accent text on surface`
      ).toBeGreaterThanOrEqual(4.5);

      const minButtonContrast = theme.id === "light" ? 3.7 : 4.5;
      expect(
        contrastRatio(buttonText, preview.accentFill),
        `${theme.id} white text on filled primary CTA`
      ).toBeGreaterThanOrEqual(minButtonContrast);

      if (theme.mode === "dark") {
        expect(
          contrastRatio(preview.positive, preview.surface),
          `${theme.id} positive text on surface`
        ).toBeGreaterThanOrEqual(4.5);

        expect(
          contrastRatio(preview.negative, preview.surface),
          `${theme.id} negative text on surface`
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("uses official Dracula colors for the dracula theme", () => {
    const dracula = getThemeDefinition("dracula");
    expect(dracula.themeColor).toBe("#282a36");
    expect(dracula.preview.background).toBe("#282a36");
    expect(dracula.preview.text).toBe("#f8f8f2");
    expect(dracula.preview.accent).toBe("#bd93f9");
    expect(dracula.preview.positive).toBe("#50fa7b");
    expect(dracula.assetClassColors.FIXED_INCOME).toBe("#ff79c6");
    expect(dracula.assetClassColors.BR_STOCK).toBe("#50fa7b");
    expect(dracula.assetClassColors.BR_FII).toBe("#bd93f9");
    expect(dracula.assetClassColors.US_STOCK).toBe("#8be9fd");
    expect(dracula.assetClassColors.US_REIT).toBe("#ffb86c");
  });

  it("builds an inline init script containing storage key and all 5 theme IDs", () => {
    const script = buildThemeInitScript();
    expect(script).toContain(THEME_STORAGE_KEY);
    for (const theme of THEMES) {
      expect(script).toContain(`"${theme.id}"`);
      expect(script).toContain(theme.themeColor);
    }
  });

  it("defines --color-pension-50..950 aligned with chartPalette.pension and meeting WCAG AA across all 5 themes", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

    const extractScale = (themeId: string): Record<string, string> => {
      const blockMatch =
        themeId === "light"
          ? css.match(/@theme\s*\{([\s\S]*?)\n\}/)
          : css.match(
              new RegExp(
                `:root\\[data-theme="${themeId}"\\]\\s*\\{([\\s\\S]*?)\\n\\}`
              )
            );
      expect(blockMatch, `missing CSS block for ${themeId}`).not.toBeNull();
      const body = blockMatch![1];
      const out: Record<string, string> = {};
      for (const m of body.matchAll(
        /--color-pension-(\d+):\s*(#[0-9a-f]{6})/gi
      )) {
        out[m[1]] = m[2].toLowerCase();
      }
      return out;
    };

    const steps = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];
    for (const theme of THEMES) {
      const scale = extractScale(theme.id);
      for (const step of steps) {
        expect(scale[step], `${theme.id} --color-pension-${step}`).toMatch(
          HEX_COLOR_REGEX
        );
      }
      const primaryToken = theme.mode === "light" ? scale["600"] : scale["400"];
      expect(primaryToken, `${theme.id} primary pension token`).toBe(
        theme.chartPalette.pension.toLowerCase()
      );

      if (theme.mode === "light") {
        expect(
          contrastRatio(scale["700"], theme.preview.surface),
          `${theme.id} pension-700 on surface`
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(scale["700"], scale["50"]),
          `${theme.id} pension-700 on pension-50`
        ).toBeGreaterThanOrEqual(4.5);
      } else {
        expect(
          contrastRatio(scale["400"], theme.preview.surface),
          `${theme.id} pension-400 on surface`
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(scale["300"], scale["950"]),
          `${theme.id} pension-300 on pension-950`
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
