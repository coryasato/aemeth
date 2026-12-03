# Plan

Each milestone leaves something working. A milestone is complete when its acceptance criteria are met and every rail in [quality-rails.md](quality-rails.md) passes.

Milestones are named M0, M1, … and worked in parts, one session each, starting with Part A (research and spec). The upgrade pass's date comes first, then the active milestone, its parts and their checks, followed by the milestones still to do. A closed milestone is its row in "Status": its acceptance criteria, its spec and the record of how it closed are in its file in [milestones/](milestones/). The process is in [../.claude/skills/milestone/SKILL.md](../.claude/skills/milestone/SKILL.md).

## Dependencies

**Last upgrade pass: 2026-12-01.** Next due 2026-12-08. A session that starts on or after that date asks the owner whether to do the pass before its own work, and the owner may skip it ([decision 0012](decisions/0012-keeping-dependencies-current.md)). A pass that runs sets this line to its own date.

**Pending: Effect UI moves into `effect`.** `Effect-TS/ui` was archived on 2026-12-01 and Effect UI is becoming `effect/ui` inside the `effect` package. Until the owner says the Effect team has announced the move is ready, `apps/web` stays on the archived repository's snapshots (`@effect/ui`, `@effect/ui-kit`, `@effect/ui-devtools`). Once the owner approves it, one session of its own, before or between milestone parts, moves everything over: every import to `effect/ui...`, `effect` to the release that has it, `@effect/ui-devtools` to the monorepo's, the old packages and their knip entry removed, the experimental-API allowances updated, and `docs/versions.md`, decision 0011 and the Effect UI line in [CLAUDE.md](../CLAUDE.md) rewritten. The steps are under "Constraints" in [versions.md](versions.md).

## Status

