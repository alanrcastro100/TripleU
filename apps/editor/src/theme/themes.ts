import { theme, type ThemeConfig } from "antd";
import type { EditorThemeMode } from "../core/EditorSettings.js";

const BASE_FONT_FAMILY = '"Lato", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
export const HEADING_FONT_FAMILY = '"Raleway", "Lato", sans-serif';

const SNAPPY_MOTION_TOKENS = {
  motionDurationFast: "0.06s",
  motionDurationMid: "0.1s",
  motionDurationSlow: "0.14s",
} as const;

/**
 * Light theme: grounded slate palette with high-contrast WCAG 2.1 AA/AAA surfaces & selections.
 */
export const LIGHT_THEME: ThemeConfig = {
  algorithm: theme.defaultAlgorithm,
  token: {
    fontFamily: BASE_FONT_FAMILY,
    fontSize: 14,
    colorPrimary: "#1d4ed8",
    colorBgBase: "#eef2f6",
    colorBgContainer: "#ffffff",
    colorBgElevated: "#ffffff",
    colorText: "#0f172a",
    colorTextSecondary: "#334155",
    colorBorder: "#cbd5e1",
    borderRadius: 6,
    ...SNAPPY_MOTION_TOKENS,
  },
  components: {
    Layout: {
      headerBg: "#e2e8f0",
      headerColor: "#0f172a",
      bodyBg: "#eef2f6",
      siderBg: "#f8fafc",
    },
    Menu: {
      horizontalItemSelectedColor: "#1e3a8a",
      horizontalItemHoverColor: "#1d4ed8",
      itemSelectedBg: "#dbeafe",
      itemSelectedColor: "#1e3a8a",
      itemHoverBg: "#e2e8f0",
      itemColor: "#1e293b",
    },
    Tree: {
      nodeSelectedBg: "#dbeafe",
      nodeHoverBg: "#f1f5f9",
    },
  },
};

/**
 * Night theme: first-class dark theme with bright, high-legibility accents (WCAG 2.1 AA).
 */
export const NIGHT_THEME: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    fontFamily: BASE_FONT_FAMILY,
    fontSize: 14,
    colorPrimary: "#60a5fa",
    colorBgBase: "#0f141b",
    colorBgContainer: "#161d27",
    colorBgElevated: "#1e2736",
    colorText: "#f1f5f9",
    colorTextSecondary: "#cbd5e1",
    colorBorder: "#334155",
    borderRadius: 6,
    ...SNAPPY_MOTION_TOKENS,
  },
  components: {
    Layout: {
      headerBg: "#131a24",
      headerColor: "#f1f5f9",
      bodyBg: "#0f141b",
      siderBg: "#161d27",
    },
    Menu: {
      horizontalItemSelectedColor: "#93c5fd",
      horizontalItemHoverColor: "#bfdbfe",
      itemSelectedBg: "#1e3a5f",
      itemSelectedColor: "#e0f2fe",
      itemHoverBg: "#1e293b",
      itemColor: "#cbd5e1",
    },
    Tree: {
      nodeSelectedBg: "#1e3a5f",
      nodeHoverBg: "#1e293b",
    },
  },
};

export function getAntdTheme(mode: EditorThemeMode): ThemeConfig {
  return mode === "light" ? LIGHT_THEME : NIGHT_THEME;
}
