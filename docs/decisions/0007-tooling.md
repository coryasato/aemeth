# 0007: Tooling and layout

Date: 2026-11-23. Status: accepted.

## Decision

- **Bun** is the runtime and package manager, with Bun workspaces.
- **TypeScript 7** with `@effect/tsgo`, **Oxlint** and **Oxfmt**, **Vitest 5**.
- **Alchemy and Effect are installed from npm** at pinned versions. The UI library was Foldkit, from npm; since 2026-11-26 it is Effect UI, from snapshot builds pinned to a commit ([0011](0011-effect-ui.md)).
- **Layout:** `apps/web`, `apps/engine`, `packages/core`, `packages/blocks`, `infra`.

## Boundary

One rule is enforced by a check in CI: `packages/core` imports no other workspace package. The stricter boundary scheme in the original brief existed to keep a standalone panel separate, and went with it ([0001](0001-product-scope.md)).

## Notes

Alchemy's and Effect UI's own repositories use pnpm. That does not constrain this repository, since both are consumed as built packages: Bun installs Effect UI's snapshot URLs as it does npm versions. The full list of rails is in [../quality-rails.md](../quality-rails.md).
