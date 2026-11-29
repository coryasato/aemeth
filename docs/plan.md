# Plan

Each milestone leaves something working. A milestone is complete when its acceptance criteria are met and every rail in [quality-rails.md](quality-rails.md) passes.

Milestones are named M0, M1, … and worked in parts, one session each, starting with Part A (research and spec). The upgrade pass's date comes first, then the active milestone, its parts and their checks, followed by the milestones still to do. A closed milestone is its row in "Status": its acceptance criteria, its spec and the record of how it closed are in its file in [milestones/](milestones/). The process is in [../.claude/skills/milestone/SKILL.md](../.claude/skills/milestone/SKILL.md).

## Dependencies

**Last upgrade pass: 2026-11-26.** Next due 2026-12-03. A session that starts on or after that date asks the owner whether to do the pass before its own work, and the owner may skip it ([decision 0012](decisions/0012-keeping-dependencies-current.md)). A pass that runs sets this line to its own date.

## Status

| Milestone | Title | Status |
|---|---|---|
| M0 | Workspace and rails | Done 2026-11-23 ([spec](milestones/m0.md)) |
| M1 | Core | Done 2026-11-23 ([spec](milestones/m1.md)) |
| M2 | Engine and the restore drill | Done 2026-11-26 ([spec](milestones/m2.md)) |
| Design | The UI design session | Active: Part D next ([below](#active-milestone-design-session-the-ui)) |
| M3 | Run UI | Not started |
| M4 | Builder, list view | Not started |
| M5 | Recipe 2: environment cleanup | Not started |
| M6 | Recipe 3: gradual release | Not started |
| M7 | Recipe 4: schema migration | Not started |
| M8 | Recipe 5: secret rotation | Not started |
| M9 | Recipe 6: Artifacts pipeline | Not started |

## Active milestone: Design session, the UI

Opened 2026-11-26, after M2 closed. Unnumbered, in four parts. What it must produce is under [Design session](#design-session-the-ui) below; the spec is [milestones/design.md](milestones/design.md).

**Why:** M3 builds the run view and M4 the builder on Effect UI ([decision 0011](decisions/0011-effect-ui.md)), and both need their Components, their Model and Message schemas and their screens decided before code. The engine's API and its run states, which the screens show, are settled by M2 ([decision 0010](decisions/0010-engine-run-model-and-stages.md)).

**What it sets up:** the screen list; the tree of Effect UI Components for the run view and the builder, with each one's Model and Message schemas and its queries; their state diagrams; the visual system; and what M3 must add to the engine for the screens ([the spec's table](milestones/design.md#what-m3-adds-to-the-engine)).

**Left out:** any UI code (M3 and M4). The mock-ups are on an artifact design board; it is cited by link and artboard name and no copy of it is kept in the repository. The tokens are in `docs/design/`.

**Split into parts,** one session each:

- **Part A: research and spec.** Effect UI's current API, a spike of a polled run view on core, what the engine does not yet give the UI, and the owner's design brief. Closes A1.
- **Part B: the run view.** The visual system and mock-ups of M3's screens, the API they need, their Components with Schemas, and their state diagrams. Closes B1 to B4. *The owner reviews the mock-ups.*
- **Part C: the builder.** The same for M4's screens. Closes C1 to C3. *The owner reviews the mock-ups.* Started on 2026-11-28 at the owner's word with B1 held open: the owner has more to say on the Run view and will ask for other views of some panels.
- **Part D: close.** A decision record, and M3's and M4's sections brought up to date. Closes D1.

**Done when:**

- [x] **A1. The spec is written,** with its findings, decisions flagged for the owner, and the later parts with their groups added here. *2026-11-28. [milestones/design.md](milestones/design.md). Effect UI was installed at snapshot `ce02e79` in the scratchpad and its `AGENTS.md` read. A spike of a run view on it and on `packages/core` type-checked with `effect-tsgo tsc` and passed three tests under Vitest 5.1.2 (a Story, a Scene and a Play): in the Play a query polled every 2 seconds, showed an approval at once and stopped once the log replayed to a final state, which answers M2 gap 7 without WebSockets. Eight things the engine does not yet give the UI were found, a route that lists runs among them. The owner accepted decisions 1 to 4 in the session, and decision 10 (who started a run, a new optional field on `RunStarted`). The "throwaway sketches from planning" were not found in the repository: `docs/archive/intro.md` has none of the UI, and the owner's brief stood in for them. `bun run deps` showed ten dependencies behind; none was moved.*
- [x] **B1. The visual system is checked and the mock-ups reviewed:** a script computes the contrast of every pair in the token file and fails under 4.5:1 for text or 3:1 for a control's edge, the typefaces are chosen from a few set side by side, and the owner has reviewed the mock-ups of M3's screens in both themes. *2026-11-28. The tokens are in [design/tokens.css](design/tokens.css) and `bun run contrast` passes its 56 pairs (and failed on a planted pale gray and on a token in no pair); [the board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg) is up with nine artboards in both themes and four type options: IBM Plex, Inter with JetBrains Mono, Helix Mono throughout, which the owner asked for in place of Geist, and Helix Mono with IBM Plex Sans for prose at 13px. The owner chose Helix Mono with IBM Plex Sans for prose (decision 15), and found the boxed state chips heavy in it, so the board now shows quiet ones (decision 26). The board was then reviewed against renders of every artboard in both themes and at a phone's width, which found and fixed two clipped frames and four smaller faults; succeeded and failed were given different lightness so that they stay apart for readers who cannot tell red from green (decision 27); and five other logos were drawn beside the current seal, which the owner kept (decision 21). After advice the owner brought from a planning conversation, each product it named was researched and a run's page was laid out again: the gate across the top, then the timeline or the event log beside a step inspector (decisions 28 to 31), with a new artboard of a run that succeeded. The Foundations page was then cleared of the type and logo comparisons. The layout was then held against screenshots of Temporal, Linear and GitHub, and Inngest's description, and rebuilt for a production's worth of data: a full-window frame with a left navigation, dense rows, a run list grouped by day and loaded by a cursor, a timeline on a time axis, a for-each of 212 items that folds, and an event log with filters that opens a row to its JSON (decisions 32 to 37). The owner then chose the quiet chips, confirmed the type and the layout's direction, and asked that the Run view designs be kept as they stand. After a second piece of advice, on showing what a recipe does to resources, the owner accepted a Resources tab, the plan of a run, a `Records` effect for the record blocks, a gate's list that starts unchecked and "Elapsed" in the header (decisions 38 to 42); all are on the board. The recipe's page was then rebuilt on advice the owner agreed with, and a recipe list added (decisions 43 to 46); holding the page against the blocks' declarations found two statements about undo on the board that were not so, now corrected. After Part C the owner asked for other layouts of the run list; five were drawn on a Proposals page, and the owner chose the fifth and a new mark for the current page, which were moved into the Run view page on 2026-11-28 with the recipe list in the same frame (decisions 56 to 64). The run's page was then reviewed: nine faults were fixed on the board, a gate may be approved with nothing checked, and an acknowledgment carries a note (decisions 65 and 66; [the spec](milestones/design.md#the-runs-page-reviewed)). `bun run contrast` passes its 56 pairs. The owner closed the check on 2026-11-28, and three boards were drawn after: a run's page on a phone, the recipe chooser, and the sheet of every state's header again. No screenshots are kept: the board is cited by link.*
- [x] **B2. The API the screens need is written as Schemas** that compile against core, and every field of every M3 screen is traced to a route or to a function of core. *2026-11-28. [design/run-view.md](design/run-view.md), "The API" and "Where each screen's fields come from". The Schemas compiled with `effect-tsgo tsc` in the scratchpad against `packages/core`. Tracing the fields found two the index cannot give: a run that needs attention has no way to leave the pinned group (decision 22, which the owner accepted: it is acknowledged on its index row), and "3 steps undone" is not on a row of the list (decision 25).*
- [x] **B3. M3's Components have their Schemas,** compiling against the pinned snapshot with `update` written, and `Story.explore` finds no state of the gate panel or the cancel that has no way out. *2026-11-28. Nine Components in [design/run-view.md](design/run-view.md), compiled against Effect UI `ce02e79` with no error. `Story.explore` closed on the gate panel and on the cancel: every reachable state was reached, and a decision is in flight exactly while the Component says it is submitting. A guard taken out of the cancel's confirm, so that a second press sent a second cancel, failed the search. The gate panel's guard against approving with nothing checked was later removed at the owner's choice (decision 65), and the search still closes. Five tests passed in the scratchpad under Vitest 5.1.2. The timeline's derived view was left for M3's Part A, against the real `validate` and `decide`.*
- [x] **B4. M3's state diagrams and wording are complete:** a state, a track or a reason of core with no wording does not compile, and every Message of B3 is on a transition. *2026-11-28. Five diagrams and the wording tables in [design/run-view.md](design/run-view.md). The check changed from a script to records typed over core's literals (`Record<RejectionReason, …>` and the like), which the compiler holds to the same thing: 9 states, 3 tracks, 18 rejection reasons and 9 refusals have their words.*
- [x] **C1. The builder's mock-ups are reviewed** by the owner, and B1's script still passes. *2026-11-29. The builder's boards were first brought into line with the Run view (the recipe list, the recipes' versions, and path counts that were not computed). Two rounds of proposals followed, and the owner chose the spine over the table: decisions 67 to 71, with 72 to 76 from advice the owner brought, each checked against the code ([the spec](milestones/design.md#the-editor-reviewed)). The "Builder (M4)" page is sixteen boards on the spine, each rendered in both themes before it was published, and the recipe's page in the Run view is the same drawing. A second review the owner brought found three small things, all fixed: an unavailable Publish now looks unavailable and says why, an approval shows its failed ending too, and the path chooser's counts say what they count. Four requirements were accepted without boards (decisions 77 to 80), and two proposals were chosen for the Run view: a decision's consequence marked before it is made, and a path stepped through (decisions 81 and 82; [the review](milestones/design.md#more-from-the-references)). After the check closed the owner also chose "Start a run" as a panel over the page that is open, in place of a page of its own (decision 83). A path played with a moving dot, and compact cards, are left on the board's Proposals page, not decided. The owner closed the check on 2026-11-29. `bun run contrast` passes its 56 pairs and `bun run check` passes (1,156 tests).*
- [x] **C2. M4's Components have their Schemas and the API they need,** compiling with `update` written, and every case of core's `ValidationFailure` has a place on the screen. *2026-11-28. [design/builder.md](design/builder.md). The builder's API Schemas and the `RecipeEditor` Component compiled with `effect-tsgo tsc` against `packages/core`, `packages/blocks` and Effect UI `ce02e79`, with no error. All six cases of `ValidationFailure` have a row in the table of where each shows. The editor is one Component where the spec named four, and five of its Messages have no update written yet; both are recorded under "Found while building Part C". A gap for M3 turned up: nothing ties a gate's lists to the outputs that approve them.*
- [x] **C3. M4's state diagrams are complete,** and `Story.explore` finds no draft that can be published with a failing check. *2026-11-28. Two diagrams, saving and publishing, in [design/builder.md](design/builder.md). Two tests passed under Vitest 5.1.2 against the real `restore-drill` recipe and block catalog: the drill holds and without `destroyTemp` it does not; and to seven moves, over every order of removing that step, saving, opening the dialog, confirming and closing, with both answers of each Command, a publish is never sent for a draft that does not hold. With the guard taken out the search failed. The search was bounded at seven moves, not run to a close.*
- [ ] **D1. The session is closed:** a decision record is written, M3's and M4's sections say what the session added to them, and `bun run check` passes.

## Design session: the UI

Before M3. Produces the screen list, the Effect UI Components of the run view and the builder with their Model and Message schemas, and their state diagrams ([decision 0011](decisions/0011-effect-ui.md)). The throwaway sketches from planning are a starting point only: they were drawn for Foldkit 0.x, where the whole app was one Model.

## M3: run UI

Accepted when:
- The UI lists runs and shows one run's timeline and event log, updating live.
- A waiting gate can be approved or denied, and the approver's identity is recorded.
- The timeline is computed from the event log by the same `transition` function the engine uses.

Suggested by the design session, for M3's Part A to take, change or move elsewhere:
- Whether a recipe's cards say how long each step usually takes and how often it fails, and what that costs the index ([the review](milestones/design.md#more-from-the-references)).
- Where the spine's layout function lives, and the script that generates each recipe's picture (design decisions 78 and 79).
- The recipe's page is the spine, read-only, with a path chooser ([design decisions 67 and 72](milestones/design.md#decisions-made-in-this-spec)). M3 builds that Component; M4 makes it editable. Whether M3 also plays a path is Part A's to decide (decision 75).
- A gate's declaration says which input each output is drawn from, and the engine refuses an approval whose values were not among those shown. Today `approve` checks only the outputs' names and types, so an approval sent to the API can name something the gate never showed ([the spec](milestones/design.md#found-while-building-part-c)).

## M4: builder, list view

Accepted when:
- A recipe can be created, edited and versioned in the UI as an ordered list of steps.
- The checks panel shows each invariant's result and the failing path.
- A recipe with a failing check cannot be published.
- A run always uses a fixed published version.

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
- Compact cards on the spine, for recipes of more than ten steps (the same decision).
- Recipe templates that other Alchemy users can adopt.
- An MCP server over the engine API, so agents can list recipes, start runs and read events.
- Capability limits per block, enforced by Effect's types and by Alchemy's typed permissions.
- A sliding window for the items of a for-each: start the next item as soon as one ends, in place of batches of four ([M2 decision 22](milestones/m2.md#decisions-made-in-this-spec)). It needs `decide` and the workflow loop to act while work is in flight. It would also stop a retry's delay from holding back new items (M2 gap 15).

## Open questions

- **The Artifacts pipeline (recipe 6)** needs a fuller idea before it is scheduled. See [recipes.md](recipes.md).
