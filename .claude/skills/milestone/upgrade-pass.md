# The weekly upgrade pass

The owner has said yes to an upgrade pass. Do it before the part's own work. Why it works this way is in [decision 0012](../../../docs/decisions/0012-keeping-dependencies-current.md), which you need not read to do it.

1. Run `bun run deps`. Read "Constraints" in `docs/versions.md` for everything it lists, and check each new release's notes for breaking changes.
2. Move each dependency to the newest version that satisfies every constraint, all Effect UI packages to the same commit. Run `bun install`, then `bun run check` and `bun run mutate --force`, since incremental mode does not see a moved dependency. Run the integration suite if anything `apps/engine` or `infra` runs on moved, and say so first: it deploys to Cloudflare.
3. A dependency whose new version fails a rail stays where it was: write why in "Constraints". The rest still move.
4. Update the tables in `docs/versions.md` and add a dated "Verified" section, set the "Dependencies" line in `docs/plan.md` to today, and give the commit message `build: upgrade dependencies (deps <date>)` before going on with the part.

If the pass needs more than a version bump (a breaking API change to follow), stop after it, say so, and leave the part for the next session.
