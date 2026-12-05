import { describe, expect, it } from "vitest";
import { PILLAR_STYLES, getPillarStyle } from "@/lib/pillar-styles";

describe("pillar-styles", () => {
  it("defines distinct canonical color scales for all three pillars and pension", () => {
    expect(PILLAR_STYLES.TODAY.badge).toContain("amber-");
    expect(PILLAR_STYLES.TOMORROW.badge).toContain("teal-");
    expect(PILLAR_STYLES.LONG_TERM.badge).toContain("emerald-");
    expect(PILLAR_STYLES.PENSION.badge).toMatch(/pension-|pension-/);
  });

  it("returns complete token sets from getPillarStyle", () => {
    for (const key of ["TODAY", "TOMORROW", "LONG_TERM", "PENSION"] as const) {
      const tokens = getPillarStyle(key);
      expect(tokens.label.length).toBeGreaterThan(0);
      expect(tokens.iconBox.length).toBeGreaterThan(0);
      expect(tokens.badge.length).toBeGreaterThan(0);
      expect(tokens.text.length).toBeGreaterThan(0);
      expect(tokens.dot.length).toBeGreaterThan(0);
      expect(tokens.bar.length).toBeGreaterThan(0);
    }
  });
});
