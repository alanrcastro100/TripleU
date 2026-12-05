import { describe, expect, it } from "vitest";
import { LIGHT_THEME, NIGHT_THEME } from "./themes.js";
import { contrastRatio, parseHexColor } from "./wcag.js";

describe("WCAG 2.1 AA Theme Contrast Audit", () => {
  it("computes exact WCAG 2.1 contrast ratios and validates hex input", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(() => parseHexColor("not-a-hex")).toThrow(RangeError);
  });

  it("passes WCAG 2.1 AA across all Light theme text and control pairs", () => {
    const t = LIGHT_THEME.token!;
    const layout = LIGHT_THEME.components!.Layout!;
    const menu = LIGHT_THEME.components!.Menu!;

    const textPairs: readonly [string, string, string][] = [
      ["colorText on colorBgBase", String(t.colorText), String(t.colorBgBase)],
      ["colorText on colorBgContainer", String(t.colorText), String(t.colorBgContainer)],
      ["colorText on colorBgElevated", String(t.colorText), String(t.colorBgElevated)],
      ["colorTextSecondary on colorBgBase", String(t.colorTextSecondary), String(t.colorBgBase)],
      [
        "colorTextSecondary on colorBgContainer",
        String(t.colorTextSecondary),
        String(t.colorBgContainer),
      ],
      ["headerColor on headerBg", String(layout.headerColor), String(layout.headerBg)],
      ["menu itemColor on headerBg", String(menu.itemColor), String(layout.headerBg)],
      [
        "menu itemSelectedColor on itemSelectedBg",
        String(menu.itemSelectedColor),
        String(menu.itemSelectedBg),
      ],
      [
        "menu horizontalItemSelectedColor on headerBg",
        String(menu.horizontalItemSelectedColor),
        String(layout.headerBg),
      ],
    ];

    for (const [label, fg, bg] of textPairs) {
      expect(contrastRatio(fg, bg), `${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
    }

    // Primary accent on container >= 3.0:1 (WCAG AA UI component / large text)
    expect(
      contrastRatio(String(t.colorPrimary), String(t.colorBgContainer)),
    ).toBeGreaterThanOrEqual(3.0);
  });

  it("passes WCAG 2.1 AA across all Night theme text and control pairs", () => {
    const t = NIGHT_THEME.token!;
    const layout = NIGHT_THEME.components!.Layout!;
    const menu = NIGHT_THEME.components!.Menu!;

    const textPairs: readonly [string, string, string][] = [
      ["colorText on colorBgBase", String(t.colorText), String(t.colorBgBase)],
      ["colorText on colorBgContainer", String(t.colorText), String(t.colorBgContainer)],
      ["colorText on colorBgElevated", String(t.colorText), String(t.colorBgElevated)],
      ["colorTextSecondary on colorBgBase", String(t.colorTextSecondary), String(t.colorBgBase)],
      [
        "colorTextSecondary on colorBgContainer",
        String(t.colorTextSecondary),
        String(t.colorBgContainer),
      ],
      ["headerColor on headerBg", String(layout.headerColor), String(layout.headerBg)],
      ["menu itemColor on headerBg", String(menu.itemColor), String(layout.headerBg)],
      [
        "menu itemSelectedColor on itemSelectedBg",
        String(menu.itemSelectedColor),
        String(menu.itemSelectedBg),
      ],
      [
        "menu horizontalItemSelectedColor on headerBg",
        String(menu.horizontalItemSelectedColor),
        String(layout.headerBg),
      ],
    ];

    for (const [label, fg, bg] of textPairs) {
      expect(contrastRatio(fg, bg), `${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
    }

    expect(
      contrastRatio(String(t.colorPrimary), String(t.colorBgContainer)),
    ).toBeGreaterThanOrEqual(3.0);
  });
});
