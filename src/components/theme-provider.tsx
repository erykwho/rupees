"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";
import {
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  getThemeDefinition,
  isDarkTheme,
  resolveTheme,
  THEME_STORAGE_KEY,
  type ThemeDefinition,
  type ThemeId,
} from "@/lib/themes";

export type Theme = ThemeId;
export { THEME_STORAGE_KEY };

interface ThemeContextValue {
  theme: Theme;
  themeDefinition: ThemeDefinition;
  isDark: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((listener) => listener());
}

function getClientTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_LIGHT_THEME;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    const prefersDark = window.matchMedia(
      "(prefers-color-scheme: dark)"
    ).matches;
    return resolveTheme(stored, prefersDark);
  } catch {
    return DEFAULT_LIGHT_THEME;
  }
}

function getServerTheme(): Theme {
  return DEFAULT_LIGHT_THEME;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) {
      emitChange();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function applyThemeToDOM(theme: Theme) {
  const def = getThemeDefinition(theme);
  const root = document.documentElement;
  root.dataset.theme = theme;

  if (def.mode === "dark") {
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  } else {
    root.classList.remove("dark");
    root.style.colorScheme = "light";
  }

  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.setAttribute("content", def.themeColor);
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore(subscribe, getClientTheme, getServerTheme);
  const themeDefinition = getThemeDefinition(theme);
  const isDark = isDarkTheme(theme);

  useEffect(() => {
    applyThemeToDOM(theme);
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors in restricted browsing contexts
    }
    applyThemeToDOM(next);
    emitChange();
  }, []);

  const toggleTheme = useCallback(() => {
    const current = getClientTheme();
    const next: Theme = isDarkTheme(current)
      ? DEFAULT_LIGHT_THEME
      : DEFAULT_DARK_THEME;
    setTheme(next);
  }, [setTheme]);

  return (
    <ThemeContext.Provider
      value={{ theme, themeDefinition, isDark, setTheme, toggleTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme deve ser usado dentro de ThemeProvider");
  }
  return ctx;
}
