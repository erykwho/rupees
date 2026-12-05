"use client";

import { createContext, useContext, useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Shared mobile-first input/select base classes.
 * Uses `text-base sm:text-sm` (>= 16px on mobile) to prevent iOS Safari
 * auto-zoom on focus while keeping compact desktop density.
 */
export const INPUT_BASE_CLASS =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 transition-colors placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:placeholder:text-slate-500";

export const SELECT_BASE_CLASS =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 transition-colors focus:border-brand-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100";

const FormFieldIdContext = createContext<string | undefined>(undefined);

/**
 * Reads the auto-generated `id` from the nearest `<FormField>` ancestor so
 * nested controls (even inside prefix/suffix wrappers like `R$ <input />`)
 * stay properly associated with `<label htmlFor>`.
 */
export function useFormFieldId(): string | undefined {
  return useContext(FormFieldIdContext);
}

export interface FormFieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  htmlFor?: string;
  className?: string;
  children: ReactNode | ((fieldId: string) => ReactNode);
}

export function FormField({
  label,
  hint,
  error,
  required = false,
  htmlFor,
  className,
  children,
}: FormFieldProps) {
  const generatedId = useId();
  const fieldId = htmlFor ?? generatedId;

  return (
    <FormFieldIdContext.Provider value={fieldId}>
      <div className={cn("space-y-1", className)}>
        <label
          htmlFor={fieldId}
          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
        >
          {label}
          {required && (
            <span aria-hidden="true" className="ml-0.5 text-rose-500">
              *
            </span>
          )}
        </label>

        {typeof children === "function" ? children(fieldId) : children}

        {error ? (
          <p role="alert" className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
            {error}
          </p>
        ) : hint ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {hint}
          </p>
        ) : null}
      </div>
    </FormFieldIdContext.Provider>
  );
}
