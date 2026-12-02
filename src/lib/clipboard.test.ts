import { afterEach, describe, expect, it, vi } from "vitest";
import {
  copyTextToClipboard,
  formatCopyableCurrency,
  formatCopyableNumber,
} from "./clipboard";

describe("formatCopyableNumber", () => {
  it("formats standard pt-BR monetary values without currency symbol or thousands separator", () => {
    expect(formatCopyableNumber(0)).toBe("0,00");
    expect(formatCopyableNumber(1234.56)).toBe("1234,56");
    expect(formatCopyableNumber(1234567.89)).toBe("1234567,89");
    expect(formatCopyableNumber(500)).toBe("500,00");
    expect(formatCopyableNumber(12.5)).toBe("12,50");
  });

  it("handles rounding symmetrically and normalizes negative zero", () => {
    expect(formatCopyableNumber(1.005)).toBe("1,01");
    expect(formatCopyableNumber(-1.005)).toBe("-1,01");
    expect(formatCopyableNumber(-250.4)).toBe("-250,40");
    expect(formatCopyableNumber(-0)).toBe("0,00");
    expect(formatCopyableNumber(-0.001)).toBe("0,00");
  });

  it("handles non-finite numbers and custom decimals/separator safely", () => {
    expect(formatCopyableNumber(Number.NaN)).toBe("0,00");
    expect(formatCopyableNumber(Number.POSITIVE_INFINITY)).toBe("0,00");
    expect(formatCopyableNumber(Number.NEGATIVE_INFINITY)).toBe("0,00");
    expect(
      formatCopyableNumber(1234.56, { decimals: 2, decimalSeparator: "." })
    ).toBe("1234.56");
    expect(formatCopyableNumber(42.7, { decimals: 0 })).toBe("43");
  });
});

describe("formatCopyableCurrency", () => {
  it("uses comma for BRL and dot for USD", () => {
    expect(formatCopyableCurrency(2500.75, "BRL")).toBe("2500,75");
    expect(formatCopyableCurrency(2500.75)).toBe("2500,75");
    expect(formatCopyableCurrency(2500.75, "USD")).toBe("2500.75");
    expect(formatCopyableCurrency(-15.2, "USD")).toBe("-15.20");
  });
});

describe("copyTextToClipboard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns false safely in SSR environments without navigator or document", async () => {
    vi.stubGlobal("navigator", undefined);
    vi.stubGlobal("document", undefined);

    await expect(copyTextToClipboard("1234,56")).resolves.toBe(false);
  });

  it("uses navigator.clipboard.writeText when available", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.stubGlobal("document", undefined);

    await expect(copyTextToClipboard("1234,56")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith("1234,56");
  });

  it("falls back to textarea + execCommand when navigator.clipboard.writeText rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("Permission denied"));
    const focus = vi.fn();
    const select = vi.fn();
    const setSelectionRange = vi.fn();
    const remove = vi.fn();
    const setAttribute = vi.fn();
    const fakeTextarea = {
      value: "",
      style: {} as Record<string, string>,
      setAttribute,
      focus,
      select,
      setSelectionRange,
      remove,
    };
    const appendChild = vi.fn();
    const execCommand = vi.fn().mockReturnValue(true);

    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.stubGlobal("document", {
      activeElement: null,
      body: { appendChild },
      createElement: vi.fn().mockReturnValue(fakeTextarea),
      execCommand,
    });

    await expect(copyTextToClipboard("987,65")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("987,65");
    expect(appendChild).toHaveBeenCalledWith(fakeTextarea);
    expect(fakeTextarea.value).toBe("987,65");
    expect(select).toHaveBeenCalledTimes(1);
    expect(setSelectionRange).toHaveBeenCalledWith(0, 6);
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("returns false when both Clipboard API and execCommand fail", async () => {
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("document", {
      activeElement: null,
      body: { appendChild: vi.fn() },
      createElement: vi.fn().mockReturnValue({
        value: "",
        style: {},
        setAttribute: vi.fn(),
        focus: vi.fn(),
        select: vi.fn(),
        setSelectionRange: vi.fn(),
        remove: vi.fn(),
      }),
      execCommand: vi.fn().mockReturnValue(false),
    });

    await expect(copyTextToClipboard("100,00")).resolves.toBe(false);
  });
});
