import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Modal,
  __getModalBodyLockCountForTests,
  acquireModalBodyLock,
  releaseModalBodyLock,
} from "@/components/ui/modal";

describe("Modal primitive", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maintains balanced body scroll lock count across nested modals and StrictMode double-effects without underflow", () => {
    const fakeDocument = { body: { style: { overflow: "" } } };
    vi.stubGlobal("document", fakeDocument);

    // Simulate StrictMode double-invoke for Modal A (mount -> cleanup -> remount)
    acquireModalBodyLock();
    expect(__getModalBodyLockCountForTests()).toBe(1);
    expect(fakeDocument.body.style.overflow).toBe("hidden");

    releaseModalBodyLock();
    expect(__getModalBodyLockCountForTests()).toBe(0);
    expect(fakeDocument.body.style.overflow).toBe("");

    acquireModalBodyLock();
    // Open nested Modal B on top of Modal A
    acquireModalBodyLock();
    expect(__getModalBodyLockCountForTests()).toBe(2);
    expect(fakeDocument.body.style.overflow).toBe("hidden");

    // Closing Modal B keeps body locked while Modal A is open
    releaseModalBodyLock();
    expect(__getModalBodyLockCountForTests()).toBe(1);
    expect(fakeDocument.body.style.overflow).toBe("hidden");

    // Closing Modal A restores overflow and extra release cannot underflow
    releaseModalBodyLock();
    releaseModalBodyLock();
    expect(__getModalBodyLockCountForTests()).toBe(0);
    expect(fakeDocument.body.style.overflow).toBe("");
  });

  it("renders null cleanly during SSR without accessing document", () => {
    const html = renderToStaticMarkup(
      <Modal open onClose={() => {}} title="Editar ativo">
        <p>Conteúdo</p>
      </Modal>
    );
    expect(html).toBe("");
  });
});
