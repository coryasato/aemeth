# The weekly upgrade pass

The owner has said yes to an upgrade pass. Do it before the part's own work. Why it works this way is in [decision 0012](../../../docs/decisions/0012-keeping-dependencies-current.md), which you need not read to do it.

1. Run `bun run deps`. Read "Constraints" in `docs/versions.md` for everything it lists, and check each new release's notes for breaking changes.
2. Move each dependency to the newest version that satisfies every constraint, all Effect UI packages to the same commit. Run `bun install`, then `bun run check`. The two slow rails run only when what moved calls for them ([decision 0012](../../../docs/decisions/0012-keeping-dependencies-current.md)). When you ask the owner about them, recommend only the ones these rules require, and say why; do not offer the others as options.

   - **`bun run mutate --force`** only when `effect`'s major or minor version moves, or Vitest, `@effect/vitest` or a Stryker package moves: what `packages/core`'s tests run on. Incremental mode does not see a moved dependency, locally or in CI. An `effect` patch release needs no mutation run: `bun run test` catches a change that breaks core.
   - **`bun run test:integration`** when anything the deployed Worker or the deploy runs on moves: `effect`, an `@effect/*` package `apps/engine`, `packages/blocks` or `infra` imports at run time (`platform-*`, `sql-*`), the Alchemy packages, or `@distilled.cloud/cloudflare`. Not for tooling (`@effect/tsgo`, `@effect/vitest`, Oxlint, knip, oxfmt) or types only (`@cloudflare/workers-types`). It deploys to Cloudflare: say so first.

   **Effect UI** moves every week and matters most: keep it at the newest commit with a snapshot. `bun run deps` finds it. Before moving, read the pull requests merged between the pinned commit and the new one (the repository's commits on `main`) for changes to APIs `apps/web` uses: renamed or removed exports, changed Component, Query, Command, Router or testing shapes. Each Effect UI package is `0.0.0`, so nothing else says what broke. If a change needs code changes beyond a rename, the move is a session of its own (see the last paragraph). `Effect-TS/ui` was archived on 2026-12-01 and Effect UI is moving into `effect` as `effect/ui`: read "Constraints" in `docs/versions.md` first. Until the owner says the move is ready, stay on the archived repository's snapshots, and say whether it still gets new ones.

3. A dependency whose new version fails a rail stays where it was: write why in "Constraints". The rest still move.
4. Update the tables in `docs/versions.md` and add a dated "Verified" section, set the "Dependencies" line in `docs/plan.md` to today, and give the commit message `build: upgrade dependencies (deps <date>)` before going on with the part.

If the pass needs more than a version bump (a breaking API change to follow), stop after it, say so, and leave the part for the next session.
