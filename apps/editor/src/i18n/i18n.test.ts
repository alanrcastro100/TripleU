import { describe, expect, it } from "vitest";
import en from "./editor-translations/en.json";
import es from "./editor-translations/es.json";
import { EditorI18n } from "./i18n.js";

describe("EditorI18n", () => {
  it("resolves active locale, falls back to en, and falls back to rawKey with warning", () => {
    const missing: Array<{ key: string; locale: string }> = [];
    const i18n = new EditorI18n({ en, es }, "es", (key, locale) =>
      missing.push({ key, locale }),
    );

    expect(i18n.t("app.title")).toBe(es["app.title"]);
    // Key present in en but omitted in es falls back to en
    expect(i18n.t("project.resetSeedWarning")).toBe(en["project.resetSeedWarning"]);
    // Unknown key falls back to raw key and logs missing
    expect(i18n.t("unknown.key")).toBe("unknown.key");
    expect(missing).toEqual([{ key: "unknown.key", locale: "es" }]);
  });

  it("interpolates {param} placeholders", () => {
    const i18n = new EditorI18n({ en }, "en");
    expect(i18n.t("files.deleteConfirmTitle", { count: 3 })).toContain("3");
  });
});
