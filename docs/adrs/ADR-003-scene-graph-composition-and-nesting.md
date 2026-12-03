# ADR-003: Composable Scene Graph, Script Composition & Transforms

- **Status:** Accepted
- **Date:** 2026-12-03

## Context
Inheriting scripts directly from `EntitySpriteLogic` prevented attaching multiple behaviors to one node or scripting non-sprite nodes. Additionally, scenes must support both full levels and reusable multi-element objects (e.g., animated screen-space UI portraits).

## Decision
1. Use a **scene graph with composed scripts**: any `Node` hosts `0..N` `Script<TNode>` instances with uniform lifecycle hooks (`onAttach(ctx)`, `onReady(ctx)`, `onTick(dt, ctx)`, `onDetach(ctx)`). Remove `EntitySpriteLogic`.
2. Adopt **Godot-style composable scenes**: every `.u3scene.json` has a UUID in `.u3proj` and can be instanced inside another scene via `type: "SceneInstance"` (`instanceOf` + relative-path `overrides` + load-time cycle detection) or spawned dynamically via `ctx.scenes.instantiate()`.
3. Use `+X` right / `+Y` down pixel coordinates, clockwise radians, `anchorX/Y` (normalized `0..1`), `pivotX/Y` (local px), `skewX/Y` (radians), **local** `entity.transform`, and **world** 2D affine composed transforms in `RenderSnapshot`.
4. Support `Camera` nodes and `space: "world" | "screen"` so reusable UI scenes render in viewport space above world entities.

## Consequences
- No separate prefab format is needed; levels, complex characters, and UI widgets share one model.
- Animations advance inside `@tripleu/runtime` (Phase 6) so frame-driven gameplay and UI stay deterministic.
- **Phasing:** Schema designed before v0.1; flat scenes ship in v0.1; full `SceneInstance` nesting/overrides ship in v0.4 (pre-v1.0).
