# 0011: The UI is built on Effect UI

Date: 2026-11-26. Status: accepted. Replaces Foldkit in [0007](0007-tooling.md).

## Decision

- **`apps/web` is built on Effect UI** (`effect/ui`, with its kit `effect/ui/kit` and `@effect/ui-devtools`), not Foldkit 0.x. No Foldkit code had been written, so nothing is migrated.
- **It comes from `effect`'s npm releases,** since 2026-12-17: Effect UI is part of the `effect` package, and `@effect/ui-devtools` is an `@effect/*` package released with it. Both are pinned to `effect`'s exact version. Until then it was installed from snapshot builds of `Effect-TS/ui` pinned to a commit (see the updates below).
- **It moves with `effect`** in the weekly upgrade pass ([0012](0012-keeping-dependencies-current.md)), and the rails decide whether the move stays.

## What changes for the UI work

Effect UI continues Foldkit 0.x and keeps its architecture: Elm-style Model, Message and `update`, side effects as Commands and Subscriptions run by the runtime, Story and Scene tests, and a Message log with time travel. What differs, and what the design session plans around:

- **Each Component is a program of its own,** with its own Schema Model, Messages and `update`. The design session therefore settles a tree of Components and each one's Model and Messages, not one Model for the whole app. Shared state lives in a Provider; fetched data in `Query`.
- **Data fetching is `Query`,** cached by the runtime and listed on the Components that need it. Polling and refetch on focus are built in: the first candidate for live run updates without WebSockets (M2 gap 7).
- **Play tests** run a Component's real Commands and queries against test Layers on an in-memory host, with no browser. They join Story and Scene tests as UI rails.
- **No Vite plugin is needed** to build. `DevToolsVite.plugin` in `@effect/ui-devtools` adds hot updates and the inspector.
- **Its guide ships with the package:** "Building user interfaces with `effect/ui`" in `node_modules/effect/AGENTS.md`, and the guides it links under `ai-docs/src/90_ui/`, matching the installed release. Agents read that before the website.

## Risks, accepted

- **Effect UI is a public preview** (launched 2026-11-26). Its own launch post advises existing apps to keep building on Foldkit 0.x and says Effect UI does not yet have everything Foldkit 0.x has. The owner chose to adopt it early. A missing feature is found in the design session's research and flagged there.
- **Its APIs are marked experimental.** `@effect/tsgo` reports every use (`experimentalApiUsage`), so `apps/web` allows `effect/ui` (`@effect/ui` until 2026-12-17) by name in `tsconfig.base.json`, as `apps/engine` does for `@effect/platform-cloudflare`.
- **Experimental modules can break in any `effect` release,** a patch included, so each move of `effect` reads what changed in Effect UI first. (Until 2026-12-17 the risk was snapshots, which carry no version number at all.) The npm `effect-ui` package is someone else's (2022), not this one.

## Why

Foldkit's feature work moved into Effect: its author joined the Effect team on 2026-11-19, and Effect UI is the result. Foldkit 0.x gets critical fixes only, until Effect UI ships with an upgrade guide. Starting on Effect UI before any UI code exists avoids that migration. It was installed from a snapshot with Bun 1.4.4 and checked with this workspace's compiler options, `@effect/tsgo`, Vite 8 and Vitest 5; see [../versions.md](../versions.md).

## Update, 2026-12-01

`Effect-TS/ui` was archived: Effect UI moved into the `effect` repository and package as `effect/ui` ([Effect-TS/effect#11180](https://github.com/Effect-TS/effect/pull/11180)). The decision stands. The owner chose to install it now from the archived repository's last snapshot, and to move to `effect/ui` once the Effect team announces the move is ready, which the owner reports; "moves to npm", as the decision then said, meant an `effect` release with `effect/ui`. The details and the switch's steps are under "Constraints" in [../versions.md](../versions.md).

## Update, 2026-12-17

The owner reported the move ready, and Effect UI moved to `effect/ui` in `effect` 4.2.1, the first releases with it being 4.2.0 (2026-12-02) and 4.2.1 (2026-12-06), in a session of its own. `@effect/ui` and `@effect/ui-kit` were removed, and `@effect/ui-devtools` moved to its npm release 4.2.1. The decision stands; the record is "Verified in the Effect UI move" in [../versions.md](../versions.md).
