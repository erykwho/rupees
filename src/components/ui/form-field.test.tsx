import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  FormField,
  INPUT_BASE_CLASS,
  SELECT_BASE_CLASS,
  useFormFieldId,
} from "@/components/ui/form-field";

function PrefixedCurrencyInput() {
  const id = useFormFieldId();
  return (
    <div className="relative">
      <span>R$</span>
      <input id={id} type="text" className={INPUT_BASE_CLASS} />
    </div>
  );
}

describe("FormField primitive", () => {
  it("associates label htmlFor with nested input inside a wrapper via useFormFieldId", () => {
    const html = renderToStaticMarkup(
      <FormField label="Valor do aporte" required>
        <PrefixedCurrencyInput />
      </FormField>
    );

    const forMatch = html.match(/<label[^>]*for="([^"]+)"/);
    const idMatch = html.match(/<input[^>]*id="([^"]+)"/);
    expect(forMatch?.[1]).toBeTruthy();
    expect(idMatch?.[1]).toBe(forMatch?.[1]);
    expect(INPUT_BASE_CLASS).toContain("text-base");
    expect(INPUT_BASE_CLASS).toContain("sm:text-sm");
    expect(SELECT_BASE_CLASS).toContain("text-base");
  });

  it("supports render-prop children receiving the generated id and renders error alert", () => {
    const html = renderToStaticMarkup(
      <FormField label="Observação" error="Campo obrigatório">
        {(id) => <input id={id} type="text" />}
      </FormField>
    );

    const forMatch = html.match(/<label[^>]*for="([^"]+)"/);
    const idMatch = html.match(/<input[^>]*id="([^"]+)"/);
    expect(forMatch?.[1]).toBeTruthy();
    expect(idMatch?.[1]).toBe(forMatch?.[1]);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Campo obrigatório");
  });
});
