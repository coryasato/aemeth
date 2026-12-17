# The weekly upgrade pass

The owner has said yes to an upgrade pass. Do it before the part's own work. Why it works this way is in [decision 0012](../../../docs/decisions/0012-keeping-dependencies-current.md), which you need not read to do it.

1. Run `bun run deps`. Read "Constraints" in `docs/versions.md` for everything it lists, and check each new release's notes for breaking changes.
2. Move each dependency to the newest version that satisfies every constraint. Run `bun install`, then `bun run check`. The two slow rails run only when what moved calls for them ([decision 0012](../../../docs/decisions/0012-keeping-dependencies-current.md)). When you ask the owner about them, recommend only the ones these rules require, and say why; do not offer the others as options.

   - **`bun run mutate --force`** only when `effect`'s major or minor version moves, or Vitest, `@effect/vitest` or a Stryker package moves: what `packages/core`'s tests run on. Incremental mode does not see a moved dependency, locally or in CI. An `effect` patch release needs no mutation run: `bun run test` catches a change that breaks core.
   - **`bun run test:integration`** when anything the deployed Worker or the deploy runs on moves: `effect`, an `@effect/*` package `apps/engine`, `packages/blocks` or `infra` imports at run time (`platform-*`, `sql-*`), the Alchemy packages, or `@distilled.cloud/cloudflare`. Not for tooling (`@effect/tsgo`, `@effect/vitest`, Oxlint, knip, oxfmt) or types only (`@cloudflare/workers-types`). It deploys to Cloudflare: say so first.

   **Effect UI** is part of `effect` (`effect/ui`, since 4.2.0) and moves with it; `@effect/ui-devtools` is an `@effect/*` package at the same version. Its modules are experimental and can break in any release, so before moving `effect`, read the changes to `packages/effect/src/ui` in the Effect repository between the two versions for APIs `apps/web` uses: renamed or removed exports, changed Component, Query, Command, Router or testing shapes. If a change needs code changes beyond a rename, the move is a session of its own (see the last paragraph).

3. A dependency whose new version fails a rail stays where it was: write why in "Constraints". The rest still move.
4. Update the tables in `docs/versions.md` and add a dated "Verified" section, set the "Dependencies" line in `docs/plan.md` to today, and give the commit message `build: upgrade dependencies (deps <date>)` before going on with the part.

If the pass needs more than a version bump (a breaking API change to follow), stop after it, say so, and leave the part for the next session.
