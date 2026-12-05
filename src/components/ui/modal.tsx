"use client";

import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ModalSize = "sm" | "md" | "lg" | "xl" | "3xl";
export type ModalMobileVariant = "sheet" | "center";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  ariaLabel?: string;
  size?: ModalSize;
  mobileVariant?: ModalMobileVariant;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  preventClose?: boolean;
  hideCloseButton?: boolean;
  footer?: ReactNode;
  bodyClassName?: string;
  panelClassName?: string;
  children: ReactNode;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-lg",
  xl: "sm:max-w-xl",
  "3xl": "sm:max-w-3xl",
};

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

// Module-level reference-counted scroll lock & Escape stack
let bodyLockCount = 0;
let savedBodyOverflow: string | null = null;
const escapeStack: symbol[] = [];

export function acquireModalBodyLock(): void {
  if (typeof document === "undefined") return;
  if (bodyLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  bodyLockCount += 1;
}

export function releaseModalBodyLock(): void {
  if (typeof document === "undefined") return;
  bodyLockCount = Math.max(0, bodyLockCount - 1);
  if (bodyLockCount === 0) {
    document.body.style.overflow = savedBodyOverflow ?? "";
    savedBodyOverflow = null;
  }
}

/** Exposed strictly for unit tests to inspect lock balance. */
export function __getModalBodyLockCountForTests(): number {
  return bodyLockCount;
}

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  ariaLabel,
  size = "md",
  mobileVariant = "sheet",
  closeOnBackdrop = true,
  closeOnEscape = true,
  preventClose = false,
  hideCloseButton = false,
  footer,
  bodyClassName,
  panelClassName,
  children,
}: ModalProps) {
  const isClient = useIsClient();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const preventCloseRef = useRef(preventClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    preventCloseRef.current = preventClose;
  }, [preventClose]);

  // StrictMode-safe body scroll lock with local `locked` guard
  useEffect(() => {
    if (!open) return;
    let locked = false;
    acquireModalBodyLock();
    locked = true;
    return () => {
      if (locked) {
        locked = false;
        releaseModalBodyLock();
      }
    };
  }, [open]);

  // Top-of-stack Escape handler + lightweight Tab focus trap + focus restore
  useEffect(() => {
    if (!open) return;

    const modalToken = Symbol("modal");
    escapeStack.push(modalToken);

    const prevFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    // Move initial focus inside panel if focus is currently outside
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) {
      const firstFocusable =
        panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      if (firstFocusable) {
        firstFocusable.focus({ preventScroll: true });
      } else {
        panel.focus({ preventScroll: true });
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (escapeStack[escapeStack.length - 1] !== modalToken) return;

      if (event.key === "Escape") {
        if (!closeOnEscape || preventCloseRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key === "Tab" && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);

        if (focusables.length === 0) {
          event.preventDefault();
          panelRef.current.focus();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (event.shiftKey) {
          if (active === first || !panelRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !panelRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      const idx = escapeStack.lastIndexOf(modalToken);
      if (idx !== -1) {
        escapeStack.splice(idx, 1);
      }
      if (prevFocused && prevFocused.isConnected) {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, [open, closeOnEscape]);

  if (!open || !isClient) return null;

  const isSheet = mobileVariant === "sheet";
  const hasHeader = Boolean(title || subtitle || icon || !hideCloseButton);

  const modalNode = (
    <div
      className={cn(
        "fixed inset-0 z-50 flex justify-center bg-slate-900/50 backdrop-blur-xs dark:bg-slate-950/70",
        isSheet ? "items-end p-0 sm:items-center sm:p-4" : "items-center p-4"
      )}
      onMouseDown={(e) => {
        if (
          e.target === e.currentTarget &&
          closeOnBackdrop &&
          !preventClose
        ) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={!title ? ariaLabel : undefined}
        tabIndex={-1}
        className={cn(
          "flex max-h-[92dvh] w-full flex-col overflow-hidden border border-slate-200/90 bg-white shadow-2xl focus:outline-none dark:border-slate-800 dark:bg-slate-900",
          isSheet
            ? "rounded-t-2xl sm:rounded-2xl"
            : "rounded-2xl",
          SIZE_CLASSES[size],
          panelClassName
        )}
      >
        {hasHeader && (
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
            <div className="flex min-w-0 items-start gap-3">
              {icon && <div className="shrink-0 pt-0.5">{icon}</div>}
              <div className="min-w-0">
                {title && (
                  <h2
                    id={titleId}
                    className="text-base font-semibold leading-snug text-slate-900 dark:text-slate-100"
                  >
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            {!hideCloseButton && (
              <button
                type="button"
                onClick={() => {
                  if (!preventClose) onClose();
                }}
                disabled={preventClose}
                aria-label="Fechar modal"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        <div
          className={cn(
            "min-h-0 flex-1 overflow-y-auto px-5 py-4",
            !footer &&
              isSheet &&
              "pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5",
            bodyClassName
          )}
        >
          {children}
        </div>

        {footer && (
          <div
            className={cn(
              "shrink-0 border-t border-slate-200/80 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/80",
              isSheet &&
                "pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-3.5"
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(modalNode, document.body);
}
