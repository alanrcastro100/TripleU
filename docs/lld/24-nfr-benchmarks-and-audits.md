# LLD: NFR Verification Suite (Performance Benchmarks, Bundle Budgets, WCAG 2.1 AA & Localization Audit)

- **Packages:** `@tripleu/runtime` (`nfr-benchmarks.test.ts`) & `apps/editor` (`wcag-audit.test.ts`, `localization-audit.test.ts`)
- **Status:** Frozen
- **Related Specs:** [`00-architecture-overview.md`](../00-architecture-overview.md#6-non-functional-requirements-nfrs), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md)

---

## 1. Purpose
Automates verification of every Non-Functional Requirement (NFR) release gate in [`00-architecture-overview.md`](../00-architecture-overview.md#6-non-functional-requirements-nfrs) inside `pnpm test`: 1,000-sprite simulation throughput, 500-sprite `SimplePhysicsAdapter` throughput + replay determinism, `@tripleu/runtime` ≤ 50 KB min+gzip bundle budget, WCAG 2.1 AA contrast ratios across both Light and Night Editor themes, and 100% localization key coverage across all React components.

## 2. Public API Signatures

```ts
// apps/editor/src/theme/wcag.ts
// Pure WCAG 2.1 contrast calculation utilities (zero DOM dependencies).

/** Parses `#RRGGBB` hex color into normalized `[r, g, b]` in `[0, 1]`. */
export function parseHexColor(hex: string): readonly [number, number, number];

/** Computes WCAG 2.1 relative luminance in `[0, 1]`. */
export function relativeLuminance(hex: string): number;

/** Computes WCAG 2.1 contrast ratio in `[1, 21]`. */
export function contrastRatio(foregroundHex: string, backgroundHex: string): number;
```

## 3. Data Structures & State
- **Runtime NFR Suite (`packages/runtime/src/nfr-benchmarks.test.ts`):**
  1. **1,000 Active Sprites @ 60 Hz:** Constructs a scene with 1,000 active `EntitySprite` nodes with transforms and runs 60 fixed ticks (`dt = 1/60`). Asserts all 1,000 items appear in every `RenderSnapshot` and average tick duration is `< 16.67 ms` (well inside the 60fps desktop budget).
  2. **500 Active Sprites with `SimplePhysicsAdapter` @ 60 Hz:** Constructs 500 colliding `EntitySprite` nodes, runs 60 fixed ticks twice, asserts average tick duration `< 16.67 ms` AND byte-identical `RenderSnapshot` replay across both runs.
  3. **Bundle Size Gate (`@tripleu/runtime` ≤ 50 KB min+gzip):** Concatenates compiled `packages/runtime/dist/**/*.js`, computes gzipped byte size via Node's `zlib.gzipSync`, and asserts `<= 50 * 1024` bytes (plus verifies `packages/runtime/package.json` has zero `dependencies`).
- **WCAG 2.1 AA Contrast Audit (`apps/editor/src/theme/wcag-audit.test.ts`):**
  - Audits every text/surface and interactive accent pair in `LIGHT_THEME` and `NIGHT_THEME`:
    - Primary text (`colorText`) on `colorBgBase`, `colorBgContainer`, `colorBgElevated`, `Layout.headerBg`, `Layout.siderBg` → **≥ 4.5:1** (AA normal text).
    - Secondary text (`colorTextSecondary`) on `colorBgBase`, `colorBgContainer`, `colorBgElevated` → **≥ 4.5:1**.
    - Menu text (`itemColor`, `itemSelectedColor`, `horizontalItemSelectedColor`) on `Layout.headerBg` and `itemSelectedBg` → **≥ 4.5:1**.
    - Primary accent (`colorPrimary`) on `colorBgContainer` → **≥ 3.0:1** (AA UI components / large text).
  - If any theme token fails AA, adjusts the token in `themes.ts` so every pair passes cleanly!
- **Localization Audit (`apps/editor/src/i18n/localization-audit.test.ts`):**
  - Reads `apps/editor/src/i18n/editor-translations/en.json` and `es.json`.
  - Scans all `apps/editor/src/**/*.tsx` files for literal `i18n.t("...")` calls and asserts every single key exists in `en.json` (zero missing keys).
  - Asserts every key in `es.json` exists in `en.json` (zero orphan keys) and has a non-empty string value.

## 4. Invariants
1. **CI-repeatable gates:** All NFR benchmarks and audits run inside standard `pnpm test` (Vitest) with zero manual steps or external browsers.
2. **Zero external deps in `@tripleu/runtime`:** Verified programmatically by reading `packages/runtime/package.json`.
3. **Strict WCAG 2.1 AA compliance:** Both Light and Night themes pass exact WCAG 2.1 luminance contrast formulas.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `parseHexColor` receives malformed hex string | `RangeError` | Includes received string |
| Any NFR threshold exceeded or contrast < 4.5:1 / missing i18n key | Vitest assertion failure | Reports exact failing metric, color pair, or missing key |

## 6. Example Usage

```ts
import { contrastRatio } from "./wcag.js";

expect(contrastRatio("#0f172a", "#ffffff")).toBeGreaterThanOrEqual(4.5);
```

## 7. Non-Goals
- GPU shader / WebGL2 hardware frame-timing benchmarks on physical Android devices (requires hardware lab; runtime simulation & snapshot throughput is verified in headless Node).

## 8. Acceptance Tests (Vitest)
- [ ] `packages/runtime/src/nfr-benchmarks.test.ts`: 1,000-sprite 60-tick budget, 500-sprite `SimplePhysicsAdapter` budget + determinism, `@tripleu/runtime` ≤ 50 KB gzipped + zero dependencies.
- [ ] `apps/editor/src/theme/wcag-audit.test.ts`: All `LIGHT_THEME` and `NIGHT_THEME` pairs pass WCAG 2.1 AA contrast ratios.
- [ ] `apps/editor/src/i18n/localization-audit.test.ts`: 100% of `i18n.t("...")` keys in `apps/editor/src/**/*.tsx` exist in `en.json`, and `es.json` has zero orphan/empty keys.
