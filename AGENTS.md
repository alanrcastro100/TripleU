# TripleU — Agent Instructions

TripleU is a fixed-step 2D web game engine (`@tripleu/*`) and Tauri v2 desktop editor (`apps/editor`).

## Context Pointers

Read the matching document before designing or modifying code in its area:

- **Architecture, package boundaries, naming, NFRs:** `docs/00-architecture-overview.md`
- **Schemas (`.u3proj`, `.u3scene.json`), `ScriptContext`, `RenderSnapshot`, backend seams:** `docs/01-contracts.md`
- **Runtime behavior, 8-phase tick order, determinism, headless tests:** `docs/02-runtime-spec.md`
- **Editor screens, Play-in-Editor, themes, localization, export targets:** `docs/03-editor-spec.md`
- **Milestones and exit criteria:** `docs/04-roadmap.md`
- **Why a decision was made (before proposing alternatives):** `docs/adrs/ADR-*.md`
- **Authoring a module LLD:** `docs/lld/TEMPLATE.md`

## Core Invariants

1. **Zero-dep headless runtime:** Keep `packages/runtime` (`@tripleu/runtime`) free of external dependencies, DOM, PixiJS, Web Audio, and Tauri imports; verify every runtime behavior with headless Node Vitest tests.
2. **Determinism first:** Use `ctx.rng` (`mulberry32`), fixed `dt = 1 / tickRate`, monotonic runtime IDs (`dyn_*`), and the 8-phase tick order. Avoid `Math.random`, `Date.now`, `performance.now`, `crypto.randomUUID`, and `setTimeout` inside `@tripleu/runtime` and user scripts.
3. **Contract boundary:** Editor and runtime communicate exclusively through `.u3proj`, `.u3scene.json`, `ScriptContext`, and `RenderSnapshot` — never share mutable runtime `Node` instances with React/Editor state.
4. **LLD before code:** Every runtime module requires a reviewed LLD in `docs/lld/` before implementation begins.
5. **No silent contract drift:** Any change to `.u3proj`, `.u3scene.json`, `RenderSnapshot`, or `ScriptContext` must update `docs/01-contracts.md` (and an ADR if architectural) in the same change.
6. **Strict milestone scope:** Implement only the active milestone in docs/04-roadmap.md. Do not add speculative abstractions, stubs, or placeholders for future versions unless explicitly requested.

## Per-Task Workflow

1. Read the relevant spec, ADR(s), and module LLD before editing.
2. Implement strictly within the scoped package(s) and naming conventions (`kebab-case.ts` for modules, `PascalCase.ts` for single-class files, colocated `*.test.ts`).
3. Add or update colocated Vitest tests covering happy paths, invariants, and error cases.
4. Run workspace checks (`pnpm lint`, `pnpm typecheck`, `pnpm test`) and confirm all pass before finishing.
