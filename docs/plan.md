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
| Design | The UI design session | Done 2026-11-29 ([spec](milestones/design.md)) |
| M3 | Run UI | Active: Part A next ([below](#active-milestone-m3-run-ui)) |
| M4 | Builder, list view | Not started |
| M5 | Recipe 2: environment cleanup | Not started |
| M6 | Recipe 3: gradual release | Not started |
| M7 | Recipe 4: schema migration | Not started |
| M8 | Recipe 5: secret rotation | Not started |
| M9 | Recipe 6: Artifacts pipeline | Not started |

## Active milestone: M3, run UI

Opened 2026-11-29, after the design session closed. Its parts are set by Part A. The acceptance criteria are under [M3: run UI](#m3-run-ui) below; the spec will be `docs/milestones/m3.md`, which Part A writes.

**Why:** the engine runs recipes and nobody can watch it do so, or approve a gate, without calling the API by hand. The screens, their Components and what the engine must add for them are designed ([decision 0013](decisions/0013-ui-architecture-and-visual-system.md), [the design spec](milestones/design.md)).

**What it sets up:** `apps/web` on Effect UI, served by the engine's Worker; the API additions the screens need, with their Schemas in `packages/core`; the run list, a run's page with its gate, a recipe's page as a read-only spine, and starting a run.

**Left out:** editing a recipe, drafts and publishing (M4).

**Split into parts,** one session each:

- **Part A: research and spec.** Effect UI at its newest snapshot in `apps/web`, how the Worker serves the built UI, the items the design session left for this part ([below](#m3-run-ui)), and the later parts with their groups. Closes A1.

**Done when:**

- [ ] **A1. The spec is written,** with its findings, decisions flagged for the owner, and the later parts with their groups added here.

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

**For Part A to take, change or move elsewhere:**

- How the Worker takes the built UI as static assets with its own code run first, a build of `apps/web` with core in the bundle, and the Router: none was run in the design session's spike ([the spike](milestones/design.md#the-spike)).
- The shape of the timeline's derived view, against the real `validate` and `decide` (check B3 left it).
- A gate's declaration says which input each output is drawn from, and the engine refuses an approval whose values were not among those shown. Today `approve` checks only the outputs' names and types, so an approval sent to the API can name something the gate never showed ([the spec](milestones/design.md#found-while-building-part-c)).
- Whether the record blocks' versions move when they declare `Records` (41).
- Where the spine's layout function lives, and the script that generates each recipe's picture (78 and 79).
- Whether M3 plays a path with a moving dot, and with which of the two outlines kept on the board's "Proposals" page (75, 82; [the proposals](milestones/design.md#more-from-the-references)). Stepping through is decided; playing is not.
- Whether a recipe's cards say how long each step usually takes and how often it fails, and what that costs the index ([the review](milestones/design.md#more-from-the-references)).
- The two routes the sketch lacks: counts of runs by state, and events after a `seq`.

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
- Recipe templates that other Alchemy users can adopt.
- An MCP server over the engine API, so agents can list recipes, start runs and read events.
- Capability limits per block, enforced by Effect's types and by Alchemy's typed permissions.
- A sliding window for the items of a for-each: start the next item as soon as one ends, in place of batches of four ([M2 decision 22](milestones/m2.md#decisions-made-in-this-spec)). It needs `decide` and the workflow loop to act while work is in flight. It would also stop a retry's delay from holding back new items (M2 gap 15).

## Open questions

- **The Artifacts pipeline (recipe 6)** needs a fuller idea before it is scheduled. See [recipes.md](recipes.md).
