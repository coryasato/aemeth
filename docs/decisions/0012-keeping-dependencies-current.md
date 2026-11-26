# 0012: Dependencies are upgraded every week

Date: 2026-11-26. Status: accepted.

## Decision

- **Once a week, the first session to start offers an upgrade pass** before its own work. The date of the last pass is the "Dependencies" line in [../plan.md](../plan.md#dependencies). A session compares it with today, with no request needed; the pass is due once seven days have gone by.
- **The owner decides whether it runs.** The session asks first. If the owner skips it, the session loads nothing more about it and goes on with its own work, and the date stays as it was, so the next session asks again. The steps are in `.claude/skills/milestone/upgrade-pass.md`, read only once the owner says yes.
- **`bun run deps` lists what moved:** every pinned npm package in every workspace `package.json`, Effect UI's snapshot against the newest commit on its `main` with a published snapshot, the GitHub Actions in `.github/workflows`, and the Bun and Node versions CI pins, against the ones installed locally. It reads and reports, and exits 1 if anything could not be checked.
- **The pass moves each dependency to the newest version that satisfies every constraint** in [../versions.md](../versions.md) (rule 5), runs every rail, and records the new versions and any new constraint there. A rail that fails on a new version holds that dependency back, with the reason written in "Constraints"; the rest still move.
- **It runs the integration suite** when the pass moves anything `apps/engine` or `infra` runs on (`effect`, `@effect/*`, Alchemy, `@cloudflare/workers-types`), on a stage destroyed afterwards.
- **It ends with a commit message of its own,** `build: upgrade dependencies (deps <date>)`, given before the session goes on, so the owner can commit it on its own.
- **Nothing runs on a schedule outside a session.** No bot opens pull requests, and no CI job checks versions.

## Why

Effect, Effect UI and Alchemy release often, and Effect UI publishes a snapshot for every commit. Moving weekly keeps each pass small. Dependabot and Renovate cannot follow pkg.pr.new snapshots, do not know the constraints between versions (such as `@effect/tsgo` limiting the Oxlint version), and do not update `docs/versions.md`. Sessions run several times a day on one laptop, so a dated line in the plan is enough to say when a pass is due; the record of what changed is `docs/versions.md` and git.
