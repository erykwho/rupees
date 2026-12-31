import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MonthlyItemNoteBadge,
  MonthlyItemNotePanel,
  shouldIgnoreRowNoteToggle,
} from "@/components/monthly-item-note-panel";
import { DRAG_REORDERING_DATA_ATTR } from "@/components/sortable-reorder";

interface FakeElement {
  tagName: string;
  attrs: Record<string, string>;
  parentElement: FakeElement | null;
  getAttribute: (name: string) => string | null;
}

function makeFakeElement(
  tagName: string,
  attrs: Record<string, string> = {},
  parentElement: FakeElement | null = null
): FakeElement {
  return {
    tagName,
    attrs,
    parentElement,
    getAttribute(name: string) {
      return this.attrs[name] ?? null;
    },
  };
}

describe("MonthlyItemNotePanel & row tap guard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders a compact 'Nota' pill when a note exists and a subtle chevron trigger when empty", () => {
    const withNoteHtml = renderToStaticMarkup(
      <MonthlyItemNoteBadge
        itemName="Aluguel"
        hasNote
        isExpanded={false}
        panelId="monthly-note-expense-e1"
        onToggle={() => {}}
      />
    );
    expect(withNoteHtml).toContain("Nota");
    expect(withNoteHtml).toContain('data-no-dnd="true"');
    expect(withNoteHtml).toContain('aria-expanded="false"');
    expect(withNoteHtml).toContain('aria-controls="monthly-note-expense-e1"');

    const emptyHtml = renderToStaticMarkup(
      <MonthlyItemNoteBadge
        itemName="Aluguel"
        hasNote={false}
        isExpanded={false}
        panelId="monthly-note-expense-e1"
        onToggle={() => {}}
      />
    );
    expect(emptyHtml).not.toContain(">Nota<");
    expect(emptyHtml).toContain('aria-label="Adicionar nota em Aluguel"');
  });

  it("renders read-only panel with recurring clone hint and Editar button when a note is saved", () => {
    const html = renderToStaticMarkup(
      <MonthlyItemNotePanel
        panelId="monthly-note-expense-e1"
        itemName="Aluguel"
        savedNote={"Vence dia 10\nPix: 123"}
        isRecurring
        isTempOffline={false}
        isEditing={false}
        draft={"Vence dia 10\nPix: 123"}
        saving={false}
        onDraftChange={() => {}}
        onStartEdit={() => {}}
        onCancelEdit={() => {}}
        onSave={() => {}}
        onClose={() => {}}
      />
    );

    expect(html).toContain('data-no-dnd="true"');
    expect(html).toContain("Vence dia 10\nPix: 123");
    expect(html).toContain("Clona p/ próximos meses");
    expect(html).toContain("Editar");
    expect(html).not.toContain("<textarea");
  });

  it("renders editable textarea with save/cancel controls in edit mode and guards temp offline items", () => {
    const editHtml = renderToStaticMarkup(
      <MonthlyItemNotePanel
        panelId="monthly-note-expense-e1"
        itemName="Aluguel"
        savedNote="Nota antiga"
        isRecurring={false}
        isTempOffline={false}
        isEditing
        draft="Nota atualizada"
        saving={false}
        onDraftChange={() => {}}
        onStartEdit={() => {}}
        onCancelEdit={() => {}}
        onSave={() => {}}
        onClose={() => {}}
      />
    );

    expect(editHtml).toContain("<textarea");
    expect(editHtml).toContain("Nota atualizada");
    expect(editHtml).toContain("Limpar nota");
    expect(editHtml).toContain("Cancelar");
    expect(editHtml).toContain("Salvar");

    const offlineHtml = renderToStaticMarkup(
      <MonthlyItemNotePanel
        panelId="monthly-note-expense-off_1"
        itemName="Aluguel"
        savedNote={null}
        isRecurring={false}
        isTempOffline
        isEditing={false}
        draft=""
        saving={false}
        onDraftChange={() => {}}
        onStartEdit={() => {}}
        onCancelEdit={() => {}}
        onSave={() => {}}
        onClose={() => {}}
      />
    );
    expect(offlineHtml).toContain("precisa sincronizar antes de adicionar notas");
    expect(offlineHtml).not.toContain("<textarea");
  });

  it("blocks row toggle during drag-reorder or on nested interactive controls, while allowing row body taps", () => {
    const fakeDocument = {
      documentElement: {
        dataset: {} as Record<string, string>,
      },
    };
    vi.stubGlobal("document", fakeDocument);
    vi.stubGlobal("Element", Object);
    vi.stubGlobal("Node", Object);

    const row = makeFakeElement("DIV");
    const title = makeFakeElement("P", {}, row);
    const copyBtn = makeFakeElement(
      "BUTTON",
      { "data-copyable-value": "true", "data-no-dnd": "true" },
      row
    );
    const copySpan = makeFakeElement("SPAN", {}, copyBtn);
    const link = makeFakeElement("A", {}, row);

    expect(
      shouldIgnoreRowNoteToggle(
        title as unknown as EventTarget,
        row as unknown as EventTarget
      )
    ).toBe(false);
    expect(
      shouldIgnoreRowNoteToggle(
        copySpan as unknown as EventTarget,
        row as unknown as EventTarget
      )
    ).toBe(true);
    expect(
      shouldIgnoreRowNoteToggle(
        link as unknown as EventTarget,
        row as unknown as EventTarget
      )
    ).toBe(true);

    fakeDocument.documentElement.dataset[DRAG_REORDERING_DATA_ATTR] = "true";
    expect(
      shouldIgnoreRowNoteToggle(
        title as unknown as EventTarget,
        row as unknown as EventTarget
      )
    ).toBe(true);
  });
});
