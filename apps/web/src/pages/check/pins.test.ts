import { describe, expect, it } from "vitest";
import type { ScreenshotFinding } from "@scamshield/core";
import { EXAMPLE_REGIONS, findingLabel, findingValue, placeFindings } from "./pins";

const f = (area: ScreenshotFinding["area"], finding: string, box?: ScreenshotFinding["box"]): ScreenshotFinding => ({
  area,
  finding,
  why: "",
  ...(box ? { box } : {}),
});

describe("screenshot pins (QA5-P2-02)", () => {
  it("labels a chip with the value the finding quotes", () => {
    expect(findingValue(f("time", "The time says 14:72, which doesn’t exist."))).toBe("14:72");
    expect(findingLabel(f("time", "The time says 14:72, which doesn’t exist."))).toBe("Time 14:72");
    expect(findingLabel(f("reference", "Reference TX-00213 looks unusual."))).toBe("Reference TX-00213");
    expect(findingLabel(f("amount", "The amount Rs 25,000 uses another font."))).toBe("Amount Rs 25,000");
    expect(findingLabel(f("layout", "The layout looks odd."))).toBe("Layout");
  });

  it("puts the bundled example's findings on its known rows, one ring per row", () => {
    const { placed, listed } = placeFindings(
      [f("time", "The time says 14:72."), f("time", "14:72 is after the phone clock."), f("status_bar", "The clock says 9:41.")],
      true,
    );
    expect(listed).toEqual([]);
    expect(placed.map((p) => [p.n, p.box, p.stack, p.ring])).toEqual([
      [1, EXAMPLE_REGIONS.time, 0, true],
      [2, EXAMPLE_REGIONS.time, 1, false],
      [3, EXAMPLE_REGIONS.status_bar, 0, true],
    ]);
  });

  it("lists a user picture's findings under it, merged by label, never placed blindly", () => {
    const { placed, listed } = placeFindings(
      [f("time", "The time says 14:72."), f("time", "Again 14:72."), f("reference", "Reference TX-00213."), f("amount", "x", [10, 10, 20, 5])],
      false,
    );
    expect(placed.map((p) => p.n)).toEqual([4]);
    expect(listed).toEqual([
      { ns: [1, 2], label: "Time 14:72" },
      { ns: [3], label: "Reference TX-00213" },
    ]);
  });
});
