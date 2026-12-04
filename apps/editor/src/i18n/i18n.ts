export type TranslationBundle = Readonly<Record<string, string>>;

export class EditorI18n {
  private _locale: string;
  private readonly bundles: Readonly<Record<string, TranslationBundle>>;
  private readonly onMissingKey: ((key: string, locale: string) => void) | undefined;

  constructor(
    bundles: Readonly<Record<string, TranslationBundle>>,
    initialLocale = "en",
    onMissingKey?: (key: string, locale: string) => void,
  ) {
    this.bundles = bundles;
    this._locale = initialLocale;
    this.onMissingKey = onMissingKey;
  }

  get locale(): string {
    return this._locale;
  }

  setLocale(locale: string): void {
    this._locale = locale;
  }

  getAvailableLocales(): readonly string[] {
    return Object.keys(this.bundles).sort();
  }

  t(key: string, params?: Readonly<Record<string, string | number>>): string {
    const active = this.bundles[this._locale];
    let template = active?.[key];

    if (template === undefined && this._locale !== "en") {
      template = this.bundles.en?.[key];
    }

    if (template === undefined) {
      this.onMissingKey?.(key, this._locale);
      template = key;
    }

    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
      const val = params[name];
      return val !== undefined ? String(val) : `{${name}}`;
    });
  }
}
