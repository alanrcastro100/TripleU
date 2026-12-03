# LLD: `<ModuleName>`

- **Package:** `@tripleu/runtime` (or target package)
- **Status:** Draft | Review | Frozen
- **Related Specs:** `docs/01-contracts.md`, `docs/02-runtime-spec.md`
- **Related ADRs:** `ADR-00X`

---

## 1. Purpose
One short paragraph stating what this module owns and why it exists.

## 2. Public API Signatures
Exact TypeScript interfaces, classes, methods, and exported types.

```ts
// Paste exact exported TypeScript signatures here
```

## 3. Data Structures & State
Internal state layout, ownership, lifecycle, and memory/allocation notes.

## 4. Invariants
Bulleted list of hard guarantees that must always hold (determinism, ordering, purity, thread/re-entrancy safety).

## 5. Error Behavior
Named error classes thrown on invalid input or violated invariants (fail loud, never silent).

| Condition | Error Type | Message / Context |
|---|---|---|
| Example: invalid tickRate | `RangeError` | Includes received value and valid `[15, 240]` range |

## 6. Example Usage
Minimal, self-contained TypeScript snippet showing idiomatic usage.

## 7. Non-Goals
Explicitly list what this module does **not** do so future sessions avoid scope creep.

## 8. Acceptance Tests (Vitest)
Checkable list of unit/integration tests that must exist in `<ModuleName>.test.ts` before marking the module done:
- [ ] Happy path test
- [ ] Determinism / replay invariant test
- [ ] Edge-case & error-behavior tests
