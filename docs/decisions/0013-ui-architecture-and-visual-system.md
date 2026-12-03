# 0013: How the UI is built, and how it looks

Date: 2026-11-29. Status: accepted.

## Decision

The design session before M3 designed the run view and the builder on Effect UI ([0011](0011-effect-ui.md)) and wrote no product code. What M3 and M4 build on is below. The numbers are the decisions in the [design spec](../milestones/design.md#decisions-made-in-this-spec), which holds the detail and the reasons. The screens are on [the design board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg), which is the design: it is cited by link and artboard name, and no copy of it is kept here.

### Where the UI runs and what it knows

- **The engine's Worker serves the UI** as static assets behind its own code, which checks the Access token first. One origin, one Access application, no CORS. The API moves under `/api` (3). A request with no identity gets a plain page from the Worker and no application. *Changed by the owner in M3 Part C: Cloudflare gives a Worker with static assets no `ctx.access`, so the Worker bundles the UI and serves its files from its own code ([decision 0014](0014-run-ui-and-what-the-engine-gives-it.md)).*
- **The UI computes; it does not restate.** A run's state and timeline come from core's `replay` over the run's events, and what happens next from `validate` and `decide` over the recipe the run started with. The engine sends facts, not a view of them (7, 8).
- **The API's Schemas live in `packages/core`,** shared by the engine, the UI and the tests (9).
- **Live updates are polling through `Query`:** a run that is not final every 2 seconds, the lists every 5, paused while the tab is hidden. A Command's own change shows at once through `invalidates`. No WebSockets and no server-sent events (6).
- **The index says more, and the log does not change shape.** An index row records that a run waits for approval, who started it and who acknowledged it; `RunStarted` gains an optional `by` (4, 10, 22). A run that needs attention is acknowledged on its index row with a required note, never by an event, since a final state accepts none (22, 66).

### Components and state

- **Fetched data is never in a Model.** A Model holds what the user did; what can be shared as a link (filters, the selected run, step or event, the open start panel) is in the URL (principle 6, 83).
- **Aemeth defines no Provider.** Who is signed in is a query, selection is the route, and the theme is CSS (5).
- **A control that starts a child's work belongs to the child,** because a parent cannot send a child a Message. The gate panel owns Approve and Deny.
- **A view function has no state; a Component has a Model, a Command or both.** The timeline, the spine's layout and the run list's folding are pure functions, tested without a view (60, 78).
- **A refusal is a state with words.** Every run state, track, rejection reason and API refusal has wording, written as records typed over core's own literals, so that one with no words does not compile.
- **A draft recipe is Model, and whether it holds is computed from it, never stored.** An edit never refuses. The editor validates in the browser and the engine decides at publish. A draft saves against its revision and a stale save is refused, not merged (48 to 51).
- **Tests:** logic as Stories, views as Scenes, a few flows as Plays, and each state as a `Case` for the workbench. `Story.explore` holds two properties: a decision is in flight exactly while its Component says so, and a draft that does not hold is never published (20).

### Decisions a person makes

- **A shortcut opens a decision and never makes it.** Approve, deny, cancel, acknowledge and publish are each confirmed where their consequences are shown, with the safe choice in focus (17).
- **A gate's list starts with nothing checked,** and Approve is unavailable until something is checked (39, 84; design decision 65, which allowed it, is overturned). A denial means the run should not go on.
- **What an answer would do is shown before it is given:** on the gate, and marked on the timeline while Approve or Deny has the focus (28, 81). A run's page never mixes what happened with what is about to be done.

### Layout

- **The app fills the window,** with a navigation on the left that is the same on every page and folds to icons: "Start a run", "Needs you" with its count, "Runs" and "Recipes" (32, 56, 57).
- **The run list is a "Needs you" card over a table** grouped by day, where routine successes fold, with a preview that opens and closes (58 to 62). A list shows two lines a row when it is narrow, and on a phone the navigation is a bar along the bottom (63).
- **A run's page** is the gate or the attention banner across the top, then three tabs (timeline, event log, resources) beside a step inspector. Nothing on it grows without a bound (28 to 30, 35 to 38).
- **A recipe is drawn as a spine,** on its page and in the editor: step cards on one line, failure paths or values in a lane beside them, `finally` under a divider, and every path ending at a terminal. Underneath it is an ordered list, which is also the phone's view and the fallback for a recipe the spine cannot draw (47, 67, 68, 70, 77).
- **A path is chosen by what happens on the main path,** and can be stepped through. Showing a path uses brightness; red is for a check that fails and a run that failed (72, 73, 82).
- **The step editor, the checks and publishing are a drawer** beside the spine, and "Start a run" is a panel over whatever page is open, kept in the URL (69, 71, 83).

### Visual system

- **Tokens are Aemeth's own,** plain CSS custom properties with `light-dark()`, following the system's setting: [../design/tokens.css](../../apps/web/src/styles/tokens.css), which M3 takes as it is. *Moved in M3 Part D to [apps/web/src/styles/tokens.css](../../apps/web/src/styles/tokens.css), unchanged.* No Tailwind and no theme toggle (13). *Changed by the owner in M3 Part D: a switcher in the page's bar chooses the system's theme, light or dark ([M3 decision 22](../milestones/m3.md#decisions-made-in-this-spec)).* `bun run contrast` holds every pair to 4.5:1 for text and 3:1 for a control's edge.
- **Two themes,** Obsidian and Vellum: warm neutrals, lapis for links, focus and selection, and brass for the seal and the wordmark only.
- **Every state is a color, an icon and a word together.** `Failed` is red and `NeedsAttention` a solid red; violet is for undoing alone; succeeded and failed differ in lightness as well as hue (1, 27). A state is boxed only when it is loud: waiting for approval and needs attention (26).
- **Type:** Helix Mono for everything operational and IBM Plex Sans for sentences of prose, at a 13px base in two weights, both served by Aemeth (15). Icons are Aemeth's own SVG functions after Tabler's outlines.
- **The seal** is a circle, a heptagon and a seven-pointed star (21).
- **One density** (19). Rows are 36px in a list, 32px in the timeline and 28px in the event log, and 44px where they can be touched (33).

## What M3 and M4 take up

What the engine must add for the screens is a table in [the spec](../milestones/design.md#what-m3-adds-to-the-engine). What is decided and not yet drawn, and what is still a proposal on the board, is listed under M3's [acceptance criteria](../milestones/m3.md#acceptance-criteria), moved there when M3 closed, and under [M4 in the plan](../plan.md#m4-builder-list-view). The two code sketches, [../design/run-view.md](../design/run-view.md) and [../design/builder.md](../design/builder.md), compiled on 2026-11-28 against Effect UI `ce02e79` and were not rewritten for the decisions made after; each says at its top which decisions change it.

## Why

- **One copy of the rules.** The validator, `transition` and `decide` are what make a recipe safe to run. A UI that restated them would drift from the engine, so it imports them.
- **A drill that fails must not look calm,** and a person approving a destruction must see exactly what goes. Most of the choices about color, gates and dialogs follow from those two.
- **A recipe never forks on data,** so a list can stand for its graph, and a spine can draw every path to its end.
- **Effect UI is a preview.** Keeping fetched data in queries, state in the URL and logic in pure functions leaves little that depends on its API staying as it is.
