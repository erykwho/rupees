import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToastProvider } from "@/components/ui/toast-provider";
import { InlineAlert } from "@/components/ui/inline-alert";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

describe("UI primitives SSR & accessibility contracts", () => {
  it("ToastProvider renders both polite status and assertive alert ARIA live regions", () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <div>App</div>
      </ToastProvider>
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
  });

  it("InlineAlert assigns role=alert for errors and role=status for success/info/warning", () => {
    const errorHtml = renderToStaticMarkup(
      <InlineAlert tone="error">Falha ao salvar</InlineAlert>
    );
    const successHtml = renderToStaticMarkup(
      <InlineAlert tone="success">Salvo com sucesso</InlineAlert>
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain("Falha ao salvar");
    expect(successHtml).toContain('role="status"');
    expect(successHtml).toContain("Salvo com sucesso");
  });

  it("SegmentedTabs renders WAI-ARIA tablist, tab, aria-selected, and roving tabIndex", () => {
    const html = renderToStaticMarkup(
      <SegmentedTabs
        value="A"
        onChange={() => {}}
        ariaLabel="Abas de teste"
        items={[
          { id: "A", label: "Resumo", badge: 3 },
          { id: "B", label: "Detalhes" },
        ]}
      />
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Abas de teste"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-selected="false"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain("py-0.5");
  });

  it("PageHeader and EmptyState render semantic headings and content", () => {
    const headerHtml = renderToStaticMarkup(
      <PageHeader title="Carteira" subtitle="Posições consolidadas" />
    );
    const emptyHtml = renderToStaticMarkup(
      <EmptyState
        icon={<span>★</span>}
        title="Sem registros"
        description="Adicione o primeiro item."
        compact
      />
    );
    expect(headerHtml).toContain("<h1");
    expect(headerHtml).toContain("Carteira");
    expect(emptyHtml).toContain("Sem registros");
  });
});