| Milestone | Title | Status |
|---|---|---|
| M0 | Workspace and rails | Done 2026-11-23 ([spec](milestones/m0.md)) |
| M1 | Core | Done 2026-11-23 ([spec](milestones/m1.md)) |
| M2 | Engine and the restore drill | Done 2026-11-26 ([spec](milestones/m2.md)) |
| Design | The UI design session | Done 2026-11-29 ([spec](milestones/design.md)) |
| M3 | Run UI | Done 2026-12-02 ([spec](milestones/m3.md)) |
| M4 | Builder, list view | Active: Part D next ([below](#active-milestone-m4-builder-list-view)) |
| M5 | Recipe 2: environment cleanup | Not started |
| M6 | Recipe 3: gradual release | Not started |
| M7 | Recipe 4: schema migration | Not started |
| M8 | Recipe 5: secret rotation | Not started |
| M9 | Recipe 6: Artifacts pipeline | Not started |

## Active milestone: M4, builder, list view

Opened 2026-12-02, after M3 closed. Seven parts, A to G. The acceptance criteria are under [M4: builder, list view](#m4-builder-list-view) below; the spec is [milestones/m4.md](milestones/m4.md).

**Why:** a recipe is a JSON file edited by hand and checked by running the tests. M4 builds the editor the design session drew: the spine M3 built, made editable, with the checks and publishing beside it ([decision 0013](decisions/0013-ui-architecture-and-visual-system.md), [design decisions 47 to 52 and 68 to 71](milestones/design.md#decisions-made-in-this-spec)).

**What it sets up:** drafts, versions and publishing in the engine and its API; the `RecipeEditor` Component on `packages/spine`; the checks run in the browser by core's validator and again by the engine at publish ([design/builder.md](design/builder.md), [what M3 left](decisions/0014-run-ui-and-what-the-engine-gives-it.md)).

**Left out:** the drag-and-drop canvas editor, and roles: anyone signed in may publish ([M4 decisions 10 and 17](milestones/m4.md#decisions-made-in-this-spec), [decision 0006](decisions/0006-auth.md), [Later](#later)).

**Split into parts,** one session each:

- **Part A: research and spec.** Effect UI and the libraries M4 touches at their current versions, what the design session left open for M4 (under M4 below), [design/builder.md](design/builder.md) held against the code M3 built, and the later parts with their groups added here. Closes A1. Done. *The owner answers the spec's flagged decisions.*
- **Part B: core's additions.** The builder's API Schemas, `listShape` and the edits, what changed between two versions, and the checks drawer's rows, all in `packages/core`, with what the Schemas force in the engine and the app. Closes B1 to B4. Done.
- **Part C: the engine.** Recipe versions and drafts in D1, the recipe files imported, the builder's routes, a run started on a named version, and the fake engine answering the same. Closes C1 to C3. Done. *Deploys a stage for the integration suite, destroyed afterward.*
- **Part D: the editor, steps.** The editor's page and Model, autosave and conflicts, the spine edited (add, remove, rename, reorder, failure paths), and the step editor with its picker of sources. Closes D1 to D3. *The owner reviews the screens.*
- **Part E: the editor, checks, values and Details.** The checks drawer and the lit path, the path chooser and the values lane, and the Details tab. Closes E1 to E3. *The owner reviews the screens.*
- **Part F: publishing, the lists and a phone.** The change marks and the publish drawer, drafts on the recipe list and a recipe's page with its versions, the start panel sending its version, and the editor on a phone. Closes F1 to F3. *The owner reviews the screens.*
- **Part G: close.** The criteria on a deployed stage, every rail, and the close. Closes G1 and G2. *The owner tries the editor on the stage and redeploys `staging` and `production`.*

**Done when:**

- [x] **A1. The spec is written,** with its findings, decisions flagged for the owner, and the later parts with their groups added here. *2026-12-02: [milestones/m4.md](milestones/m4.md). Run in the scratchpad on `effect` 4.1.7 and Effect UI `9a74c82`: a first `listShape` accepts all seven recipes (one failure path each in `gradual-release` and `schema-migration`) and refuses a failure path that rejoins the main path; an empty draft fails `validate` at `Structure` (`UnknownStep` at `Start`) and `layoutOf` draws only a "canceled" terminal for it, so the editor needs an empty state; `validate` takes at most 0.63 ms (`gradual-release`, 66 paths), so a picker can check each source; the drill without `destroyTemp` fails two rules in 20 violations. Read: the kit's `SortableList` fits the spine's `ol` of cards; Effect UI's note editor is the autosave's pattern; Alchemy's D1 client has `batch`, so publishing is one transaction. Held against the code, [design/builder.md](design/builder.md) has nine faults or gaps, listed in the spec: among them, its `removeStep` breaks the list, nothing makes a failure path, and the Details tab has no Messages. `bun run deps`: 17 behind, `effect` 4.2.0 among them; the pass is due 2026-12-08 and was not run. The owner accepted all six flagged decisions as recommended the same day: the recipe files imported when their version is raised (1), a draft with unbuilt blocks publishable as not runnable (3), a run started on the version shown if still the latest (6), anyone signed in may publish (10), the picker marking each source's checks up to 40 (15), and full editing on a phone through the step sheet (16). A `/code-review medium` pass the same day gave ten findings, all fixed at the owner's word: revisions that never restart, a draft published only over the version it was made from, `RecipeSummary` as a tagged union, and edits that take decoded values (decisions 18 to 21), with Part B allowed to change what its Schemas force outside core.*
- [x] **B1. The builder's API Schemas** decode their fixed documents with unknown fields rejected and round-trip through JSON; the engine and the app build every `RecipeSummary` as its `Published` case, and their tests pass. *2026-12-02: `packages/core/src/api/builder.ts`, with the eight refusals joined to `Refusal`, `RecipeSummary` as three cases and `StartRequest.version`; `api.test.ts` has a fixed document for each (119 tests). `bun run typecheck` passes across the workspace and `Api.test.ts` holds every listed recipe to `Published`. Differs from the spec: a `DraftOnly` recipe has no version's fields and its draft no `basedOn`, a start refused for its version carries `latest` in place of `detail`, and the recipe list and the start panel list only published recipes until Part F ([M4 decisions 26 and 27](milestones/m4.md#made-in-part-b)). The refusals' words in the app were written to satisfy the type.*
- [x] **B2. `listShape` and the edits:** the seven recipes are lists and each planted shape is refused with its reason; every edit keeps a list a list, never throws, gives a document that decodes, and changes nothing for a step that is not there (property test); a rename leaves no trace of the old id. *2026-12-02: `packages/core/src/edit/shape.ts` and `edits.ts`. Nineteen planted shapes are refused, each with its reason; the property test applies six edits of eighteen kinds to generated lists and holds each result to a list that decodes, with every other step in its part and order; planted once, an edit that dropped an edge failed it. On the seven files (`packages/recipes/src/edit.test.ts`): all are lists, an edit that changes nothing gives the same document, each step removed, each moved to every place, and each renamed validates to the same number of paths with the old id named nowhere. Differs from the spec: a failure path that nothing leads to is kept, so `listShape` has no "a step nothing places"; the edits that write an edge take the block catalog; `setFailurePathEnd` and `failureTargetOf` were added ([M4 decisions 22 to 25](milestones/m4.md#made-in-part-b)). The owner accepted decision 22 the same day.*
- [x] **B3. `changesOf` and the checks' rows:** a recipe against itself has no changes; removed steps and checks, and what a run newly touches, are named; a failure's rows are one per rule and message with the shortest path first. *2026-12-02: `packages/core/src/edit/changes.ts` and `checks.ts`. Each of the seven files has no change from itself; the drill without `destroyTemp` and its `CleanedUp` check names both as removed; a draft that adds a block writing another kind of resource names that kind, what is done and the input as newly touched. The drill without `destroyTemp` gives two rows of ten paths each from its 20 violations, shortest first, and a planted failure at each of the seven stages gives its rows. Added to the spec: a step that moved and a path's changed end are differences, and touches are not compared when either version does not hold.*
- [x] **B4. The rails pass** with the mutation score at or over its threshold. *2026-12-02: `bun run check` passes (1,798 tests in 80 files). `bun run mutate`, incremental: 96.09 against a break threshold of 80, with 201 survivors in all; of the new files `builder.ts` and `checks.ts` are at 100, `shape.ts` 96.17, `edits.ts` 93.51 and `changes.ts` 92.41, with 72 survivors among those three left as they are. No `Stryker disable` was added: 28, as recorded. A `/code-review high` pass the same day gave six findings, all fixed before these figures, listed under ["After the review of Part B"](milestones/m4.md#after-the-review-of-part-b).*
- [x] **C1. The store:** drafts save against their revision and a stale save is refused, one made on an earlier draft of the recipe included; a publish over a version the draft was not made from is refused; publishing numbers versions 1, 2, 3 in one batch and writes nothing at a stale revision; the file import is idempotent, takes a raised version, and reports a conflicting one; no call changes a version (tests on SQLite). *2026-12-02: `apps/engine/migrations/0003_recipes.sql`, `src/RecipeStore.ts`, `src/RecipeStoreSql.ts` and `src/testing/memoryRecipes.ts`. `RecipeStore.test.ts` holds the tables in memory and the SQL on SQLite, with the migrations, to the same twelve tests, each of the checks named here among them (29 tests in the file, with the store's import). Planted once, a publish that deleted its draft whatever it had written failed "refuse a publish over a version the draft was not made from". Differs from the spec: a version records the draft revision it was published from, which is how a publish deletes only the draft it wrote; `RecipeStore` replaces the `Recipes` service; the import is made again after one that failed; and a file is reported when the stage does not hold it as it is ([M4 decisions 28 to 30](milestones/m4.md#made-in-part-c)).*
- [x] **C2. The routes:** each builder route and refusal in `Api.test.ts`; a run started on v1 ends on v1's document after v2 is published; the fake engine answers the same routes. *2026-12-02: `src/RecipeRoutes.ts` and `RecipeRoutes.test.ts` (7 tests), with `Engine.start` taking a version. A run started on v1 waits at its gate while v2 is published, a start naming v1 is then refused with the latest number, and the run ends with every event and its document on v1, whose version still reads the same. Publishing validates against the catalog: a draft of a block declared and not built is published and listed as not runnable. "The tests both share" is `builderScript` in `packages/core/src/testing`: 50 requests with the status and the fields each must get, each refusal among them, played to the engine's API and to the fake engine (`apps/web/src/testing/fakeEngine.test.ts`). Planted once, a fake that took a stale save failed the script at "a stale save". `emptyRecipe` was added to core for both ([decisions 31 to 35](milestones/m4.md#made-in-part-c)).*
- [x] **C3. On a deployed stage:** create, save, a stale save refused, publish, start that version, publish again, and the run ran the first (`bun run test:integration`). *2026-12-02: `bun run test:integration` on `test_coryasato`: 16 tests passed in 656 s, the new one last, and the suite destroyed the stage as it ended. On D1: the fixture recipes listed as imported by the deploy with no conflict; a recipe created, saved, a stale save refused with the revision and who holds it, an empty draft refused at `Structure`, v1 published, a run started on v1 and held at its gate, v2 published, a start naming v1 refused, and the run finished with every event and its document on v1; a third draft discarded with a 204. The drill of the stage's own index still passes with the new tables in the database. The rails: `bun run check` passes (1,839 tests in 83 files); `bun run mutate`, incremental, 96.09 against 80, with 201 survivors as before. A `/code-review high` pass the same day gave six findings: five fixed, one left with its reason, listed under ["After the review of Part C"](milestones/m4.md#after-the-review-of-part-c). The integration suite ran before those fixes and was not run again after them; the two that touch the engine (the order of a start's checks, and the import's read in parts) have their tests on SQLite and in memory.*
- [ ] **D1. The editor's page and saving:** the save diagram's Stories; `Story.explore`: `Saving` exactly while a save is in flight, never two at once; a Play saves two seconds after an edit on the test clock.
- [ ] **D2. The spine edited:** Scenes of the boards; Plays that reorder by the keyboard and add a failure path; a `Case` per state.
- [ ] **D3. The step editor:** the picker of sources, with verdicts that are `validate`'s; reviewed by the owner.
- [ ] **E1. The checks:** a Scene per stage of the validator; "the checks have not run" with a wiring problem; a path lit by "Show path".
- [ ] **E2. The path chooser and the values lane,** with the chooser's counts `validate`'s.
- [ ] **E3. Details:** renaming an input renames its bindings and checks; reviewed by the owner.
- [ ] **F1. Publishing:** `Story.explore`: no publish is sent for a draft that does not hold or is unsaved, and the drawer is never open over one, failing once with the guard removed; a Play publishes and lands on the new version.
- [ ] **F2. The lists and a recipe's page:** "New recipe", drafts marked and previewed, versions listed and read, and the start panel's `VersionChanged`, each by a Play.
- [ ] **F3. A phone:** every edit and publishing through the step sheet in one column; reviewed under `bun run dev:fake`.
- [ ] **G1. The criteria on a deployed stage,** by the integration suite and by the owner's hand.
- [ ] **G2. The milestone closes:** every rail passes, every criterion has its evidence, and this section moves to [milestones/m4.md](milestones/m4.md).

## M4: builder, list view

Accepted when:
- A recipe can be created, edited and versioned in the UI as an ordered list of steps.
- The checks panel shows each invariant's result and the failing path.
- A recipe with a failing check cannot be published.
- A run always uses a fixed published version.

**What the design session settled** ([decision 0013](decisions/0013-ui-architecture-and-visual-system.md)):

- **The editor is the spine M3 builds, made editable:** the step editor, the checks and publishing open in a drawer beside it, a failing check lights its path on the cards, and the lane switches between failure paths and values (68 to 71). It is drawn on the "Builder (M4)" page of [the design board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg), sixteen boards. The "checks panel" of the criteria above is that drawer.
- **The editor draws a main path, failure paths that end, and `finally`,** which every recipe is today. Any other graph opens read-only with the reason, and its checks still run (47).
- **A draft is always a recipe document, and an edit never refuses.** Whether it holds is computed in the browser; the engine validates again at publish and decides. A draft saves against its revision, and a recipe has one draft (48 to 51). Publishing shows what changed, names every check removed and what a run would newly touch (52, 71).
- **The API for drafts, versions and publishing, the `RecipeEditor` Component and its two state diagrams:** [design/builder.md](design/builder.md), compiled on 2026-11-28. It was written against the table the spine replaced; its model is unchanged, and five of its Messages and the Details tab's have no update written.

**For Part A to take, change or move elsewhere** ([not settled](milestones/design.md#the-editor-reviewed), and [design/builder.md](design/builder.md#not-settled-here)):

- Reordering on the spine, by dragging and from the keyboard: a card has a grip and nothing more is drawn.
- A draft in the recipe list's preview (who saved it, when, whether its checks hold), and a recipe that has a draft and no published version in the recipe list: neither is drawn.
- How much editing a phone gets, and where a failure path of its own goes in one column.
- Whether a draft of a recipe whose blocks are not built can be published.
- Marking each source in an input's picker with the checks it would fail.
- Who may publish, since roles are not decided ([decision 0006](decisions/0006-auth.md)).

## M5 to M9: the remaining recipes

One milestone per recipe, in the order given in [recipes.md](recipes.md). Each adds the primitives listed there. M5 also settles where non-Worker steps run ([decision 0005](decisions/0005-where-steps-run.md)).

Accepted, for each recipe, when:
- It runs against its Aemeth target named in [recipes.md](recipes.md).
- Production Aemeth has run it against staging Aemeth successfully before it is ever run against production.
- Aemeth can still be deployed and rolled back without Aemeth ([decision 0008](decisions/0008-out-of-band-path.md)).

## Later

- A drag-and-drop canvas editor over the same recipe graph.
- A run's flow on the spine, lit by its event log, with a replay of a finished run; and a map of every resource Aemeth touches, joined to the recipes that touch it ([design decision 76](milestones/design.md#decisions-made-in-this-spec)).
- A picture for the README of how Aemeth fits together: a recipe file on one side, and on the other what is done with it (checked on every path, then run; what it touches; gates; the event log; the run view), each tied to the lines of the file it comes from. Generated by a script from `restore-drill.recipe.json` and the block declarations, so that it cannot drift, and drawn once the spine exists so that it matches it. Not a screen of the app. The owner has a first sketch of it from a planning conversation on 2026-11-28.
- A page with no login where a recipe can be edited, checked and played in the browser, on core alone: a front door for recipe templates. After M4, and a product decision of its own ([the design session's review](milestones/design.md#more-from-the-references)).
- A history for each resource, and two runs of one recipe compared on one spine (the same review).
- A recipe drafted from a description by an agent, for a person to review on the spine once the validator has checked it. After the API for agents.
- Compact cards on the spine, for recipes of more than ten steps (design decision 76; drawn, and parked on the board's "Proposals" page).
- Each recipe's spine generated into the repository as an SVG, with a test that fails when one is stale ([design decision 79](milestones/design.md#decisions-made-in-this-spec)). It needs a second way to draw the layout of `packages/spine`, and the README's picture above wants the same script ([M3 decision 11](milestones/m3.md#decisions-made-in-this-spec)).
- A path played with a moving dot on a recipe's page (design decision 75; two outlines are kept on the board's "Proposals" page). M3 builds stepping through.
- How long each step usually takes and how often it fails, on a recipe's cards: a table of figures written as each run is archived, and a backfill ([M3 decision 13](milestones/m3.md#decisions-made-in-this-spec)).
- **The "Needs you" card past a few dozen runs** (the owner's review of M3 Part D): it shows five and then all of them, from one answer capped at 200. With dozens or more it wants to scroll inside itself and load more as it goes, or be paged with numbers, and `GET /api/runs/attention` a cursor. Design decision 61 has it never scroll; this is the follow-up that revisits it.
- Recipe templates that other Alchemy users can adopt.
- An MCP server over the engine API, so agents can list recipes, start runs and read events.
- Capability limits per block, enforced by Effect's types and by Alchemy's typed permissions.
- **A performance and hardening session: the UI in the engine's Worker.** Since M3 Part C the engine's Worker bundles the UI and serves its files from its own code, because Cloudflare gives a Worker with static assets no `ctx.access` ([M3 decision 1](milestones/m3.md#decisions-made-in-this-spec)). Measure what that costs, with the app built (Parts D to F): the script's size against Cloudflare's limit, the time an isolate takes to start and to read the build, the CPU and the requests the Worker spends on files, and what a deploy of a change to the UI alone costs. Then decide whether to move the UI out, to a Worker with static assets of its own or to Cloudflare forwarding `ctx.access` through the assets router ([workers-sdk discussion #15626](https://github.com/cloudflare/workers-sdk/discussions/15626)). Not urgent, and not part of a milestone: asked for by the owner on 2026-12-01.
- A sliding window for the items of a for-each: start the next item as soon as one ends, in place of batches of four ([M2 decision 22](milestones/m2.md#decisions-made-in-this-spec)). It needs `decide` and the workflow loop to act while work is in flight. It would also stop a retry's delay from holding back new items (M2 gap 15).

## Open questions

- **The Artifacts pipeline (recipe 6)** needs a fuller idea before it is scheduled. See [recipes.md](recipes.md).
