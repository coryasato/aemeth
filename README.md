# Aemeth

Aemeth runs operational procedures as verified recipes. A recipe is a risky or rare task (a restore drill, a schema migration, a secret rotation) written as data, checked on every path before it can run, and executed durably with approvals, undo steps and a full event log.

The name comes from John Dee's *Sigillum Dei Aemeth*. *Emeth* is Hebrew for "truth", the word that animates the golem.

## How it works

- **Blocks are code.** A block is one typed step: an action, a check or a gate. It declares its inputs and outputs, what it reads and writes, and how to undo it.
- **Recipes are data.** A recipe arranges blocks into a graph. It is authored in the UI or by an agent and stored as a versioned document.
- **The validator walks every path.** A recipe that breaks an invariant cannot be published. The validator reports the failing path.
- **The engine runs published recipes.** A run survives restarts and multi-day waits, retries failed steps, and runs undo steps in reverse order on failure.
- **Every transition is an event.** The run timeline and the audit trail are both computed from an append-only event log.

## Repository layout

```
apps/
  web/        Effect UI app: recipes, builder, runs, approvals
  engine/     Cloudflare Worker: API, run orchestration, event log
packages/
  core/       Schemas, validator, transition function, invariants (pure, no infrastructure)
  blocks/     The block library
  spine/      The layout of a recipe's drawing: a pure function of the recipe (no UI library)
  recipes/    The six recipe files and the JSON Schema generated for them
infra/        Alchemy stack for everything above
docs/         Plan, decisions, recipes, quality rails
```

Dependencies point one way: `apps/*`, `packages/blocks`, `packages/recipes` and `packages/spine` depend on `packages/core`. `packages/core` depends on nothing in this repository.

## Documents

- [docs/plan.md](docs/plan.md): milestones, acceptance criteria and status
- [docs/milestones/](docs/milestones/): one file per milestone: its spec, written in its Part A, and once it closes its acceptance criteria and the record of how it closed
- [docs/recipes.md](docs/recipes.md): the six recipes and their build order
- [docs/quality-rails.md](docs/quality-rails.md): the checks every change must pass
- [docs/versions.md](docs/versions.md): verified library versions and known constraints; `bun run deps` lists what has moved since
- [docs/decisions/](docs/decisions/): one record per major decision
- [docs/design/](docs/design/): the UI's color tokens, and the design session's sketches of the run view and the builder
- [CLAUDE.md](CLAUDE.md): rules for coding agents working in this repository
- [.claude/skills/](.claude/skills/): project skills for coding agents, including the milestone workflow

## Status

M0 (workspace and rails) and M1 (core) closed on 2026-11-23. Every rail runs locally, on commit and in CI. The core is pure code in `packages/core`: the block and recipe Schemas, a validator that walks every path of a recipe and runs nine invariants on each, the `transition` function that computes a run's state from its log of events, and `decide`, which says what a run does next. All six recipes pass the validator, and `decide` takes every one of their paths.

M2 (the engine and the restore drill) closed on 2026-11-26. The engine in `apps/engine` is a Cloudflare Worker deployed with Alchemy from `infra`: a workflow and a log entity per run on Durable Objects, an API behind Cloudflare Access whose tokens the engine checks itself, an index of runs in D1 and an archive of finished runs in R2. The restore drill's blocks run against real D1 databases, and the drill has been run end to end, failed at each step and killed at each step on stages made for the purpose and destroyed afterward; CI does the same for every pull request. `staging` and `production` are deployed, and production has run the drill of Aemeth's own index against staging and then against itself, checking that archived runs replay to the states the index records. What outlives M2 is in [decision 0010](docs/decisions/0010-engine-run-model-and-stages.md); the spec and its evidence are in [docs/milestones/m2.md](docs/milestones/m2.md).

The UI design session closed on 2026-11-29. It designed the run view and the builder on Effect UI, Foldkit's successor inside Effect ([decision 0011](docs/decisions/0011-effect-ui.md)), and wrote no product code: the screens are on a design board, the color tokens are in `docs/design/` with a contrast check, and the Components, their Schemas and state diagrams are sketched and compiled against core. The UI is to compute a run's state and timeline with the same core functions the engine uses, and to be served by the engine's Worker. What outlives the session is in [decision 0013](docs/decisions/0013-ui-architecture-and-visual-system.md); the spec is [docs/milestones/design.md](docs/milestones/design.md).

M3 (the run UI) closed on 2026-12-02. `apps/web` is the run list, a run's page with its timeline, event log, resources and gate, the recipe list, a recipe's page drawn as a read-only spine, and a panel that starts a run, with a phone's layouts. It runs on Effect UI and is served by the engine's Worker behind its own check of the Access token, and its API is under `/api`. The UI computes a run's state and timeline with core's own functions, and the integration suite holds its timeline of a deployed run to the path `followsRecipe` gives. A gate's lists come from its declaration, and the engine refuses an approval of a value its gate did not show. `bun run dev:fake` in `apps/web` runs the whole app with nothing deployed. What outlives M3 is in [decision 0014](docs/decisions/0014-run-ui-and-what-the-engine-gives-it.md); the spec and its evidence are in [docs/milestones/m3.md](docs/milestones/m3.md).

M4 (the builder) closed on 2026-12-03. A recipe is created, edited as an ordered list of steps on the spine, checked in the browser by core's validator, and published as a numbered version from the UI; the engine keeps versions and drafts in D1, validates again at publish, and starts a run only on the version the person was shown. The checks drawer lights a failing check's path, a draft that does not hold or is unsaved cannot be published, and a phone edits the same view in one column. The recipe files are imported as versions when their number is raised. What outlives M4 is in [decision 0015](docs/decisions/0015-builder-drafts-versions-and-publishing.md); the spec and its evidence are in [docs/milestones/m4.md](docs/milestones/m4.md).

Next is M5, recipe 2: the environment cleanup, which settles where steps that cannot run in a Worker run. Dependencies are upgraded weekly ([decision 0012](docs/decisions/0012-keeping-dependencies-current.md)). Progress is in [docs/plan.md](docs/plan.md#status).
