"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { DARK_THEMES, LIGHT_THEMES, type ThemeDefinition } from "@/lib/themes";
import { cn } from "@/lib/utils";

type PopoverPlacement = "bottom-end" | "bottom-start" | "top-start";

interface ThemeToggleProps {
  className?: string;
  placement?: PopoverPlacement;
}

const PLACEMENT_CLASSES: Record<PopoverPlacement, string> = {
  "bottom-end": "top-full right-0 mt-1.5",
  "bottom-start": "top-full left-0 mt-1.5",
  "top-start": "bottom-full left-0 mb-1.5",
};

function ThemeSwatchDots({ themeDef }: { themeDef: ThemeDefinition }) {
  return (
    <span className="flex shrink-0 items-center -space-x-1" aria-hidden="true">
      <span
        className="h-3.5 w-3.5 rounded-full border shadow-2xs"
        style={{
          backgroundColor: themeDef.preview.background,
          borderColor: themeDef.preview.border,
        }}
      />
      <span
        className="h-3.5 w-3.5 rounded-full border border-white/40 shadow-2xs"
        style={{ backgroundColor: themeDef.preview.accent }}
      />
      <span
        className="h-3.5 w-3.5 rounded-full border border-white/40 shadow-2xs"
        style={{ backgroundColor: themeDef.preview.positive }}
      />
    </span>
  );
}

export function ThemeToggle({
  className,
  placement = "bottom-end",
}: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent | TouchEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function renderThemeOption(item: ThemeDefinition) {
    const isSelected = theme === item.id;
    return (
      <button
        key={item.id}
        type="button"
        role="menuitemradio"
        aria-checked={isSelected}
        onClick={() => {
          setTheme(item.id);
          setOpen(false);
        }}
        className={cn(
          "flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
          isSelected
            ? "bg-brand-50 font-semibold text-brand-800 dark:bg-brand-950/70 dark:text-brand-300"
            : "font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <ThemeSwatchDots themeDef={item} />
          <span className="truncate">{item.name}</span>
        </span>
        {isSelected && (
          <Check className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" />
        )}
      </button>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title="Selecionar tema"
        aria-label="Selecionar tema"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={cn(
          "relative inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100",
          open &&
            "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100",
          className
        )}
      >
        <Moon className="hidden h-4 w-4 dark:block" />
        <Sun className="block h-4 w-4 dark:hidden" />
        <span
          aria-hidden="true"
          className="absolute right-1 bottom-1 h-1.5 w-1.5 rounded-full bg-brand-500 dark:bg-brand-400"
        />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Temas de aparência"
          className={cn(
            "absolute z-50 w-52 overflow-hidden rounded-xl border border-slate-200/90 bg-white p-1.5 shadow-lg dark:border-slate-700/80 dark:bg-slate-900",
            PLACEMENT_CLASSES[placement]
          )}
        >
          <p className="px-2.5 pt-1 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
            Claros
          </p>
          <div className="space-y-0.5">
            {LIGHT_THEMES.map((item) => renderThemeOption(item))}
          </div>

          <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />

          <p className="px-2.5 pt-0.5 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
            Escuros
          </p>
          <div className="space-y-0.5">
            {DARK_THEMES.map((item) => renderThemeOption(item))}
          </div>
        </div>
      )}
    </div>
  );
}
