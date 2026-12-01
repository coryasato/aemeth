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
| M3 | Run UI | Active: Part C next ([below](#active-milestone-m3-run-ui)) |
| M4 | Builder, list view | Not started |
| M5 | Recipe 2: environment cleanup | Not started |
| M6 | Recipe 3: gradual release | Not started |
| M7 | Recipe 4: schema migration | Not started |
| M8 | Recipe 5: secret rotation | Not started |
| M9 | Recipe 6: Artifacts pipeline | Not started |

## Active milestone: M3, run UI

Opened 2026-11-29, after the design session closed. Seven parts. The acceptance criteria are under [M3: run UI](#m3-run-ui) below; the spec is [milestones/m3.md](milestones/m3.md).

**Why:** the engine runs recipes and nobody can watch it do so, or approve a gate, without calling the API by hand. The screens, their Components and what the engine must add for them are designed ([decision 0013](decisions/0013-ui-architecture-and-visual-system.md), [the design spec](milestones/design.md)).

**What it sets up:** `apps/web` on Effect UI, served by the engine's Worker as its static assets with the Worker's code run first; the API under `/api`, with its Schemas in `packages/core`; the index recording a wait, who started a run and an acknowledgment; the run list, a run's page with its gate, a recipe's page as a read-only spine, and starting a run ([the spec's design](milestones/m3.md#design)).

**Left out:** editing a recipe, drafts and publishing (M4). A path played with a moving dot, a picture of each recipe generated into the repository, and how long a step usually takes ([decisions 11 to 13](milestones/m3.md#decisions-made-in-this-spec)).

**Split into parts,** one session each:

- **Part A: research and spec.** Effect UI at its newest snapshot, the timeline against the real validator, the Router, a build with core in the bundle, how the Worker serves the UI, and the items the design session left. Closes A1.
- **Part B: core's additions.** The API's Schemas, `by` on `RunStarted`, `progressOf`, the `Records` effect, a gate's `draws`, and each path's view exported. Closes B1 to B4.
- **Part C: the engine.** The index's second migration and the workflow's writes to it, the API under `/api` with the new routes, and the Worker serving a placeholder UI. Closes C1 to C3. *It runs the integration suite, which deploys a stage and destroys it.*
- **Part D: the app's frame and the run list.** Effect UI in `apps/web`, the tokens, fonts and icons, the shell, the routes, and the run list. Closes D1 to D3. *The owner reviews the screens.*
- **Part E: a run's page.** The timeline and the inspector, the gate, the cancel and the acknowledgment, the event log and the resources. Closes E1 to E3. *The owner reviews the screens.*
- **Part F: recipes and starting a run.** The spine and a recipe's page, the recipe list, the start panel, and a phone's layouts. Closes F1 to F3. *The owner reviews three new boards and the screens.*
- **Part G: close.** The criteria on a deployed stage, and the close. Closes G1 and G2. *The owner redeploys `staging` and `production`.*

**Done when:**

- [x] **A1. The spec is written,** with its findings, decisions flagged for the owner, and the later parts with their groups added here. *2026-11-30. [milestones/m3.md](milestones/m3.md). Effect UI was installed at snapshot `7c0728e` in the scratchpad, 89 commits after the design session's, and its `AGENTS.md` and routing examples read. Four things were run there, on copies of `packages/core`, `packages/blocks` and `packages/recipes`. **The timeline:** a `progressOf` added to the copy of core (what `followsRecipe` already works out for an unfinished log) and a pure `timelineOf` over it and the validator's paths; 8 tests passed under Vitest 5.1.2, among them every path of four recipe files (27, 24, 66 and 33) played to its end and checked at each of 2,496 prefixes of their logs, and a gate's preview for both answers. Three faults of the first cut were found by those tests and are in the spec. **The Router:** three Plays on `Router.memory` passed: a run's timeline following a growing log on the test clock, the start panel kept in `?start` on whatever page is open with Back closing it, and the not-found page. **A build:** `effect-tsgo tsc` gave no error (23 warnings, all experimental or unstable APIs to allow by name) and `vite build`, with no plugin, bundled core into 409 kB, 138 kB gzipped. **Serving:** a Worker with the build as its `assets` and `runWorkerFirst: true`, under `alchemy dev`: with no identity every path answered the Worker's 403, the bundle's own file included; with one, files, app addresses and `/api` each answered as they should. A deploy of that Worker was not permitted in the session, so nothing was created on Cloudflare and the deployed proof is check C3. Alchemy's build resource was read and not run (decision 4). The spec has 20 decisions. Six were put to the owner in the session: 8 to 10 were accepted (a gate's `draws` with the engine refusing a value that was not shown, no block's version moving, and `packages/spine`), the first two with additions from a planning conversation that were held against the code; 11 to 13 are recommendations the owner asked for and may overturn. `bun run deps` shows fourteen dependencies behind; none was moved, and the upgrade pass is due on 2026-12-03. No product code changed; `bun run check` passes (1,156 tests).*
- [x] **B1. The API's Schemas are in core and `RunStarted` can say who started a run:** each Schema decodes a fixed document with unknown fields rejected, the engine imports them with its tests unchanged, and a log written before the change still decodes. *2026-11-30. `packages/core/src/api/` holds 22 Schemas ([the spec lists them](milestones/m3.md#the-api)); `api.test.ts` decodes a fixed document for each with unknown fields rejected, sends it through JSON text, and takes each field out in turn. `RunStarted` has `by`, a key that may be absent; its fixed documents have one with and one without, the round-trip property counts both, and a blank `by` is refused. `apps/engine/src/Api.ts` imports its Schemas from core and builds every refusal as core's `Refusal`, so the type check holds the two together; the engine's `Api.test.ts` passes with no test changed, one import line apart (`EventsResponse` now comes from core), and so do the infra suites' imports. Differs from the sketch, in the spec: `Refusal` has no `Unreachable`; `StartRequest` is as M2 had it; and, from the code review, `RunSummary` is a union over its state. Nothing writes `by` until Part C.*
- [x] **B2. Core says how far a log is along its recipe:** `progressOf` and `followsRecipe` share one implementation, and at every prefix of every path's log it gives a prefix of the path the run takes. *2026-11-30. One walk in `run/follows.ts` gives both. Every test of `followsRecipe` passes unchanged. `checkPrefixes` in `core/testing` holds `progressOf` at every prefix to the path the run took, with a second opinion read from the events alone: in core over generated recipes (every path of 12, and 120 scripted runs, 6,000 to 10,000 prefixes), and in `packages/recipes` over every path of all seven recipe files (269 paths), each counting an entry in progress in all three phases. Ten hand-written tests cover what the properties reach too rarely. Planted: each of the spike's two faults (an empty log, an undo of nothing counted out of turn) failed tests, and they are put right; the code review found a third, a `finally` for-each with nothing to run, fixed with its test. The property is small on purpose: it runs for every mutant of the files it covers.*
- [x] **B3. A block can declare that it writes its run's record and what a gate's outputs are drawn from, and `validate` returns each path's view:** every invariant test passes with no file under `invariants/` edited, validating each recipe gives what it gave before, held by a generated file and its test, and `followsRecipe` finds an approval of a value its gate was not shown. *2026-11-30. `recipe.results.json` was generated first, from the declarations as they were (269 paths over seven recipes), and is byte for byte the same after `Records`, `draws` and the record blocks' `NoUndo`: decision 21 holds, and no invariant moved. No file under `invariants/` was edited. **One line of the invariant tests' fixtures was:** the gate `t.gateList` in `validate/invariants.test.ts` gives out a list, so it gained `draws`; no assertion changed ([the spec](milestones/m3.md#b3-records-draws-and-the-per-path-view)). `validate` returns `views`. `notAmongShown` is the rule, in `run/approval.ts`, and `followsRecipe` has `ApprovedNotShown`; the scripted player approves all, a part or nothing of what a gate showed (each about twenty times in 1,500 runs). Planted, each failing and then removed: a record block that also writes what was approved (the results test, among six); the destruction gate with no `draws` (seven tests); `followsRecipe` without the check (three). A `Records` beside a write is still reported by `IrreversibleOnlyAfterApproval`. From the code review: a gate may not give out a list inside a struct either. The engine does not refuse such an approval until Part C.*
- [x] **B4. Core's rails pass:** `bun run check` and `bun run mutate`, with the surviving mutants of the new code read. *2026-11-30. `bun run check` passes, 1,275 tests in 42 files, and the suite passed eight times in a row before the review's fixes. Two full mutation runs passed on earlier code: the first scored 98.10 with 123 timeouts, which hid about sixty survivors and is not the figure to keep; the second 96.67 (4,007 killed, 54 timed out, 131 survived, 9 not covered), against 96.38 at M2's close. The survivors of the new code were read after each: redundant branches were removed, a test added, and the API Schemas' `identifier` names dropped, since no test can see them. Left: two mutants of `notAmongShown` that only change what an input with no list is taken to show. **The slowness, found 2026-11-30 in a later session:** not the tests, whose bodies timed alike on `aac105d` and on this part's code when run alone, but two ways a run spends time on mutants that tell nothing. *Static mutants:* the last run ran 138,451 tests against 56,962 at M2's close, 119,433 of them for 510 static mutants (391 at M2); 55 of its 56 static survivors were `identifier` annotations that no test reads, each after the whole suite of about 1,040 tests, and at M2 the same ones had timed out and been counted as detected (56 of M2's 62 timeouts were static). *Vitest's timeout:* 365 mutants were counted as killed because a test passed Vitest's 5 seconds, 278 of them in `decide`'s property that plays 1,500 runs; 39 had survived at M2, and one of them, applied by hand, passes that test in about a second. Done: the 20 identifiers no test reads carry a `Stryker disable` comment with its reason, and `bun run disables`, now part of `check`, holds their number per file (28 with the brand names; planted, an unrecorded disable with no reason failed it); Stryker runs Vitest with `vitest.stryker.config.ts`, whose ten-minute test timeout leaves timing to Stryker; `bun run mutate` is `scripts/mutate.ts`, under `taskpolicy -b` on macOS, with `concurrency` 3 and `STRYKER_CONCURRENCY` to override it. A run of twelve mutants through it took 1 minute 42 seconds at concurrency 2: the four of `decide.ts:69` that the last run counted as killed by a timeout survived, and the disabled identifiers were ignored without a test run. `bun run check` passes, 1,275 tests. **The full run on the final code** (the owner's, 2026-11-30) scored **96.66**, against 96.38 at M2's close: 3,993 killed, 4 timed out (54 and 123 in the two runs before), 129 survived, 9 not covered, 48 ignored, and no kill by a test timeout. It took 2 hours 7 minutes at concurrency 3 under `taskpolicy -b`, Stryker using 2.6 cores on average with a load of about 6.6, against all eight cores before: quiet, and too slow. Static mutants still ran 95,589 of its tests. The survivors of the new code were read: `holdsList`'s `default` returning nothing for `false`, and `followsRecipe`'s check that the run is on a gate, which `transition` already ensures, are equivalent; three of `notAmongShown` only change what an input given no list shows, and one drops the comma between written keys, which `JSON.stringify` leaves unambiguous. Three survivors of M2's code were timeouts before: a `^` in `StepError`'s name pattern, and branches in `structure.ts` and `paths.ts`. **Next, outside M3:** a full run is too slow and too heavy for the owner's machine, and will grow with core; a session of its own chooses how mutation testing scales, starting from this item, that report and the mutation notes in [quality-rails.md](quality-rails.md). *Done the same day:* `nice` in place of `taskpolicy -b`, Vitest's isolation off and the fastest test files first under Stryker; a full run took 10 minutes 19 seconds, every mutant's status unchanged ([quality-rails.md](quality-rails.md)). Incremental mode reuses a result whatever the config, so CI's cache key is now `stryker-v2-…` and its next run is a full one. From the code review: `bun run disables` reads every comment as Stryker does and allows only `disable next-line` (five planted forms it had missed each failed it); `bun run mutate` calls the local Stryker and stops its workers with it on `kill` as on Ctrl-C, where Stryker alone left them running; `timeoutMS` is 10 seconds, against Stryker's default of 5, for a run slowed by other work after its dry run.*
- [ ] **C1. The index knows what the lists need:** a run at a gate is `WaitingForApproval` with its time and is not once it moves on; runs are listed by a cursor that walks each once, counted by state, and acknowledged with a note.
- [ ] **C2. The API is under `/api` with the routes the screens need,** each route and refusal tested, and an approval naming a value its gate was not shown is refused and leaves no event, while an approval of nothing is taken.
- [ ] **C3. The Worker serves the UI behind its own check, on a deployed stage:** a stranger gets no file of the app; a caller with an identity gets the page at any app address, the bundle, a 404 for a missing file and the API; the integration suite passes.
- [ ] **D1. The app runs:** Effect UI is a dependency at a pinned snapshot, the shell shows against a local engine, and `bun run check` passes with a Story, a Scene and a Play in it.
- [ ] **D2. The run list is built and reviewed:** unfolding every fold gives back exactly the rows loaded, the list polls, and the owner has reviewed it against the board.
- [ ] **D3. Every state, track, rejection reason and refusal has its words,** held by the type check.
- [ ] **E1. A run's timeline is computed from its log by core's functions** and drawn on its time axis with the step inspector, and each of the nine states has a `Case`.
- [ ] **E2. A gate can be approved or denied and a run canceled or acknowledged:** `Story.explore` closes on the gate and the cancel, an approval shows at once with the approver's identity, and a planted second send fails the search.
- [ ] **E3. The event log and the Resources tab are built and reviewed:** the log follows its end until scrolled away, and a resource's line is left open exactly on the paths that leave something behind.
- [ ] **F1. A recipe's page draws the spine:** every step of all seven recipes is placed once, every path ends at a terminal, the chooser's counts add up to the validator's paths, and a path can be stepped through.
- [ ] **F2. A run can be started from the UI:** the panel is in the URL, Back closes it, an input of each type is parsed or refused beside its field, and Start lands on the run.
- [ ] **F3. A phone's layouts and what was decided and not drawn are drawn and built,** and the owner has reviewed them.
- [ ] **G1. The criteria are shown on a deployed stage:** the list updates as a run goes, a gate is approved in the browser with the approver recorded, and the UI's timeline for a deployed run is the path `followsRecipe` gives.
- [ ] **G2. The milestone closes:** every rail passes, every criterion has its evidence, and this section moves to [milestones/m3.md](milestones/m3.md).

## M3: run UI

Accepted when:
- The UI lists runs and shows one run's timeline and event log, updating live.
- A waiting gate can be approved or denied, and the approver's identity is recorded.
- The timeline is computed from the event log by the same `transition` function the engine uses.

**What the design session settled** ([decision 0013](decisions/0013-ui-architecture-and-visual-system.md); the numbers below are [the design spec's decisions](milestones/design.md#decisions-made-in-this-spec)):

- **The screens:** the run list, a run's page, the recipe list, a recipe's page and the start panel, with their routes ([the spec](milestones/design.md#screens-and-routes)). They are drawn on the "Run view (M3)" page of [the design board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg), 24 boards, which is the design.
- **What the engine adds for them:** among others, the API under `/api` with the UI as the Worker's static assets, a route that lists runs, the index recording a wait and an acknowledgment, `by` on `RunStarted`, the per-path view exported from core, and a `Records` effect ([the table](milestones/design.md#what-m3-adds-to-the-engine)). M3 therefore includes starting a run (2) and acknowledging one that needs attention (22, 66).
- **The Components, their Schemas, state diagrams and wording:** [design/run-view.md](design/run-view.md), compiled on 2026-11-28 against Effect UI `ce02e79`. It is a sketch to build from. It was not rewritten for decisions 56 to 67 and 81 to 83, and says at its top and under "The lists after the layout review" what they change; [the spec's tree](milestones/design.md#components) is current.
- **The visual system:** [design/tokens.css](design/tokens.css), taken as it is and held by `bun run contrast`; the type, the seal and the icons (13, 15, 21).
- **A recipe's page is the spine, read-only,** with a path chooser and a path that can be stepped through (67, 72, 82). M3 builds that Component and M4 makes it editable.

**Decided and not yet drawn,** to be drawn when M3 reaches them:

- The "Aemeth" mark on Aemeth's own index, archive and Worker wherever a resource is shown (80).
- The start panel as a full sheet on a phone (83).
- The counts on a timeline's rows, on the phone's version of a waiting run (81).

**What Part A did with what the design session left it** ([the spec's decisions](milestones/m3.md#decisions-made-in-this-spec)):

- The Worker's static assets, a build with core in the bundle, and the Router were run in the scratchpad (decisions 1 to 4 and 6).
- The timeline's derived view is one of the validator's paths, with core saying how far the log has come (decision 5).
- A gate's declaration says which input each output is drawn from, the engine refuses an approval of a value that was not shown, and `followsRecipe` checks it over histories: built in M3 (decision 8, accepted by the owner).
- No block's version moves for `Records`, under a rule for when a declaration may change without one, held by a test (decision 9, accepted by the owner).
- The spine's layout is `packages/spine` (decision 10, accepted by the owner); the script that writes each recipe's picture is under [Later](#later) (decision 11).
- M3 steps through a path and does not play one; a recipe's cards carry no figures of how its steps have gone (decisions 12 and 13). Decisions 11 to 13 are recommendations the owner may overturn.
- The two routes the sketch lacked are in [the spec's table](milestones/m3.md#the-api).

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
- Recipe templates that other Alchemy users can adopt.
- An MCP server over the engine API, so agents can list recipes, start runs and read events.
- Capability limits per block, enforced by Effect's types and by Alchemy's typed permissions.
- A sliding window for the items of a for-each: start the next item as soon as one ends, in place of batches of four ([M2 decision 22](milestones/m2.md#decisions-made-in-this-spec)). It needs `decide` and the workflow loop to act while work is in flight. It would also stop a retry's delay from holding back new items (M2 gap 15).

## Open questions

- **The Artifacts pipeline (recipe 6)** needs a fuller idea before it is scheduled. See [recipes.md](recipes.md).
