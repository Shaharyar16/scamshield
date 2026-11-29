// QA6-P1-02: Windows high contrast (forced colors). The stamp's multiply blend and grain mask make it invisible,
// and the pale pink underline disappears, so both have a forced-colors fallback.
import { describe, expect, it } from "vitest";
import { CARD_CSS, FORCED_COLORS_CSS } from "../src/content/cardStyles.ts";
import { FLAG_UNDERLINE_FORCED_CSS } from "../src/content/fonts.ts";

describe("forced colors", () => {
  it("the card stamp goes flat and uses system colours", () => {
    expect(CARD_CSS).toContain(FORCED_COLORS_CSS);
    const block = FORCED_COLORS_CSS;
    expect(block.startsWith("@media (forced-colors:active){")).toBe(true);
    const stamp = block.match(/\.stamp[^{]*\{([^}]*)\}/)?.[1] ?? "";
    expect(stamp).toContain("mix-blend-mode:normal");
    expect(stamp).toContain("-webkit-mask-image:none");
    expect(stamp).toContain("mask-image:none");
    expect(stamp).toContain("color:CanvasText");
    expect(stamp).toContain("border-color:CanvasText");
    // The forced-colors block comes after the normal .stamp rule, so it wins.
    expect(CARD_CSS.indexOf(FORCED_COLORS_CSS)).toBeGreaterThan(CARD_CSS.indexOf("mix-blend-mode:multiply"));
  });

  it("warning-word underlines stay a real, visible text decoration", () => {
    expect(FLAG_UNDERLINE_FORCED_CSS).toMatch(/^@media \(forced-colors:active\)\{::highlight\(ss-flag\)\{text-decoration:underline [^}]*CanvasText/);
    expect(FORCED_COLORS_CSS).toMatch(/\.quote\{text-decoration:underline/);
  });
});
