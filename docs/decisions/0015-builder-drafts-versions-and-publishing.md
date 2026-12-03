# 0015: The builder, and how recipes are drafted, versioned and published

Date: 2026-12-03. Status: accepted.

## Decision

M4 built the recipe editor in `apps/web` on the spine M3 built, and what core and the engine add for it. Later milestones build on what is below. The numbers are the decisions in the [M4 spec](../milestones/m4.md#decisions-made-in-this-spec), which holds the detail and the reasons. The design it built is [0013](0013-ui-architecture-and-visual-system.md), the "Builder (M4)" page of [the design board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg) and [design/builder.md](../design/builder.md).

### Where recipes live

- **The engine holds recipe versions and drafts in D1,** beside the index of runs: `recipe_versions`, `recipe_drafts` and `recipe_revisions`, behind the engine's one service for recipes, `RecipeStore` (29). A version is only ever added: nothing updates or deletes one, and a run's `recipe_version` points into it, so it is the record of what each run ran (5).
- **The recipe files in `packages/recipes` are imported, not read.** A file is written as a published version, by `deploy`, when its number is higher than every version of its id; a file whose number is published with another document is not imported, and the recipe is listed with `fileConflict` (1, 30). So a change to a file reaches a stage when its version is raised, and a version published in the UI is never overwritten by a file.
- **The engine numbers versions,** the next integer at publish, never reused (2).
- **A recipe has one draft, saved against its revision.** A stale save is refused with `DraftChanged`, naming who holds the draft. A recipe's revisions never restart, so a tab holding an old draft cannot write over a new one (18).
- **A publish is one D1 batch,** the version written and the draft deleted at the draft's revision, the version recording the revision it came from (4, 28). A draft is published only over the version it was made from; otherwise `VersionChanged` (19).
- **The engine validates at publish, and decides.** Against `Catalog`, every declared block: a draft of blocks not yet built is published and listed as not runnable (3).
- **A run starts on the version the person was shown.** `POST /api/runs` takes `version`; the engine starts it only while it is the latest, and otherwise refuses with `VersionChanged` and the latest number. Without `version` the latest is started (6, 33).
- **Anyone signed in may create, edit, discard and publish,** service tokens included, until roles are decided ([0006](0006-auth.md)). Each version records who published it and each draft who saved it (10).

### Core

- **The edits, `listShape`, `changesOf` and the checks' rows are in `packages/core/src/edit`,** under property and mutation testing (7). An edit never refuses: one that cannot apply returns the recipe as it was. Every edit keeps a list a list, takes values already decoded, and gives a document that decodes, so a draft is always a document the engine takes (8, 21). Text that does not decode yet is the editor's, not the draft's.
- **A failure path nothing leads to stays, with its steps,** reported unreachable by the validator (22). New steps are `step1`, `step2`, …, never an id a check or input still names (25).
- **The builder's API Schemas are in `packages/core/src/api/builder.ts`,** their refusals in M3's one `Refusal` union, and `RecipeSummary` is a tagged union of `Published`, `PublishedWithDraft` and `DraftOnly` (20).

### The editor

- **The editor draws a recipe that is a list:** a main path, failure paths that end, and `finally`. Any other graph opens read-only with the reason, and its checks still run (design decision 47).
- **Whether a draft holds is computed in the browser by core's `validate`,** and every verdict the editor shows is the validator's: the checks drawer, the path chooser's counts, and whether a source fits an input (41).
- **A draft saves two seconds after an edit, and leaving with it unsaved saves first:** the editor holds the router's navigation until the save is done, and asks if it is refused (9, 44).
- **No publish is sent for a draft that is unsaved or does not hold, and the publish drawer is never open over one.** The drawer is the editor's Model, not the address's, and `Story.explore` holds the property (59, 60).
- **A phone edits the same view in one column, by CSS,** with the step editor as a sheet (16, 70).

## Why

Each point was run in memory, on SQLite, against the fake engine, or on a deployed stage, and those flagged in the spec were put to the owner as they came up. The evidence is under "Closed" in the [M4 spec](../milestones/m4.md#closed).
