# 0011: The UI is built on Effect UI

Date: 2026-11-26. Status: accepted. Replaces Foldkit in [0007](0007-tooling.md).

## Decision

- **`apps/web` is built on Effect UI** (`@effect/ui`, with `@effect/ui-kit` and `@effect/ui-devtools`), not Foldkit 0.x. No Foldkit code had been written, so nothing is migrated.
- **It is installed from snapshot builds pinned to a commit:** `https://pkg.pr.new/Effect-TS/ui/<package>@<short sha>`, never `@main`. Every Effect UI package is pinned to the same commit, because they are released together and each one's `@effect/ui` peer only resolves to the snapshot installed beside it. `bun.lock` records each tarball's integrity hash.
- **The pin moves with the weekly upgrade pass** ([0012](0012-keeping-dependencies-current.md)) to the newest commit on `main` that has a published snapshot, and the rails decide whether it stays.
- **It moves to npm** once Effect UI is published there, at the first release whose API matches the pinned snapshot's.

## What changes for the UI work

Effect UI continues Foldkit 0.x and keeps its architecture: Elm-style Model, Message and `update`, side effects as Commands and Subscriptions run by the runtime, Story and Scene tests, and a Message log with time travel. What differs, and what the design session plans around:

- **Each Component is a program of its own,** with its own Schema Model, Messages and `update`. The design session therefore settles a tree of Components and each one's Model and Messages, not one Model for the whole app. Shared state lives in a Provider; fetched data in `Query`.
- **Data fetching is `Query`,** cached by the runtime and listed on the Components that need it. Polling and refetch on focus are built in: the first candidate for live run updates without WebSockets (M2 gap 7).
- **Play tests** run a Component's real Commands and queries against test Layers on an in-memory host, with no browser. They join Story and Scene tests as UI rails.
- **No Vite plugin is needed** to build. `DevToolsVite.plugin` in `@effect/ui-devtools` adds hot updates and the inspector.
- **Its guide ships with the package** as `node_modules/@effect/ui/AGENTS.md`, matching the installed snapshot. Agents read that before the website.

## Risks, accepted

- **Effect UI is a public preview** (launched 2026-11-26). Its own launch post advises existing apps to keep building on Foldkit 0.x and says Effect UI does not yet have everything Foldkit 0.x has. The owner chose to adopt it early. A missing feature is found in the design session's research and flagged there.
- **Its APIs are marked experimental.** `@effect/tsgo` reports every use (`experimentalApiUsage`), so `apps/web` allows `@effect/ui` by name in `tsconfig.base.json` when the dependency is added, as `apps/engine` does for `@effect/platform-cloudflare`.
- **Snapshots are not npm releases.** A commit can break an API with no version number to say so, and the npm `effect-ui` package is someone else's (2022), not this one.

## Why

Foldkit's feature work moved into Effect: its author joined the Effect team on 2026-11-19, and Effect UI is the result. Foldkit 0.x gets critical fixes only, until Effect UI ships with an upgrade guide. Starting on Effect UI before any UI code exists avoids that migration. It was installed from a snapshot with Bun 1.4.4 and checked with this workspace's compiler options, `@effect/tsgo`, Vite 8 and Vitest 5; see [../versions.md](../versions.md).

## Update, 2026-12-01

`Effect-TS/ui` was archived: Effect UI moved into the `effect` repository and package as `effect/ui` ([Effect-TS/effect#11180](https://github.com/Effect-TS/effect/pull/11180)). The decision stands. The owner chose to install it now from the archived repository's last snapshot, and to move to `effect/ui` once the Effect team announces the move is ready, which the owner reports; "moves to npm" above then means an `effect` release with `effect/ui`. The details and the switch's steps are under "Constraints" in [../versions.md](../versions.md).
