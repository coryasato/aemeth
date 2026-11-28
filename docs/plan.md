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
| Design | The UI design session | Active: Part B next ([below](#active-milestone-design-session-the-ui)) |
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

**Left out:** any UI code (M3 and M4). The mock-ups are on an artifact design board; the tokens and a screenshot of each reviewed screen are kept under `docs/design/`.

**Split into parts,** one session each:

- **Part A: research and spec.** Effect UI's current API, a spike of a polled run view on core, what the engine does not yet give the UI, and the owner's design brief. Closes A1.
- **Part B: the run view.** The visual system and mock-ups of M3's screens, the API they need, their Components with Schemas, and their state diagrams. Closes B1 to B4. *The owner reviews the mock-ups.*
- **Part C: the builder.** The same for M4's screens. Closes C1 to C3. *The owner reviews the mock-ups.*
- **Part D: close.** A decision record, and M3's and M4's sections brought up to date. Closes D1.

**Done when:**

- [x] **A1. The spec is written,** with its findings, decisions flagged for the owner, and the later parts with their groups added here. *2026-11-28. [milestones/design.md](milestones/design.md). Effect UI was installed at snapshot `ce02e79` in the scratchpad and its `AGENTS.md` read. A spike of a run view on it and on `packages/core` type-checked with `effect-tsgo tsc` and passed three tests under Vitest 5.1.2 (a Story, a Scene and a Play): in the Play a query polled every 2 seconds, showed an approval at once and stopped once the log replayed to a final state, which answers M2 gap 7 without WebSockets. Eight things the engine does not yet give the UI were found, a route that lists runs among them. The owner accepted decisions 1 to 4 in the session, and decision 10 (who started a run, a new optional field on `RunStarted`). The "throwaway sketches from planning" were not found in the repository: `docs/archive/intro.md` has none of the UI, and the owner's brief stood in for them. `bun run deps` showed ten dependencies behind; none was moved.*
- [ ] **B1. The visual system is checked and the mock-ups reviewed:** a script computes the contrast of every pair in the token file and fails under 4.5:1 for text or 3:1 for a control's edge, the typefaces are chosen from a few set side by side, and the owner has reviewed the mock-ups of M3's screens in both themes.
- [ ] **B2. The API the screens need is written as Schemas** that compile against core, and every field of every M3 screen is traced to a route or to a function of core.
- [ ] **B3. M3's Components have their Schemas,** compiling against the pinned snapshot with `update` written, and `Story.explore` finds no state of the gate panel or the cancel that has no way out.
- [ ] **B4. M3's state diagrams and wording are complete:** a script fails if a `RunState`, a `Track` or a `RejectionReason` of core has no wording, and every Message of B3 is on a transition.
- [ ] **C1. The builder's mock-ups are reviewed** by the owner, and B1's script still passes.
- [ ] **C2. M4's Components have their Schemas and the API they need,** compiling with `update` written, and every case of core's `ValidationFailure` has a place on the screen.
- [ ] **C3. M4's state diagrams are complete,** and `Story.explore` finds no draft that can be published with a failing check.
- [ ] **D1. The session is closed:** a decision record is written, M3's and M4's sections say what the session added to them, and `bun run check` passes.

## Design session: the UI

Before M3. Produces the screen list, the Effect UI Components of the run view and the builder with their Model and Message schemas, and their state diagrams ([decision 0011](decisions/0011-effect-ui.md)). The throwaway sketches from planning are a starting point only: they were drawn for Foldkit 0.x, where the whole app was one Model.

## M3: run UI

Accepted when:
- The UI lists runs and shows one run's timeline and event log, updating live.
- A waiting gate can be approved or denied, and the approver's identity is recorded.
- The timeline is computed from the event log by the same `transition` function the engine uses.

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
- Recipe templates that other Alchemy users can adopt.
- An MCP server over the engine API, so agents can list recipes, start runs and read events.
- Capability limits per block, enforced by Effect's types and by Alchemy's typed permissions.
- Replay of past runs from the event log.
- A sliding window for the items of a for-each: start the next item as soon as one ends, in place of batches of four ([M2 decision 22](milestones/m2.md#decisions-made-in-this-spec)). It needs `decide` and the workflow loop to act while work is in flight. It would also stop a retry's delay from holding back new items (M2 gap 15).

## Open questions

- **The Artifacts pipeline (recipe 6)** needs a fuller idea before it is scheduled. See [recipes.md](recipes.md).
