# 0014: The run UI, and what the engine and core give it

Date: 2026-12-02. Status: accepted.

## Decision

M3 built the run UI in `apps/web` on Effect UI, and what the engine and core add for it. Later milestones build on what is below. The numbers are the decisions in the [M3 spec](../milestones/m3.md#decisions-made-in-this-spec), which holds the detail and the reasons. The design it built is [0013](0013-ui-architecture-and-visual-system.md) and [the design board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg).

### Serving

- **The engine's Worker bundles the UI and serves its files from its own code** (1, changed by the owner in Part C). Cloudflare gives a Worker with static assets no `ctx.access`, `run_worker_first` included, so the UI is not the Worker's `assets`. A request with no identity gets the Worker's 403: JSON under `/api`, a plain page elsewhere, and no file of the app (2). A missing file is a 404; `index.html` is never cached and hashed files are cached for a year (3). What this costs is measured in a session of its own, under "Later" in [the plan](../plan.md#later).
- **The stack builds the UI** with a `Command.Build` in the Worker's props, so no deploy ships a stale bundle (4).
- **The API is under `/api`,** and its Schemas, `Refusal` among them, are defined once in `packages/core/src/api` and used by the engine, the UI and the integration suite.

### What core and the engine record

- **`RunStarted.by`** names who started a run, from the caller's identity.
- **The index records a wait at a gate, who started a run, and an acknowledgment with its note,** lists runs by a cursor and counts them by state. A run that needs attention leaves the attention list once acknowledged.
- **A gate's declaration says which input each output is drawn from** (`draws`), **and the engine refuses an approval of a value its gate was not shown** with `NotAmongShown`, appending nothing. `followsRecipe` checks the same rule over a log (`ApprovedNotShown`) (8).
- **A block's declaration may change without a new version only if it describes what the block already did more exactly, and validating every recipe again gives the same result.** Anything else needs a new version: an input, an output, the block's behavior, or anything that could move a check's result. The second half is held by `recipe.results.json` beside the recipes and its test, which fail when a result moves (9). `Records` and `draws` were added under this rule, and no version moved.

### The UI

- **The UI computes what it shows with core's functions,** as the engine does: a run's state with `replay`, how far it has come with `progressOf`, which shares its walk with `followsRecipe`, and its timeline as one of the validator's paths (5). The UI has no walk of a recipe's edges of its own. The integration suite holds the UI's `timelineOf` (`@aemeth/web/timeline`) to `followsRecipe` on a deployed run.
- **The spine's layout is `packages/spine`,** pure, depending on core alone, and fixing every size itself (10). M4's editor makes it editable.
- **A gate's lists are built from `draws`,** and an approval, a denial, a cancel and an acknowledgment are each a Component whose Command cannot be sent twice at once, held by `Story.explore`.
- **The start panel is in the URL** (`?start`), on every route but the not-found one (6).
- **Aemeth's own resources are marked with their stage.** `/api/me` names each stage's index, archive and Worker, and production names staging's too, read from staging's outputs when production is deployed. **So production is deployed after staging,** and again after staging is recreated (M3 gap 21).
- **`bun run dev:fake` in `apps/web` runs the whole app against the fake engine,** with nothing deployed, for reviewing screens as an app; the workbench keeps single states.

## Why

Each point was run, in memory, against the fake engine behind the HTTP client, or on a deployed stage, and most were put to the owner as they came up. The evidence is under "Closed" in the [M3 spec](../milestones/m3.md#closed).
