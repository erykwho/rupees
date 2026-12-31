"use client";

import { useEffect, useRef } from "react";
import { ChevronDown, Pencil, StickyNote, X } from "lucide-react";
import {
  MONTHLY_ITEM_NOTES_MAX_LENGTH,
  normalizeMonthlyItemNotes,
} from "@/lib/domain/monthly-budget";
import { DRAG_REORDERING_DATA_ATTR } from "@/components/sortable-reorder";
import { cn } from "@/lib/utils";

const INTERACTIVE_TAGS = new Set([
  "BUTTON",
  "A",
  "INPUT",
  "TEXTAREA",
  "SELECT",
  "OPTION",
  "LABEL",
]);

/**
 * Returns true when a click inside a monthly row should NOT toggle the
 * expandable note panel (e.g., active drag-reorder, text selection, or nested
 * interactive controls such as checkboxes, CopyableValue, links, or action buttons).
 */
export function shouldIgnoreRowNoteToggle(
  target: EventTarget | null,
  boundary: EventTarget | null
): boolean {
  if (
    typeof document !== "undefined" &&
    document.documentElement.dataset[DRAG_REORDERING_DATA_ATTR] === "true"
  ) {
    return true;
  }

  if (typeof window !== "undefined") {
    const selectedText = window.getSelection?.()?.toString();
    if (selectedText && selectedText.trim().length > 0) {
      return true;
    }
  }

  let current: Element | null =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;

  while (current && current !== boundary) {
    if (
      INTERACTIVE_TAGS.has(current.tagName) ||
      current.getAttribute("role") === "button" ||
      current.getAttribute("role") === "link" ||
      current.getAttribute("data-copyable-value") === "true" ||
      current.getAttribute("data-no-dnd") === "true"
    ) {
      return true;
    }
    current = current.parentElement;
  }

  return false;
}

interface MonthlyItemNoteBadgeProps {
  itemName: string;
  hasNote: boolean;
  isExpanded: boolean;
  panelId: string;
  onToggle: () => void;
}

export function MonthlyItemNoteBadge({
  itemName,
  hasNote,
  isExpanded,
  panelId,
  onToggle,
}: MonthlyItemNoteBadgeProps) {
  if (hasNote) {
    return (
      <button
        type="button"
        data-no-dnd="true"
        aria-expanded={isExpanded}
        aria-controls={panelId}
        aria-label={
          isExpanded
            ? `Ocultar nota de ${itemName}`
            : `Ver nota de ${itemName}`
        }
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
        className={cn(
          "inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
          isExpanded
            ? "bg-brand-100 text-brand-800 dark:bg-brand-950/70 dark:text-brand-200"
            : "bg-amber-50 text-amber-700 hover:bg-amber-100/80 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950/80"
        )}
      >
        <StickyNote className="h-2.5 w-2.5 shrink-0" />
        <span>Nota</span>
        <ChevronDown
          className={cn(
            "h-2.5 w-2.5 shrink-0 transition-transform duration-150",
            isExpanded && "rotate-180"
          )}
        />
      </button>
    );
  }

  return (
    <button
      type="button"
      data-no-dnd="true"
      aria-expanded={isExpanded}
      aria-controls={panelId}
      aria-label={
        isExpanded
          ? `Fechar campo de nota de ${itemName}`
          : `Adicionar nota em ${itemName}`
      }
      title={isExpanded ? "Fechar nota" : "Adicionar nota"}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md px-1 py-0.5 text-[10px] transition-colors",
        isExpanded
          ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
          : "text-slate-300 hover:bg-slate-100 hover:text-slate-600 dark:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-300"
      )}
    >
      <ChevronDown
        className={cn(
          "h-3 w-3 shrink-0 transition-transform duration-150",
          isExpanded && "rotate-180"
        )}
      />
    </button>
  );
}

interface MonthlyItemNotePanelProps {
  panelId: string;
  itemName: string;
  savedNote: string | null | undefined;
  isRecurring: boolean;
  isTempOffline: boolean;
  isEditing: boolean;
  draft: string;
  saving: boolean;
  onDraftChange: (value: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSave: () => void;
  onClose: () => void;
}

export function MonthlyItemNotePanel({
  panelId,
  itemName,
  savedNote,
  isRecurring,
  isTempOffline,
  isEditing,
  draft,
  saving,
  onDraftChange,
  onStartEdit,
  onCancelEdit,
  onSave,
  onClose,
}: MonthlyItemNotePanelProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const normalizedSaved = normalizeMonthlyItemNotes(savedNote);
  const normalizedDraft = normalizeMonthlyItemNotes(draft);
  const hasSavedNote = normalizedSaved !== null;
  const isDirty = normalizedDraft !== normalizedSaved;

  useEffect(() => {
    if (!isEditing || isTempOffline) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [isEditing, isTempOffline]);

  return (
    <div
      id={panelId}
      data-no-dnd="true"
      onClick={(event) => event.stopPropagation()}
      className="select-text cursor-auto px-4 pb-3 pt-0.5"
    >
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <StickyNote className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Nota
            </span>
            {isRecurring && (
              <span className="truncate text-[10px] text-slate-400 dark:text-slate-500">
                · Clona p/ próximos meses
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!isEditing && hasSavedNote && !isTempOffline && (
              <button
                type="button"
                onClick={onStartEdit}
                className="inline-flex h-6 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <Pencil className="h-3 w-3" />
                <span>Editar</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={`Fechar nota de ${itemName}`}
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {!isEditing && hasSavedNote ? (
          <>
            <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-700 dark:text-slate-200">
              {normalizedSaved}
            </p>
            {isTempOffline && (
              <p className="mt-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                Aguardando sincronização para editar esta nota.
              </p>
            )}
          </>
        ) : isTempOffline ? (
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Este lançamento foi criado offline e precisa sincronizar antes de
            adicionar notas.
          </p>
        ) : (
          <div className="mt-1.5 space-y-2">
            <textarea
              ref={textareaRef}
              rows={3}
              maxLength={MONTHLY_ITEM_NOTES_MAX_LENGTH}
              value={draft}
              disabled={saving}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (
                  (event.metaKey || event.ctrlKey) &&
                  event.key === "Enter" &&
                  isDirty &&
                  !saving
                ) {
                  event.preventDefault();
                  onSave();
                } else if (event.key === "Escape" && !saving) {
                  event.preventDefault();
                  onCancelEdit();
                }
              }}
              aria-label={`Nota de ${itemName}`}
              placeholder={
                isRecurring
                  ? "Anote detalhes importantes (vencimento, chave Pix, reajuste...). Será clonada nos próximos meses."
                  : "Adicione uma nota para este lançamento..."
              }
              className="w-full resize-y rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-base leading-relaxed text-slate-900 placeholder:text-slate-400 outline-none focus:border-brand-500 disabled:opacity-60 sm:text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {hasSavedNote && draft.trim().length > 0 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => onDraftChange("")}
                    className="text-[11px] font-medium text-rose-600 hover:underline disabled:opacity-50 dark:text-rose-400"
                  >
                    Limpar nota
                  </button>
                )}
                {draft.length >= 1600 && (
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                    {draft.length}/{MONTHLY_ITEM_NOTES_MAX_LENGTH}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onCancelEdit}
                  className="h-7 rounded-lg border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={saving || !isDirty}
                  onClick={onSave}
                  className="h-7 rounded-lg bg-brand-600 px-3 text-[11px] font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {saving ? "Salvando..." : "Salvar"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
