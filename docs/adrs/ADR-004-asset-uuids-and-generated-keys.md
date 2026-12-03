# ADR-004: UUID Asset Manifest & Generated Typed Keys

- **Status:** Accepted
- **Date:** 2026-12-03

## Context
Allowing arbitrary user folder structures breaks path-based references on file move/rename, while forcing users or AI agents to type raw UUIDv4 strings in TypeScript scripts is error-prone and unreadable.

## Decision
1. Every asset, scene, and script receives an immutable UUIDv4 in `.u3proj` plus a unique dot-separated logical `key`.
2. Scenes store UUIDs; moving/renaming files updates only `path` in `.u3proj`.
3. The Editor/CLI auto-generates `assets.gen.ts` exporting `Assets.<category>.<name>` constants mapped to UUID strings. Scripts import from `assets.gen.ts` or use inspector-bound script `props`.
4. Unresolved UUIDs throw `MissingAssetError` in `@tripleu/runtime` and display a `missing-texture` placeholder in the Editor.

## Consequences
- Zero broken references on file moves, full TypeScript autocomplete, and compile-time detection of deleted assets.
- **Out of scope:** Built-in IDE/code editor in v1.0; scripts are authored in external IDEs and compiled by the Editor's `esbuild` watcher.
