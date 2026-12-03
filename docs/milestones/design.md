# Design session: the UI

The design session before M3. It built no product code. It closed on 2026-11-29; what outlives it is [decision 0013](../decisions/0013-ui-architecture-and-visual-system.md).

## Acceptance criteria

Before M3. Produces the screen list, the Effect UI Components of the run view and the builder with their Model and Message schemas, and their state diagrams ([decision 0011](../decisions/0011-effect-ui.md)). The throwaway sketches from planning are a starting point only: they were drawn for Foldkit 0.x, where the whole app was one Model.

Part A, on 2026-11-28, is this spec: what was verified, what was decided, and the parts that follow. Its starting point was a design brief the owner brought from a planning conversation. The brief is not in the repository; what was kept from it, changed or dropped is under [The brief](#the-brief).

## Part A findings

### Versions

- **Effect UI was read and run at snapshot `ce02e79`** (2026-11-28), two days after the `e747c0d` that [../versions.md](../versions.md) recorded. `@effect/ui`, `@effect/ui-kit` and `@effect/ui-devtools` were installed from their pkg.pr.new URLs beside `effect` 4.1.6 in the session scratchpad, with no peer warning. `apps/web` still has no Effect UI dependency: M3 adds it at the newest snapshot then.
- **`bun run deps` lists ten dependencies behind,** `effect` 4.1.7 among them. None was moved: the upgrade pass is due on 2026-12-03.
- **The local Bun is 1.4.5.** CI pins 1.4.4, which [../versions.md](../versions.md) says moves when the local one does. Left for the upgrade pass.

### Effect UI, as installed

Read from `node_modules/@effect/ui/AGENTS.md`, its `ai-docs` examples, `src/Query.ts` and `@effect/ui-kit`'s `README.md`.

- **A Component is `Html.component({ name, props, model, message, events, queries }).make({ init, update, view, subscriptions, head })`.** Props, Model, Messages and events are Schemas. `update` is a record with one function per Message tag, so a Message that is not handled does not compile.
- **A parent passes props and hears `events`. It cannot send a child a Message.** Foldkit's `request*` InMessages have no equivalent yet. So a control that starts a child's work must belong to the child: the gate panel owns its Approve and Deny buttons.
- **Fetched data is never in the Model.** A Component lists its queries by name; the runtime keeps each result beside the Model and re-renders when it changes. `update` reads them as `$.queries`, the view as `h.queries`.
- **`Query.Service` polls.** `refetchInterval` is a duration or a function of the last result that returns one, or `undefined` to stop. Polling pauses while the tab is hidden or offline (`Query.Visibility` and `Query.Connectivity`, which `BrowserHost` provides) and refetches on return. A `Command.Service` names the tags it `invalidates`, and a watched query refetches at once.
- **`Query.StreamService` backs a query with a Stream,** for server-sent events or a WebSocket. Not needed: see the spike.
- **Shared state is a headless Component with `shares`,** named `…Provider`. Every reader re-renders when the value changes, and the guide says to keep readers few.
- **Routing is `Route.union`,** a tagged union with typed params and search, a parser and a printer. The root holds the route in its Model and gets changes from `Router.subscription`. Search params are how a page keeps filters and selection in the URL.
- **`@effect/ui-kit` is unstyled.** It has about fifty modules of behavior, keyboard handling and ARIA (`AlertDialog`, `Dialog`, `Tabs`, `Menu`, `Tooltip`, `Toast`, `Select`, `Combobox`, `CheckboxGroup`, `Form`, `Field`, `SortableList`, `VirtualList` among them). It has no theme, no tokens, no CSS and no icons, and no command palette.
- **Keyboard shortcuts are Subscriptions:** `HtmlSubscription.shortcuts` for single keys and `keySequences` for rows such as `g` then `r`.
- **Forms are `Validation.make`,** with the form's state in the Model and errors derived from it.
- **Tests are of four kinds.** A Story drives `update`; a Scene drives the view; a Play mounts on `TestHost` and runs real Commands and queries against the test's Layers, with `TestClock` owning time. A `Case` names one state of a Component for a Play and for the DevTools workbench, which shows it in the browser. `Story.explore` tries every order of Messages and Command results to a depth and checks an invariant after each.
- **What Foldkit 0.x has that Effect UI does not:** the launch post lists nothing. The guide's own list of differences is the five under "Naming", of which only the missing parent-to-child Message bears on these screens.

### The spike

A run view in the scratchpad, on Effect UI `ce02e79` and this repository's `packages/core`, unchanged.

- **What was built:** a `GetRunEvents` query that returns a run's log and polls every 2 seconds until the log replays to a final state; a `RunDetail` Component whose view calls core's `replay` on the query's result and shows the state, the events and an Approve button while a gate is open; and an `ApproveGate` Command that invalidates the query.
- **Type check:** `effect-tsgo tsc` passed under this workspace's compiler options with the DOM added to `lib`. It reported only `experimentalApiUsage` for `@effect/ui`, `unstableApiUsage` for `effect/reactivity` (`AsyncResult`) and `@effect/vitest`, and two suggestions.
- **Tests:** three passed under Vitest 5.1.2 on Node, in under a second. A Story: approving runs the Command, and a refusal lands in the Model. A Scene: the view shows the state `replay` computes and moves from `WaitingForApproval` to `Running`. A Play against a fake engine:
  - the approval showed `Running` at once, through the Command's `invalidates`, with no wait for a poll;
  - 6 seconds on the test clock made exactly 3 more reads;
  - events the fake engine appended by itself showed as `Succeeded` after the next 2 seconds;
  - a further minute made no read at all: the polling had stopped.
- **So:** polling through `Query` gives live updates without WebSockets (M2 gap 7), and the timeline can be computed in the browser by the function the engine uses, which is M3's third criterion.
- **Not run:** a Provider of Aemeth's own, the Router, a build of `apps/web` with core in the bundle, and static assets on the engine's Worker. Alchemy's Cloudflare provider has `runWorkerFirst` on its website resources (read from its types); how the engine's Worker takes assets is for M3's Part A.

### What the engine does not yet give the UI

Read from `apps/engine/src/Api.ts`, `RunIndex.ts`, the index's migration and core's `RunEvent`.

1. **No route lists runs.** `RunIndex` has `find` only. The table has the index (`runs_by_start`) a list needs.
2. **The index cannot say that a run waits at a gate.** A row's state is `Running` or a final state.
3. **No route says who the caller is.**
4. **No route returns a recipe or the blocks.** The run view needs the recipe document a run started with to name its steps and to show what comes next, and each block's declaration to show what a step reads, writes and how it is undone.
5. **Nothing records who started a run.** `RunStarted` has no `by`, though approvals, denials and cancels do.
6. **Nothing serves a step's trace.** Cloudflare does not hold every span (M2 gap 16), and the engine has no route for them.
7. **`GET /runs/:id/events` returns the whole log every time** (M2 gaps 10 and 20). For the drill that is a few dozen events per poll.
8. **An `Actor` is a string:** an email, or `service:<client id>` for a service token. Nothing yet produces a policy's name. A service token can approve a gate through the API today, as the integration suite does, though [decision 0001](../decisions/0001-product-scope.md) says agents do not approve gates.

### The brief

**Kept:**

- The three jobs of the UI (run, approve, author) and the four priorities: state at a glance, consequences before commitment, calm by default, precision over decoration.
- Every state shown as color, icon and word together.
- The two themes, Obsidian and Vellum, and their neutrals and accent. Every text pair the brief gives was computed again and is AA or better, as it said.
- `Track` and `NeedsAttention.main` as sub-badges, not states.
- A list builder, since control never forks.
- Compiler-style validator messages, with the failing path lit in the step list.
- The timeline and the event log linked both ways.
- Who acted, and when, on every approval, denial and cancel.

**Changed:**

- **`Failed` is not violet** (decision 1).
- **No Provider holds identity, theme or the selected run** (decision 5). The brief proposed all three.
- **A shortcut never approves, denies or cancels** (decision 17). The brief asked for shortcuts for all three.
- **The no-identity screen is the Worker's, not the app's** (decision 3). An app that is served only to a verified caller cannot show a screen to one who is not.
- **An actor is a person or a service token,** not a person or a policy (finding 8).
- **Borders:** the brief's border colors are 1.6:1 and 1.2:1 against their backgrounds. That suits a divider, and fails the 3:1 a control's edge needs (decision 14).

**Dropped from M3:**

- The trace of each step (finding 6).
- The command palette, browser notifications and a compact density (decisions 16, 18 and 19).
- Server-sent events.

**Added:** starting a run (decision 2), and findings 1 to 5, which the brief did not know of.

## Design

*`docs/design/tokens.css`, which this spec cites, moved to [apps/web/src/styles/tokens.css](../../apps/web/src/styles/tokens.css) in M3 Part D, unchanged. The links below point there; the text is as the session closed.*

### Principles

In order, from the brief:

1. **State at a glance.** What is running, what waits for a person and what went wrong, in one look.
2. **Consequences before commitment.** Before an approval, a denial, a cancel, a start or a publish, the UI shows what will happen.
3. **Calm by default.** Two things are loud: a run that waits for approval, and a run that needs attention.
4. **Precision over decoration.**

And three that follow from the code:

5. **The UI computes; it does not restate.** A run's state comes from `replay` over its events, and what happens next from `validate` and `decide` over its recipe, all from `packages/core`. The UI has no second copy of the rules.
6. **The Model holds what the user did.** Fetched data stays in queries. What can be shared as a link (a filter, the selected step) is in the URL.
7. **A refusal is a state with words.** Every `RejectionReason` and every refusal of the API has plain wording and a next move. A control that cannot act says why; it is not silently disabled.

### Screens and routes

| Route | Screen | Milestone |
|---|---|---|
| `/` | Run list | M3 |
| `/runs/:runId` | Run detail: header, gate panel or attention banner, then the timeline or the event log beside the step inspector. The view and the selected step or event are in the search (`?view=`, `?step=`, `?event=`) | M3 |
| `/recipes` | Recipe list: read-only in M3; drafts and versions in M4 | M3, M4 |
| `/recipes/:recipeId` | Recipe: the spine of its steps, failure paths and `finally`, a path chooser, and a rail of its runs, inputs, version and checks, read-only (decision 67) | M3 |
| `?start`, `?start=:recipeId`, on any page | Start a run: a panel over the page that is open (decision 83). *It was a page of its own at `/recipes/:recipeId/start`.* | M3 |
| `/recipes/:recipeId/edit` | Editor: the spine, with the step editor, the checks and publishing in a drawer (decisions 68 to 71) | M4 |
| `/*` | Not found | M3 |

The run list keeps its filters in the search (`?state=`, `?recipe=`). Two things are not routes: the Worker's plain answer to a request with no identity, and the app's "signed out" state when its own session ends mid-use.

### Components

Redrawn at the close, on 2026-11-29, to match the decisions below. The first cut had a start page, a sortable step list and a checks panel, which decisions 67 to 71 and 83 replaced. The Schemas are in [../design/run-view.md](../design/run-view.md) and [../design/builder.md](../design/builder.md), which were compiled before those decisions and say so.

```
App                     Model: route, whether the navigation is folded. Queries: me, attention (runs that wait or need attention)
├─ Shell                view function: "Start a run", "Needs you" with its count, "Runs", "Recipes", who is signed in
├─ StartPanel           Component, open while the search has ?start: the recipe, then its inputs and what the run will touch.
│                       Command StartRun, then a push to the run (decision 83)
├─ RunListPage          Queries: runs (by the route's filters), counts by state, recipes; the selected run's events while the preview is open.
│  │                    Model: which folds are open, whether the "Needs you" card is expanded. Command AcknowledgeRun
│  ├─ NeedsYouCard      view function over the attention query
│  ├─ RunRow            view function, one row with two layouts; folding successes is a pure function of the loaded page
│  ├─ RunPreview        view function
│  └─ StateChip         view function, used everywhere a state is shown
├─ RunPage              Queries: events (polled until final), recipe (never stale)
│  ├─ RunHeader         view function
│  ├─ GatePanel         Component, across the page while a gate waits: Commands ApproveGate, DenyGate. Events: Answered,
│  │                    and which button has the focus, for the timeline's marks (decision 81)
│  ├─ Timeline          view function over a derived view, one of the left pane's three tabs; selection is the route's
│  ├─ EventLog          Component, the second tab: follows the end of the log until the user scrolls away
│  ├─ Resources         view function, the third tab: over core's per-path view and the run's events (decision 38)
│  ├─ StepInspector     view function, the right pane: the selected step's declaration, inputs, outputs, error and events
│  └─ CancelRun         Component: Command CancelRun
├─ RecipeListPage       Queries: recipes; the selected recipe's last runs while the preview is open
├─ RecipePage           Queries: recipe, blocks, its last runs. Model: the path chosen and the step reached on it
│  └─ Spine             view function over a pure layout function of the recipe (decisions 67 and 78); read-only here
└─ RecipeEditor         (M4) one Component. Model: the draft document, the selection, what the drawer shows. Queries: blocks, the saved draft
   ├─ Spine             the same view, with editing
   ├─ StepEditor        view of the Model, in the drawer
   ├─ Checks            view function over validate(draft, blocks), computed, never stored; in the drawer
   └─ PublishDrawer     view of the Model, in the drawer: Command PublishRecipe
```

- **A view function has no state; a Component has a Model, a Command or both.** `StateChip` and `Timeline` are functions. `GatePanel` is a Component because it has a confirmation in progress and Commands of its own.
- **The timeline is a pure function** in `apps/web/src/domain`: from a `ValidRecipe` and a run's events to phases, steps, attempts, for-each items and waits. It is where M3's third criterion is met, and it is tested with core's generators, not through a view.
- **A draft recipe is Model,** not query data: the user wrote it. Its checks are computed from it in the view.
- **The editor is one Component,** since the step editor, the checks and publishing all edit or read one draft; M4 splits off whatever needs a Model of its own ([found in Part C](#found-while-building-part-c)).

### Visual system

`@effect/ui-kit` has no styles, so the tokens are Aemeth's own: CSS custom properties in one stylesheet in `apps/web`, light and dark through `light-dark()` and `color-scheme`.

**Neutrals, accent and brand,** from the brief, with one token added:

| Token | Obsidian (dark) | Vellum (light) |
|---|---|---|
| background | `#141316` | `#F6F2E9` |
| surface | `#1D1C20` | `#FFFDF8` |
| border, for dividers | `#3A383E` | `#E3DCCD` |
| border-strong, for controls and chips whose edge carries meaning | `#716D78` | `#857D70` |
| text | `#ECE6D9` | `#1F1C18` |
| text-muted | `#9A948A` | `#6E675C` |
| accent (lapis): links, focus, selection | `#7A9CF5` | `#2B5BB8` |
| brand (brass): the seal and the wordmark only | `#C9A24B` | `#8A6A1F` |

**Run states.** The label is what the user reads; the tag is core's.

| `RunState` | Label | Chip | Dark: text / fill | Light: text / fill |
|---|---|---|---|---|
| `NotStarted` | Not started | muted text, no fill | `#9A948A` | `#6E675C` |
| `Running` | Running | teal tint | `#7FD6E0` / `#0F3338` | `#0B5F6B` / `#D8F0F2` |
| `WaitingForApproval` | Waiting for approval | amber tint | `#F1C66A` / `#3A2E12` | `#7A4E00` / `#FBEBC8` |
| `Compensating` | Undoing | violet tint | `#C4B2F2` / `#2C2444` | `#4F3896` / `#E9E3F8` |
| `Finalizing` | Finishing | teal tint | as Running | as Running |
| `Succeeded` | Succeeded | green tint | `#86D39C` / `#16321F` | `#2D7443` / `#DDEFE2` |
| `Failed` | Failed | red tint | `#E97871` / `#3E1615` | `#7C130D` / `#F7DAD7` |
| `Cancelled` | Canceled | muted text, border-strong | `#9A948A` | `#6E675C` |
| `NeedsAttention` | Needs attention | solid red | `#141316` / `#F2776F` | `#FFFDF8` / `#B3261E` |

- **`Failed` and `NeedsAttention` share a hue and differ in weight.** A failed run is a tinted chip like any other. A run that needs attention is a solid chip, is pinned above every other run, and puts a banner on its own page that names the cleanups that failed (`failedCleanups` in core).
- **A `Failed` run says what became of its work:** "3 steps undone", or "undo skipped by the recipe", read from `MainPhaseEnded` in its log.
- **Sub-badges:** "cancel requested" and "handling a failure" from `Track`; "after success", "after failure" or "after cancel" on `NeedsAttention` from `main`.
- **Contrast:** `bun run contrast` holds every pair to its minimum, 56 of them since Part B. The table above is as Part B left it; [../design/tokens.css](../../apps/web/src/styles/tokens.css) is the source.
- **A chip's fill is for the two loud states only** (decision 26). The "Chip" column describes the boxed form; in the quiet form a state is its text color on the page.

**Type:** Helix Mono for the interface and IBM Plex Sans for sentences of prose (decision 15), served by Aemeth itself; a 13px base; two weights, regular and medium; sentence case. The wordmark is drawn, so no third font is loaded.

**Icons:** about sixteen, as SVG view functions in `apps/web`, drawn from Tabler's outlines (MIT). No icon package.

**The identity shows in three places:** warm neutrals, the brass seal in the logo and in empty states, and the wordmark. The working interface is plain.

### Live updates

- **A run that is not final is read every 2 seconds, and the run list every 5,** while the tab is visible. A final run is read once.
- **A Command's own change shows at once,** through `invalidates`.
- **New events append; nothing above them moves.** The event log follows its end until the user scrolls away from it.

### Identity

- **The Worker checks the Access token before it serves anything,** a file of the UI included, as it does for the API today. A request with no verified identity gets a plain page and no application.
- **`GET /api/me` names the caller** for the shell.
- **A refusal for lack of identity while the app is open** (a session that ended) puts the whole app in a "signed out" state that offers a reload, whatever page it was on.

### What M3 adds to the engine

For M3's own Part A to specify. The Schemas of the API move to `packages/core`, so the engine and the UI share them (decision 9).

| Addition | For |
|---|---|
| The API under `/api`, and the built UI as the Worker's static assets, with the Worker's code run first | Decision 3 |
| A count of runs in each state, for the list's filters; a search of runs by id | Decision 34 |
| `GET /api/runs/:id/events?after=<seq>`, so a poll of a long log reads only what is new | Decision 37, and M2 gaps 10 and 20 |
| `GET /api/me` | The shell |
| `GET /api/runs`, with filters by state and recipe and a cursor | The run list |
| `GET /api/runs/attention`: the runs that wait for approval, and those that need attention and are not acknowledged | Decision 23: the "Needs you" card and the count |
| `POST /api/runs/:id/acknowledge`, with a required note, written to the index row with who and when | Decisions 22 and 66 |
| The index row's state gains `WaitingForApproval`, written when a gate opens and when it closes | Decision 4 |
| `GET /api/recipes` and `GET /api/recipes/:id` | The recipe list and starting a run |
| `GET /api/runs/:id/recipe`: the document the run started with, and the declarations of its blocks | The timeline, and what comes next |
| `RunStarted` gains an optional `by` | Decision 10 |
| Core exports the per-path view of what each step touches (`PathView`) | Decisions 38 and 40 |
| A `Records` effect in `BlockSpec`, declared by the record blocks | Decision 41 |
| A gate's declaration says which input each output is drawn from, and `approve` refuses values that were not among that input's | A suggestion, not a decision: M3's Part A decides whether it is M3's or something else. Found in Part C: what makes "nothing you uncheck is touched" true |
| `GET /api/recipes` says, for each recipe, its last run, when it last succeeded, how many runs it has had and whether its blocks are built | Decision 46 |

## Decisions made in this spec

Change any of these by saying so; otherwise later parts follow them. Decisions 1 to 4 were put to the owner on 2026-11-28 and accepted, and decision 10 the same day. Decision 15's typefaces were chosen in Part B. The rest are defaults the owner can overturn.

1. **Accepted by the owner: `Failed` is a red tinted chip and `NeedsAttention` a solid red one.** Violet is for `Compensating` alone. The brief had `Failed` in violet, as "failed safely". A failed restore drill means the backup does not restore, and that must not look calm.
2. **Accepted by the owner: M3 includes starting a run,** with a read-only recipe list and a form of the recipe's typed inputs.
3. **Accepted by the owner: the UI is served by the engine's Worker,** as static assets behind the Worker's own code, which checks the Access token first. One origin, one Access application, no CORS. The API moves under `/api`.
4. **Accepted by the owner: the index records that a run waits for approval.** The workflow writes it when a gate opens and when it closes, so the run list is one query of D1.
5. **Aemeth defines no Provider in M3.** Who is signed in is a query, shared by its cache. The selected run and step are the route. The theme is CSS. The kit's `ToastProvider` and `TooltipProvider` are used as they are.
6. **Live updates are polling through `Query`,** at the intervals above. Server-sent events through `Query.StreamService` are looked at again if reading the whole log on every poll becomes a cost (M2 gaps 10 and 20).
7. **The UI computes a run's state, its timeline and its next move with `packages/core`,** from the run's events and the recipe it started with. The engine sends facts, not a view of them.
8. **What happens next is asked of `decide`,** on the state a candidate event would lead to: "approving starts `destroy`, which deletes these 3 stacks and cannot be undone". Each step's effects and undo come from its block's declaration.
9. **The API's request and response Schemas move to `packages/core`.** They are in `apps/engine/src/Api.ts` today, where `apps/web` cannot reach them.
10. **Accepted by the owner: `RunStarted` gains an optional `by`,** so a run's header can say who started it. It changes an event, not an invariant. A log written before the change still decodes, since the field is optional (M2 gap 25).
11. **M3 shows no trace.** A step shows its attempts, their times, errors and idempotency keys, all from the log.
12. **An actor is shown as a person or a service token,** told apart by the `service:` prefix, each with its own icon. A policy is a third kind when something produces one.
13. **Styles are plain CSS with custom properties,** following the system's light or dark setting. No Tailwind, no toggle in M3. *Changed by the owner in M3 Part D: a theme switcher in the page's bar chooses the system's setting, light or dark, and is kept between visits ([M3 decision 22](m3.md#decisions-made-in-this-spec)).*
14. **A second border token, `border-strong`,** at 3:1 or more, for inputs, buttons and any chip whose border carries meaning.
15. **Accepted by the owner: Helix Mono is the interface's face, and IBM Plex Sans is for prose.** [Helix Mono](https://helixdb.github.io/helix-mono/) (SIL Open Font License 1.1) sets everything operational: navigation, headings, state labels, the run list, the timeline, the event log, buttons and ids. IBM Plex Sans sets sentences of prose only: the consequences of a decision, the dialogs, the attention banner, a recipe's descriptions. The base size is 13px, since a monospace sets about a quarter wider than a sans. Both are served by Aemeth. Chosen on the board on 2026-11-28 from four options, the others being IBM Plex throughout, Inter with JetBrains Mono, and Helix Mono throughout. Icons are Aemeth's own SVG functions from Tabler's outlines.
16. **Keyboard shortcuts in M3, through `HtmlSubscription`; the command palette is under "Later".** Six screens do not need one yet.
17. **A shortcut opens a decision and never makes it.** Approve, deny and cancel each open the kit's `AlertDialog` with the consequences, and are confirmed there.
18. **A run that waits or needs attention shows in three places:** pinned above the run list, as a count in the navigation, and as a count in the page's title. Browser notifications are under "Later".
19. **One density.**
20. **Each state has a `Case`,** so the DevTools workbench shows every run state, track and refusal as a page of its own. Logic is tested as Stories, views as Scenes, and a few flows as Plays: polling, an approval, routing.
21. **Accepted by the owner: the seal is a circle, a heptagon and a seven-pointed star,** an original mark after the *Sigillum Dei Aemeth*'s geometry, drawn in Part B as one SVG. Five other marks were drawn beside it on 2026-11-28 and the owner kept this one; they are off the board.

Decisions 22 to 46 were made in Part B, and 47 to 53 in Part C, on 2026-11-28. The owner accepted decision 22 in the session; the rest are defaults the owner can overturn:

22. **Accepted by the owner: a run that needs attention is acknowledged, on its index row and not in its log.** A final state accepts no event, so without this such a run stays pinned above the run list for good. `POST /api/runs/:id/acknowledge` records who and when; the run stays `NeedsAttention` and leaves the pinned group.
23. **The pinned group and the count have a route of their own,** `GET /api/runs/attention`: the runs that wait for approval and the runs that need attention and are not acknowledged.
24. **Overturned by decision 39.** *As first decided:* a gate's values are approved by unchecking. Every item the gate shows starts checked, and the Model holds what the person unchecked. What is approved is the rest, sent as the gate's outputs.
25. **The run list shows what the index holds and no more:** a row has its chip, recipe, id, who started it and its times. "3 steps undone" needs the log, so it is on the run's own page.
26. **Accepted by the owner: a state is boxed only when it is loud.** In Helix Mono a filled box around every state read as heavy, as the owner saw on the board. So a state is its icon and its word in its color, with no fill, and only `WaitingForApproval` (tinted) and `NeedsAttention` (solid) keep a box. `bun run contrast` now also checks each state's text against the page. The board has both under each screen's Tweaks, "Quiet" and "Boxed"; the owner chose quiet.
27. **Failed is the darker of succeeded and failed, in both themes.** The brief gave every state the same lightness, so green and red were told apart by hue alone: to someone who cannot tell red from green, "Succeeded" and "Failed" were nearly the same color (a distance of 2 to 4 in a simulation where under about 8 is hard to tell apart as text). Now they differ in lightness too, and stay 9 or more apart under each simulated deficiency. What remains: in the light theme "Succeeded" sits close to muted text for the same readers, and in the dark theme "Failed" does for those who see red as dark. The icon and the word carry those, as they carry every state.

Decisions 28 to 31 follow from that advice. All four are defaults the owner can overturn:

28. **A gate that waits is the first thing on its run's page,** across the full width: what is to be approved on the left, what each answer will do and the two buttons on the right. It was the right-hand column, beside the timeline.
29. **Below it, every run's page is the same two columns:** what happened on the left, and on the right an inspector of the selected step, with its inputs and where each came from, its outputs, its error and its own events. A step's attempts and a for-each's items nest under it in the timeline, and each row has a bar for where its work sat in the run's length.
30. **The timeline and the event log are two tabs of the left column,** not one above the other. The choice is in the URL. Both select into the same inspector.
31. **Overturned by decision 32.** *As first decided:* the navigation stays a bar across the top, and there is no command palette in M3 (decision 16). The command palette is still not in M3.

Decisions 32 to 37 were made the same day, after the owner asked for the layout to be held against four references as they are drawn, not as they are described: the screenshots in Temporal's post on its timeline view, in Linear's pages on "My issues" and "Projects", and in GitHub's page on reviewing deployments, and Inngest's page on traces, which has no screenshot now and was read. Against them the board was a centered column of cards with tall rows, built for a handful of runs. All six are defaults the owner can overturn:

32. **The app fills the window, with a column of destinations on the left:** "Needs you" with its count, "Runs" and "Recipes", and who is signed in at the foot. The main area has no maximum width. Lists run edge to edge with one line between rows and no card around them. Only a page that reads as a document, a recipe or the start form, keeps a column of limited width.
33. **Rows are 36px in the run list, 32px in the timeline and 28px in the event log,** and grow to 44px where the screen is narrow enough to be touched. The first board's rows were 48px.
34. **Replaced in part by decisions 58 to 61. The run list is built for thousands of runs.** State filters with a count on each, a recipe filter and a search by run id sit in one bar. Rows are grouped under "Needs you", then by day, each group with its count. The column header stays in view. The list loads 50 at a time by a cursor and says how many of how many it shows.
35. **A run's page is panes that scroll by themselves.** The header and the run's properties stay in view. Below them the left pane holds the timeline or the event log, and the right pane the step inspector, with its own tabs: Input, Output, Error, Events, and Items for a for-each.
36. **The timeline is drawn on a time axis,** with the step's name on the left, its bar where its work sat in the run's length, and its duration on the right. A wait is hatched, and waits are compressed by default so that a three-day approval does not flatten every other step; "to scale" is a choice. A step's attempts nest under it.
37. **Nothing on a run's page grows without a bound.**
    - **A for-each** is one row with its count ("148 of 212") that opens to the items that failed and the items that are running; the ones that succeeded and the ones not started are behind a link. The inspector has a progress meter.
    - **The event log** is a table with a fixed header, filters by step and by kind of event, a search, and a download. A row opens to its event as JSON. It draws only the rows in view (the kit's `VirtualList`) and follows its end while the run is live.
    - **A gate's lists** scroll inside a box of fixed height, with a filter, a count of what is checked and "check none". The two buttons are in the gate's header, where a long list cannot push them out of view.
    - **A long id or error** is cut with an ellipsis and has a copy button; an error's full text is in the inspector.

Decisions 38 to 42 were put to the owner on 2026-11-28 and accepted:

38. **Accepted by the owner: a run's page has a third tab, Resources.** A column for each resource the run touched, a row for each step, and a line for each resource from the step that created it to the step that destroyed it. A line that never closed is what a run that needs attention left behind. Selecting a resource shows what touched it and how to find it.
39. **Accepted by the owner: a gate's list starts with nothing checked.** It has "Check all", and Approve is unavailable until something is checked: decision 65 overturned this and decision 84 restored it. With a long list, items below the fold could otherwise be approved unseen. *It overturns decision 24, where everything started checked.*
40. **Accepted by the owner: the plan of a run** (read, create, write, destroy and record, in the order a path does them, with the symbols a plan of infrastructure uses, uncolored) is on the start form and on the recipe's page. At a gate the sentences stay, with "Show plan" beside them. M3 exports the per-path view from core for it and for decision 38.
41. **Accepted by the owner: core gains a fourth kind of effect, `Records`,** meaning that a block writes its run's own record in Aemeth. It names no resource. The record blocks declare it, so the plan and the resources tab can show the write. No file under `packages/core/src/invariants/` changes and none is weakened: `IrreversibleOnlyAfterApproval` still covers every write to a resource. A test ties `Records` to the engine's record service, one way and the other, so that it cannot be declared for any other write. It is built in M3; whether the record blocks' versions move with it is for M3's Part A.
42. **Accepted by the owner: a run's header says "Elapsed" until the run is final, and "Took" after.** "Running for" was untrue of a run that waits at a gate.

Decisions 43 to 46 followed advice on the recipe's page that the owner brought the same day and agreed with in the main. They are defaults the owner can overturn:

43. **A recipe's page leads with how its runs have gone:** its last six runs as marks that link to them, when it last succeeded, and how many of the six did. For a drill that is the fact worth opening the page for.
44. **Replaced in part by decision 67: the steps are drawn as the spine, and a step's way out is in the lane, not in a row under it. The path chooser and the plan's symbols on each step stand.** **The plan is in the step list, not beside it.** Each step's row says what it touches, with the plan's symbols. A path is chosen above the list ("All succeed", one for each step that can fail, "Canceled"): the step that fails on it is marked, the steps it does not reach are dimmed, and the result it ends in is named. Under a step is where its failure leads, read from the recipe's edges; an outcome with no edge shows the default, a failed end, then the undo phase, then `finally`. *It replaces the separate plan of decision 40 on this page. The start form keeps its plan.*
45. **A check is named by its rule,** says whether this recipe declares it or it is always on, and names the steps it bears on. A recipe's page is two panes: the steps on the left, and on the right its runs, inputs, version and checks.
46. **There is a recipe list,** which the board lacked: each recipe with its version, its last run, when it last succeeded and how many runs it has had, in two groups, those ready to run and those whose blocks are not built. In M3 the recipes are the files the engine is deployed with, so a recipe has one version to start; earlier versions are kept with the runs that used them.

Decisions 47 to 53 were made in Part C, on 2026-11-28. They are defaults the owner can overturn:

47. **The list editor draws a main path, named failure paths and `finally`, and nothing else.** All seven recipes are that shape. A recipe whose graph is not, written by hand or by an agent, opens read-only with the reason; its checks still run.
48. **An edit never refuses.** Removing a step that others depend on leaves a draft that does not hold, and the checks panel says what is wrong. A draft is always a recipe document; whether it holds is computed from it and never stored.
49. **The checks panel says which stage the validator reached.** With a wiring problem it shows that the invariants have not run, not that they hold. Violations are grouped by rule, with the count of paths and the shortest of them.
50. **The editor validates in the browser, and the engine decides.** Publishing sends the draft's revision; the engine validates that draft itself and refuses with the stage it failed at.
51. **A draft is saved two seconds after the last edit, against its revision.** A save made on an older copy is refused and never merged. A recipe has one draft.
52. **The dialog is a drawer since decision 71; what it shows stands.** **Publishing shows what changed since the last version,** names every check that was removed, and what a run would touch that it did not before. Runs in flight keep their version. While the dialog is open the draft cannot be edited.
53. **On the spine since decision 68: the default is one dashed line to one ending, and a step's own edge is drawn in the lane.** **A step's failure target is shown in the list only when it is not the default,** and set in the step editor. In the editor a default under every step doubled the list's length. **A gate always shows where a denial goes,** default or not: no recipe today gives a gate a `Denied` edge, so each ends as failed, then Undo, then Finally, and the list says so under the gate.
54. **Steps are numbered in order down the whole list:** the main path, then each failure path, then `finally`. A picker's "← step 2" means that number.
55. **A step's failure target is one value, the edge in the draft.** The row under a step and the step editor's "If it fails" both show it and both send `PickedFailureTarget`; neither keeps a copy. For a gate the same Message sets its `Denied` edge.
56. **Chosen by the owner: the navigation is the same on every page and folds to a strip of icons.** It holds "Start a run", then "Needs you" with its count, "Runs" and "Recipes", each with an icon, and who is signed in beside the button that folds it ([folded](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunListNavFolded)). A page's own filters are on the page, never in the navigation. This adds to decision 32.
57. **Chosen by the owner: the current page is marked by a fill, its icon in the seal's gold, and a neutral bar on the navigation's right edge,** where it meets the page. No blue bar on the left. The gold is faint in the light theme, so the fill and the bar carry the mark there. A selected row has the fill and the same bar on its pane's right edge, where it meets what the row opened; a selected tab has a neutral underline, and the chosen item of a menu has a tick and a fill.
58. **The run list is a "Needs you" card over a table that folds routine successes** ([Run list](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunList)). This replaces decision 34's one bar of filters and its "Needs you" group. A run's id is cut to its last six characters, with the whole id on hover and on the run's page. A success is a green tick beside plain text, so that it does not read as a canceled run.
59. **A filter for each state the index holds:** Running, Waiting, Needs attention, Failed, Succeeded and Canceled, beside All. The counts add up to the total, each is one value of `ListRunsQuery.state`, and a run that needs attention can still be found after it is acknowledged and has left the card. The recipe filter is a picker with a search ([open](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunListRecipeFilter)), since a list of recipes in the navigation would not scale.
60. **The folding rule:** within one day's group, the runs of one recipe at one version, started by one service token, that all succeeded, become one line at the place of the latest, with the span of their start times. A run a person started is never folded, and nothing but a success is. Unfolding every line gives back exactly the rows that were loaded, which is a property M3 can test, since the fold is a pure function of the page. A fold counts only loaded rows, so loading older runs can add to the last one.
61. **The "Needs you" card shows five rows and never scrolls inside itself:** what needs attention first, then the longest wait. Past five, a last row says how many more and opens the rest in place ([twelve](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunListNeedsMany)); opened, the same row says "Collapse to 5" ([all twelve](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunListNeedsAll)). With none, the card is not drawn. It comes from `/api/runs/attention` and ignores the list's filters. "Needs you" in the navigation goes to the run list with the card in view, not to a page of its own.
62. **A list has a preview that opens and closes,** from a button in its bar or with Space ([runs](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunListPreview), [recipes](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RecipeListPreview)). It answers "do I need to open this?": for a run, why it ended, its steps and what it touched; for a recipe, its last six runs, its steps, what a run touches and its checks. No tabs and no event log. Up and down move the selection and Enter opens it (decisions 16 and 17: none of these commits anything). The run's preview reads that run's events, and the recipe's reads the run list by recipe.
63. **A list shows two lines a row whenever it is narrow:** beside the open preview, and on a phone ([phone](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunListPhone)), where the navigation is a bar of tabs along the bottom and there is no preview. A run's page on a phone is one column in the same frame ([a run waiting, on a phone](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunWaitingPhone)): the gate, then the timeline without its time axis; a step opens as a sheet, and the cancel is behind the bar's menu. There is no setting for it, so decision 19's one density stands. It is one row Component with two layouts, chosen by the width it is given.
64. **Replaced in part by decision 83: the chooser and the form are one panel, and there is no start page. That a recipe's page has no "Start a run" of its own stands.** **"Start a run" opens a recipe chooser,** the searchable picker the recipe filter uses, and then that recipe's start form. The recipe list is in the same frame ([Recipe list](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RecipeList)): one line a recipe, the two groups of decision 46, and "Start…" on each recipe that can run. It is drawn open over the run list ([the chooser](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-StartChooser)): the recipes that can run first, each with how many inputs it takes and when it last ran, then those that cannot run yet. A recipe's page has no "Start a run" of its own, since the one in the navigation is on every page; opened from a recipe's page, the chooser starts on that recipe.
65. **Overturned by decision 84.** *As first decided:* **a gate can be approved with nothing checked.** The button reads "Approve, destroy nothing…", its dialog says that none of what was listed is destroyed ([the second dialog](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-Dialogs)), the steps after it have nothing to do, and the run succeeds. Deciding that nothing should go is a result, not a failure, and counting it as one would skew a recipe's history. A denial means the run should not go on. The engine already takes an approval of an empty list, so this is the panel's guard removed; it replaces the last part of decision 39 and the property B3 first explored.
66. **An acknowledgment carries a note of what was done,** asked for when a run that needs attention is acknowledged ([the last dialog](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-Dialogs)), and shown on the run with who and when. It is still on the index row and not an event, since a final state takes none (decision 22). The note is required, so that the record does not end at "may still exist".

Decisions 67 to 76 were made on 2026-11-29, when check C1 was taken up. The owner chose 67 to 71 and accepted 72 to 76 in the session, after two rounds of proposals on the board and two pieces of advice from a planning conversation, each checked against the code ([the editor, reviewed](#the-editor-reviewed)):

67. **Chosen by the owner: a recipe's page is drawn as the spine,** read-only ([Recipe](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-Recipe)): step cards on one line, a step's way out in a lane on the right, `finally` under a divider, the path chooser above, and the rail of decision 45 beside it. With a draft, the bar says so and offers "Edit the draft…". It replaces the table of decision 44. So the spine is one Component that M3 builds for this page and for nothing else yet; M4 makes it editable.
68. **Chosen by the owner: the editor is the spine** ([the draft](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderEditor), [ten steps](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderHandlers), [a gate and for-each](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderForEach)). A card has the step's name, its plain description, its block and what it touches. Steps that take the default failure share one dashed line to one ending; a step with its own edge has it drawn, and a failure path that several steps share is one card that says how many lead to it. A gate has its own shape and always shows where a denial goes. A step that runs for each item is a stacked card. Every path visibly ends. The table and its boards are off the board.
69. **Chosen by the owner: the step editor, the checks and publishing take no permanent space.** Selecting a card opens the step editor in a drawer ([a step selected](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderSelected), [wiring an input](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderSource)); the checks are a button in the bar that opens the same drawer ([a check fails](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderFailing), [wrong wiring](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderWiring)). A failing check's note is on the card at fault and its path is lit on the cards. The drawer behaves as the run list's preview does (decision 62).
70. **Chosen by the owner: one view of a recipe's data, in two places.** The selected card lists what it takes, and the cards that make those values say what they feed. For the whole recipe the lane switches from failure paths to values, one column a value, in line with the cards ([values](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderFlow)). The Data flow tab and its arcs are gone, as is a lifelines tab that was drawn beside them; the editor's tabs are Steps and Details ([Details](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderDetails)).
71. **Chosen by the owner: publishing is a drawer beside the spine,** not a dialog ([publish](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderPublish)). "Publish…" marks the changes on the cards and opens the drawer with the list of changes, the checks, what a run now touches, and the two buttons, the safe one with the focus. What decision 52 says it shows, and that the draft cannot be edited meanwhile, stand. The same marks can be shown without publishing ([changes since v3](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderChanges)).
72. **Accepted by the owner: a path is chosen by what happens on the main path,** on the recipe's page and in the editor ([a path chosen](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderPath)): all succeed, one choice for each step that can fail or be denied, and canceled. Each choice says how many of the validator's paths it stands for, since the rest differ only in whether a cleanup step fails or where a cancel lands: the drill's 27 paths are 3, 3, 3, 3, 3 and 12.
73. **Accepted by the owner: a path that is only being shown is lit by brightness; red is for a check that fails and a run that failed.** A walkthrough dims what is not reached and marks the step that fails and the ending it leads to. The moving dot is the text's color, not a new accent.
74. **Accepted by the owner: resources are columns beside the spine,** as the run's Resources tab draws them (decision 38), not a map of nodes that appear and disappear. A recipe's drawing never moves when it is played.
75. **Accepted by the owner: a path can be played, on the recipe's page first** ([the prototype](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-AltDot), which moves). A dot goes down the line from step to step and each step lights as it is reached, computed from the validator's path and nothing else. It always stands for a step on a computed path or, later, an event in a log. With reduced motion the path is lit and nothing moves. Lists and finished runs stay still. Whether M3 builds it is for M3's Part A; the prototype is CSS on the board, and Effect UI was not installed to try it.
76. **Accepted by the owner: a run's flow with replay, and a map of every resource, are under "Later"** in [the plan](../plan.md#later), with compact cards ([drawn, and parked](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-AltSpineCompact)) until a recipe needs them.

Decisions 77 to 80 were accepted by the owner later on 2026-11-29, from ideas the session and the owner's planning conversation each drew from the same references ([more from the references](#more-from-the-references)). None needs a board of its own:

77. **Accepted by the owner: the spine is an ordered list underneath.** A screen reader and the keyboard get the steps in order, each with its edges in words. That list, [the read-only fallback](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderReadOnly) for a recipe the spine cannot draw, and [the one column a phone shows](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderPhone) are the same list.
78. **Accepted by the owner: the spine's layout is a pure function** of a recipe, importing nothing from Effect UI, so that the app, a script and a page with no engine can all draw the same picture. Where it lives is for M3's Part A.
79. **Accepted by the owner: each recipe's spine is generated into the repository as an SVG,** with a test that fails when one is stale, as the recipe JSON Schema is kept today. A pull request that changes a recipe then shows the picture's change, and `docs/recipes.md` and the README take their pictures from the same script. Built once the spine exists, in M3 or after.
80. **Accepted by the owner: Aemeth's own index, archive and Worker carry an "Aemeth" mark wherever a resource is shown.** Drawn the next time the Resources tab or the start form is touched for another reason.

Decisions 81 and 82 were chosen by the owner the same evening, from proposals drawn that day:

81. **Chosen by the owner: a decision's consequence is marked on the timeline before it is made.** While a gate is open and Approve or Deny has the focus or the pointer, the rows that would run are marked "would run", those that would not are dimmed, and the endings are named ([Approve in focus](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunWaitingApprove), [Deny in focus](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunWaitingDeny)). For an approval both endings show: succeeded, and failed if a step that cannot be undone fails, with what that leaves. What comes next is `decide`'s; where a failure would lead is read from the recipe's edges and the blocks' declarations. **Each row says how many items it gave or would take,** following what is checked ("gave 12 stacks, 2 resources", "3 of 14 checked", "would run · 3 of 12 stacks"), on the resting board too ([a run waiting](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunWaiting)). What would happen is marked on the gate and the timeline and never in the step inspector, which shows only what a step received. On a phone the confirm dialog is the preview (decision 17). It adds to decisions 28 and 39 and changes nothing a gate can do.
82. **Chosen by the owner: a path can be stepped through on the recipe's page** ([stopped at step 2 of 5](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RecipeWalk), from "Step through" beside [the path chooser](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-Recipe)): previous and next from the keyboard, and on the step it has reached, what that step does on this path, from its block's declaration. Nothing runs. Stepping is what M3 builds; playing a path with a moving dot (decision 75) stays a proposal until its pause and its behavior under reduced motion are tried in real code.

83. **Chosen by the owner on 2026-11-29: "Start a run" opens a panel over whatever page is open,** in two steps: [the recipe](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-StartChooser), then [its inputs and what the run will touch](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-StartRun). The owner found the start page bare, and then found a panel on the recipe's page confusing: a button that says "run" landing under "Recipes". So the navigation does not move. The button starts something and is not a place; pressing Start lands on the new run, under "Runs", with its header in view.
    - **The panel is in the URL:** `?start` while a recipe is chosen and `?start=<recipe>` after, so a reload, Back and a link to "start this recipe" all work. A mark in the navigation for this one screen was drawn and turned down, since no URL could keep it.
    - **What it holds:** the recipe with when it last succeeded and a link to its page; which version runs, said plainly when a draft exists ("Runs v3, the published version. A draft of v4 exists and is not what runs."); the inputs; what the run will touch, with the plan's symbols; what it never does, in the recipe's own check; and the steps as a list that opens (decision 77's list).
    - **A Start that is unavailable says why beside the input at fault** (principle 7).
    - **It takes the slot of the list's preview or the run's step inspector,** and what it covered comes back as it was when the panel closes, by Esc, by Back or after Start.
    - **On a phone it is a full sheet,** as a step is in the editor.
    - It replaces the start page, the chooser that opened as a menu, the route `/recipes/:recipeId/start` and the first half of decision 64. Starting from a recipe's page or a row of the recipe list opens the same panel with that recipe chosen.
84. **Chosen by the owner on 2026-12-02: Approve is unavailable until something is checked,** on a gate with lists, and reads "Approve" with no count; its dialog still says how many items it approves. It overturns decision 65 and restores the last part of decision 39. To keep everything, the person denies. A gate with no lists is approved as before.
85. **Chosen by the owner on 2026-12-02: a button or link that acts carries no "…".** An ellipsis reads as something in progress and takes room, so it is kept only for text that is: "Sending…", "Reading the run…". A button that opens a dialog says so through the dialog, not its label.
86. **Chosen by the owner on 2026-12-02: on a run waiting at a gate, the bottom panel can be pulled up over the gate,** so that the run's tabs and the inspector have room ([raised](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-PullBoth), [on a phone](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-PullBothPhone)). A grip on its top edge snaps to resting, half and full, and is a separator that the arrow keys move; "Expand" and "Collapse" in its tabs bar raise it to full and lower it to rest. Raised, the gate is one line that keeps Deny and Approve. On a phone the panel is a bottom sheet with the same grip and button. Chosen over a grip alone and a button alone, both drawn on the "Proposals" page the same day. **Added by the owner the same day, after trying the build:** while the grip is held the panel follows the pointer, no higher than raised and no lower than at rest, its bottom staying on the page's; within 40 pixels of a stop it is pulled onto it, at once, so that each stop is felt (the owner keeps this); let go, it slides to the nearest stop in 150 ms, or jumps with reduced motion. At every height and while held, the gate keeps 12 pixels above the panel and its own padding and border, and on the raised stop it is its one line. Built without a board, since it shows only during a drag. Guide lines at each stop were built first and the owner turned them down for these magnetic stops; if these do not suit either, the drag has neither.

## Part B: the run view

The design of M3's screens. One session. *The owner reviews the mock-ups.*

**Where its results are:**

- [The design board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg), an artifact: a Foundations page (the seal, the states, the type and the tokens in both themes) and a Run view page (the run list, a run waiting for approval, a run that needs attention, the same run by its resources, a run in progress over 212 items, a run that succeeded as its event log, the header in every state, the three decisions, the recipe list, a recipe, the start form). Each screen has the theme and the chips' style under its Tweaks button.
- [../design/tokens.css](../../apps/web/src/styles/tokens.css): the color tokens, which the board is built from and M3 takes as it is. `bun run contrast` checks them.
- [../design/run-view.md](../design/run-view.md): the API as Schemas, where each screen's fields come from, the routes, the Components with their Schemas and updates, their state diagrams, and the wording.

### B1: the visual system and mock-ups

- The tokens as one CSS file in `docs/design/`, which M3 takes as it is. The mock-ups on an artifact design board, as the owner asked, built from that file: the run list, a run in each of the nine states with its sub-badges, the gate panel with and without values to approve, the cancel dialog, the recipe page and the start form. Both themes. A few typefaces set side by side on the same screens (decision 15). The seal.
- The board is the design. It is cited by its link and the artboard's name, and read live through the artifact tools when a part needs it. No screenshot or export of it is kept in the repository. *Changed in Part B: the first plan kept a screenshot of each reviewed screen, which the owner dropped.*
- **Shown to work by:** a script that computes the contrast of every text and fill pair in the token file and fails under 4.5:1 for text or 3:1 for a control's edge; the owner's choice of typefaces, and the owner's review of the board.

### B2: the API the screens need

- The request and response Schemas of the additions in the table above, written in [../design/run-view.md](../design/run-view.md), with the index's change.
- **Shown to work by:** the Schemas compiling in the scratchpad against core, and each screen's every field traced to a route or to a function of core.

### B3: Components and their Schemas

- For `App`, `RunListPage`, `RunPage`, `EventLog`, `GatePanel`, `CancelRun`, `RecipeListPage`, `RecipePage` and `StartRunPage`: Props, Model, Messages, events, queries and Commands, written in [../design/run-view.md](../design/run-view.md).
- **Shown to work by:** every Schema compiling in the scratchpad against the pinned snapshot, with `update` written and the views as stubs; and `Story.explore` over `GatePanel` and `CancelRun` finding no state that has no way out.

### B4: state diagrams and wording

- A state diagram for each Component with a Model, and for the app's identity. The wording for every `RunState`, `Track`, `RejectionReason` and API refusal.
- **Shown to work by:** the wording written as records typed over core's own literals, so that a state, a track or a reason with no wording does not compile; and every Message of B3 appearing on a transition. *Changed in Part B from "a script that reads core's literals": the compiler does the same check, and M3 keeps it by writing the wording the same way.*

### Advice from the owner's planning conversation, researched

On 2026-11-28 the owner brought a list of products to take layouts from, with two wireframes. Each product's documentation was read before anything was taken. The documentation supports less than the list claimed, and two of its claims do not hold.

| Advised | What its documentation says | Taken |
|---|---|---|
| Trigger.dev's run page: a tree of steps beside the selected step's details | Runs have attempts, each with a status and an output or an error; a run log "of logs, traces and spans". The page's layout is not described | The idea, as the wireframe drew it: decisions 28 and 29 |
| GitHub Actions: a banner on a run that waits for review | "If the run requires review, you will see a notification for the review request", with **Review deployments**, then **Approve and deploy** or **Reject**, and a comment | Decision 28. Aemeth's adds what GitHub's lacks: what each answer will do |
| Temporal: the event history in several forms | Four views of one history: Timeline, All, Compact and JSON | Decision 30: two views, the timeline and the event log |
| Stripe's payment page: summary, timeline, details | Its documentation confirms a Timeline on the page and little else | Already the order of a run's page |
| Linear: a left navigation, grouped lists, a command menu | Grouped lists with a count on each group's header; an Inbox as "your notification center" | The pinned "Needs you" group is this already. The left navigation and the command menu are not taken: decision 31 |
| Windmill's flow editor, "a vertical list of steps" | **It is a graph on a canvas,** not a list. Its for-loop has an iterator, "skip failure" and a limit on side-by-side runs; its error handler is one special step; a step's inputs are picked with a "plug" from earlier results | For Part C: the for-each's settings and the picker, not the canvas |
| Pipedream's builder, for wiring inputs | A filterable tree of what is in scope opens under a field. **Pipedream's workflows are being shut down** (no new signups; closing 2027-03-31) | For Part C: the picker's shape only |
| VS Code's Problems panel | A count of errors and warnings in the status bar that opens a panel listing them | For Part C: the checks panel |

The wireframe's header read "track: normal". The board never showed that: a track is shown only as "cancel requested" or "handling a failure", and `Normal` has no badge (the wording table in [../design/run-view.md](../design/run-view.md)).

### What a recipe does to resources

On 2026-11-28 the owner brought a second piece of advice: show the strength of the stack from the side of infrastructure as code, as what a recipe does to resources. It was checked against the code, drawn as proposals apart from the Run view page, and then decided by the owner (decisions 38 to 42).

Checked against the code, the advice holds:

- **Core already computes it.** For every path the validator builds what each step touches and where that value came from, traced through the recipe's wiring, and what each step creates with its lifetime (`PathView` in `packages/core/src/validate/view.ts`). The invariants are written against it. It is not exported: `validate` returns the paths and not their views.
- **The record blocks declare no effect,** though each writes Aemeth's index (a gap M1 recorded). The reasons an ordinary `Writes` cannot say it were read in the code and are as the advice gave them: `Writes` names one of the block's inputs and the index is not one; a block that writes cannot claim `NothingToUndo` (`blockSpecProblems`); and as `NoUndo` it would fall under the always-on `IrreversibleOnlyAfterApproval`, which a record step in `finally` on a denied or canceled path cannot meet.
- **The symbols are not colored.** A plan of infrastructure prints creates in green and destroys in red, and here those two colors mean a run succeeded or failed.

A third view, where each value came from drawn as a graph, is for Part C with the builder.

### Found while building Part B

- **Two things the board said of undo were not so,** found when the recipe's page was held against the blocks' declarations. No step of the restore drill has an undo: `d1.createTemporaryDatabase` declares `NoUndo`, and what it creates is destroyed by `destroyTemp` in `finally`. The recipe's page had said "Undo: destroy it", and the cancel dialog had said the step would be undone. Both now say what the declarations say. A mock-up is written from the declarations from here on, not from what a block's name suggests.
- **The recipe's page had four checks and the recipe has five:** three it declares (`NeverWritten`, `CleanedUp`, `RequiredForSuccess`) and the two that are always on.

- **The board shows one run in two loud states and every state's header,** not a whole run page for each of the nine states: [the header board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunStates) has each chip, its sub-badge and the line under it. The gate panel is shown with values to approve; one without is the same panel with no lists.
- **The timeline's derived view was not written as a type.** The field table in the run view document says what it is computed from. Its shape is better settled against the real `validate` and `decide` in M3's Part A than guessed here.
- **A query with no arguments still lists `args`,** as `args: () => ({})`.
- **A final run that needs attention would stay pinned for good** (decision 22).
- **The index knows less than the first mock-up showed** (decision 25).
- **The board was first built unseen, and a render found what that cost.** From the review on 2026-11-28 the board is generated by a local script and rendered with headless Chrome, in both themes and at a phone's width, before it is published. The first render found two frames that clipped their content, a table header out of line with its rows, a badge on the run list that the index cannot supply, and that a waiting run's approval came after its timeline on a phone. All are fixed on the board.
- **The Foundations page is one artboard,** [States and tokens](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-Main): the seal, the states, the type and the tokens in both themes. The artboards that compared four type options and six logos were removed once the owner had chosen (decisions 15 and 21).
- **A decision's safe choice has the focus** when its dialog opens: "Go back" or "Keep running", never the button that commits.
- **The icons on the board are stand-ins,** drawn for the board. The Tabler set is drawn in M3.
- **Typefaces load from Google Fonts on the board only,** and Helix Mono from two files uploaded to the board (regular and medium, SIL Open Font License 1.1, from its repository). Aemeth serves its own (decision 15).
- **The `Cancelled` state reads "Canceled" to the user,** in American spelling; core's tag is unchanged. The owner confirmed it.
- **The Run view page of the board is kept as it stands,** the owner said on 2026-11-28, until a firm decision changes or removes a design. *Four have since: decisions 67, 81, 82 and 83.* The owner also confirmed the type (decision 15) and the direction of the layout (decisions 32 to 37) on seeing them, and closed B1 later that day.

## Part C: the builder

The design of M4's screens. Started on 2026-11-28 in the same session as Part B, at the owner's word, with B1 held open. *The owner reviews the mock-ups.*

**Where its results are:**

- The "Builder (M4)" page of [the design board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderEditor): the recipe list with drafts, and the editor as a spine in fifteen boards, listed in [../design/builder.md](../design/builder.md). *Redrawn on 2026-11-29 (decisions 67 to 76); the table it was first drawn as is off the board.*
- [../design/builder.md](../design/builder.md): what the list editor can draw, the screen, where each kind of validation failure shows, the API and its tables, the editor Component with its Messages and update, its two state diagrams, and what was explored.

### C1: mock-ups

- On a new page of the same board, "Builder (M4)", as the owner chose: it shares the Foundations page, the app's frame, the generator and the render check.
- The recipe list with drafts and versions, the editor (the main path, each step's failure path, the `finally` list), the step editor with its five kinds of binding and for-each, the checks panel with a failing path lit in the step list, and the publish dialog.
- **Shown to work by:** the owner's review, and B1's contrast script still passing.

### C2: Components, Schemas and the API

- `RecipeEditorPage`, `StepList`, `StepEditor` and `PublishDialog`; the draft as Model; how a `Violation`'s path maps to steps in the list. The routes and tables that drafts, versions and publishing need.
- **Shown to work by:** the Schemas compiling in the scratchpad with `update` written, and each of core's `ValidationFailure` cases having a place on the screen.

### C3: state diagrams

- A draft from new to checked to published, the editor's own states, and publishing refused.
- **Shown to work by:** every Message of C2 appearing on a transition, and `Story.explore` over the editor finding no draft that can be published with a failing check.

### Found while building Part C

- **Every recipe is the same shape,** read from all seven files, which is what lets a list stand for a graph (decision 47).
- **The editor is one Component in the sketch,** `RecipeEditor`, with the step list, the step editor and the publish dialog as views of its Model. The spec had named four. The draft is one document that all of them edit, so one Model owns it; M4 splits off whatever needs a Model of its own.
- **What a gate approves is not tied to what it showed, and that is a safety rule, not a display detail.** `gate.approveDestruction` takes `stacks` and `orphans` and gives `approvedStacks` and `approvedOrphans`; nothing in the declaration says which output answers which input. The engine's `approve` checks that the outputs have the declared names and types (`OutputsDoNotFit`) and nothing more, so an approval sent to the API can name a stack the gate never showed, and `DestroysOnlyApproved` still holds, since it reads the recipe and not the values. "Nothing you uncheck is touched" is true only if the approved values are drawn from the shown ones. For M3's Part A, as its own item: the gate's declaration says which input each output is drawn from, and the engine refuses an approval whose values are not all among that input's. No invariant changes. Recorded in [../design/builder.md](../design/builder.md#not-settled-here).
- **A review of the board on 2026-11-28 found three faults on the builder page,** all fixed: the gate in the gradual release showed no denial (decision 53); its steps were numbered 1 to 6, "a" and 9 (decision 54); and the step editor on the failing draft said a Finally step destroys the temporary database, which that draft had removed. It now says what the draft's checks say.
- **Five of the editor's Messages have no update written:** clearing a binding and the three for-each ones return the Model as it is, and the edits they stand for are declared and not written, with five more. The two that are written, removing a step and setting a binding, were enough to explore publishing.
- **The Details tab is not drawn:** the recipe's title, description, inputs and declared checks.
- **The data-flow view is arcs beside the step list,** not a graph on a canvas: from what makes a value down to each step that takes it. It is the third view from the advice on resources, and the same data a canvas would edit later.
- **The board is renamed** "Aemeth: design board", since it now holds the builder too.

### The run's page, reviewed

A review the owner brought on 2026-11-28 found these on [a run waiting for approval](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunWaiting). All are fixed on the board.

- **A count that did not add up:** the list's header said 12 stacks, and under it five rows showed above "6 more below". The sixth row was hidden by the list's own scroll. A count of what is "below" cannot be right once a list scrolls, so the line now says to scroll to see all 12. Built, every number on the gate comes from the one list.
- **"Nothing you leave unchecked is touched" was gray, at the end of a paragraph.** It is what lets a person trust the approval, so it has its own line at full weight, and the approve dialog says it again.
- **"Cancel run…" was a red button over an open gate.** While a gate is open it is a plain, quiet button, and its dialog says how it differs from a denial: a denial is a decision recorded on the gate and the run ends as failed; a cancel stops the whole run, which ends as canceled; `record` runs either way ([the fourth dialog](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-Dialogs)).
- **The step inspector showed "12 stacks, 3 checked" under Input.** The step was given 12 stacks; the three ticks are a choice not yet sent. Input shows only what the step received. A run's page never mixes what happened with what is about to be done.
- **Nothing checked** was not drawn, and the panel refused to approve it, so "keep everything" could only be said by denying, which ends the run as failed. The owner chose to allow it (decision 65), and it is drawn ([nothing checked](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunWaitingNone)).
- **The needs-attention alert named a database to delete by hand and nothing else.** It now has a copy button beside the name and offers an Environment cleanup run, which lists resources with no owning stack ([a run that needs attention](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunAttention)). Whether that recipe's listing would find a drill's leftover database is not settled: the block is declared and not built, and its `olderThan` may leave out something made today. For the milestone that builds it.
- **Acknowledging left no account of what was done** (decision 66).
- **"Failed 3 times and was not retried again"** reads "failed after 3 attempts". The error beside it said it could not be retried, on a step that was retried twice; it says it can.
- **Inputs read as a phrase.** They are written as `name = value`.
- **Block ids were cut short in the timeline.** The timeline names the step only; the block is in the inspector and on hover.
- **One tab had a count and its neighbors had none.** No tab carries a count.
- **The approve dialog said four items** where the board had three checked. It says three.

[The sheet of a run's header in each state](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunStates) was drawn again to add how the state reads in a list, and what the header's corner offers. It shows two things the pages did not: the index has one state, Running, for a run that has not started a step, is undoing or is finishing, so a list says "Running" for all three; and a cancel is offered only while the main path runs or waits at a gate, which is when core takes one.

One point needed no change: once a gate is answered its panel is gone, the gate is a row of the timeline, and the header says who approved and when ([a run in progress](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunForEach)).

### An idea to draw when the builder is reviewed

*Drawn on 2026-11-29 and chosen by the owner: decisions 67 to 71. What follows is the idea as it was brought.*

The owner brought this from a planning conversation on 2026-11-28, to be drawn beside the current editor on a Proposals page when check C1 is taken up. It changes the editor's layout and not its model: the picker that says why each source fits, "the checks have not run yet", the lit failing path, the publish dialog's diff and its guard on removed checks all stay.

1. **A spine, not a table.** Steps are cards on one vertical line. On a card the step's name is largest, its plain description next, and the block's id small and muted; what it touches is small chips on the right. The recipe's shape shows before any text is read.
2. **Branches leave the spine.** Failure paths sit in a lane to the right. A shared failure path such as `rollBack` is one card that every step points to ("fails → rollBack" on each, "← from N steps" on the target), not a row under each. Endings are drawn as terminals ("ends, succeeded", "ends, failed · undo skipped"), so every path visibly ends. A gate has its own shape and always shows where a denial goes.
3. **Finally is a section below the ending,** under a divider that says it always runs, after any ending: the same position it has in a run's timeline.
4. **Selecting a step shows where its values come from, in place,** and the Data flow tab goes. The selected card lists what it takes ("previous ← plan"), and the card that makes a value lights up with what it feeds. If a view of the whole recipe's data is still wanted, it is lifelines, one column a value, as the Resources tab draws resources.
5. **The step editor and the checks take no permanent space.** The step editor is a drawer that opens when a card is selected. The checks are a status in the header ("8 checks hold", "2 checks fail"); a failing check's note appears on the card at fault, and the whole list opens on demand.

To settle when it is drawn, noted by the session and not part of the idea:

- Whether a spine with a side lane holds a recipe of ten or eleven steps, which `gradual-release` and `schema-migration` are, without scrolling the lane out of step with the spine.
- Reordering by keyboard and by drag on cards, which the table gets from the kit's `SortableList`.
- That a check's failing path is still shown in full when the checks panel is closed, since the path is the explanation.
- The drawer is the run list's preview pattern (decision 62), so the two should behave alike.
- A gate's denial is already always shown (decision 53); the spine would draw it as an edge.

### The editor, reviewed

Check C1 was taken up on 2026-11-29.

**Brought up to date first.** The builder's boards were held against the settled Run view. The frame, the navigation and the marks were current, since they come from shared code. Three things were not:

- **The recipe list** was still the table that decision 58's layout replaced. It is now the Run view's list with a "draft" mark on a recipe and "New recipe…".
- **The builder's recipes contradicted the Run view's and the files.** The editor showed `aemeth-restore-drill` as a draft of v4 that adds `checkArchive`; that recipe is at v1 and has the step. The draft is now `restore-drill` v4, based on the v3 the recipe's page shows. Gradual release was "not published" and is v1; its draft is v2.
- **Numbers on the boards were not computed.** The gradual release was drawn with eight of its ten steps, and the path counts were guesses: core's `validateDocument` gives 27 paths for `restore-drill`, 33 for the drill of Aemeth's index, which the v4 draft matches step for step, 66 for the gradual release and 24 for the environment cleanup. A count on a board is now the validator's or is not given.

**Then two rounds of proposals,** on a page of their own. The first set the spine beside the table with its step editor as a drawer, and drew Details and a lifelines tab. The owner found the spine far better and made it the base. The second built seven ideas on it: a path chosen, adding a step, a gate with for-each, changes since the published version, compact cards, values in the lane, and the recipe's page as the same drawing.

**Advice from the owner's planning conversation, checked.** Two documents, both held against the code before anything was taken:

| Advised | What the code says | Taken |
|---|---|---|
| One picture with three sources: the recipe, the validator's paths, a run's log | Each entry of a path's view has its step, outcome, block, what it touches with where each value came from, and what it creates (`PathView`). Enough to caption every step. It is not exported yet, which is already on M3's list | Decisions 67 and 75 |
| A selector of paths, with 13 paths for the drill and 31 for the release | The counts were this session's own guesses, since corrected: 27 and 66. Most paths differ only in a cleanup failing or where a cancel lands | Decision 72 |
| Monochrome, with state colors on chips only | A failing check already lights its path red, and red for failed is decision 1 | Decision 73 |
| A resource map whose nodes appear and disappear | The same document asks that nodes never jump; the run's page already draws resources as columns | Decision 74 |
| A Flow tab with replay on a run's page; a map of every resource | Replay is under "Later" already, and the Run view is kept as it stands | Decision 76 |
| In the block picker, run the validator on each block placed at that point | A step just placed has inputs that are not set, so validation stops at the wiring stage and no invariant runs. A check's verdict depends on what the step is given: `d1.applyMigration` holds on the run's own temporary database and fails two checks on `production` | The picker says which blocks fit and that the verdict depends on the input ([adding a step](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderAdd)). Marking each source in an input's picker with the checks it would fail is for M4's Part A |
| Cloudflare's product icons on nodes | Icons are about sixteen from Tabler's outlines | Not taken |

**States drawn once the spine was the editor:** [wrong wiring](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderWiring), where the checks have not run; [a recipe the spine cannot draw](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderReadOnly), opened read-only with the reason (decision 47); and [the editor on a phone](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderPhone), one column with no lane.

**Not settled:**

- **Reordering** is a grip on each card; dragging and the keyboard are not drawn. The table had them from the kit's `SortableList`.
- **A draft of a recipe whose blocks are not built** can be drawn (the gradual release is one). Whether it can be published is for M4's Part A.
- **The editor on a phone** shows the steps and the checks. How much editing a phone gets is not decided; a failure path of its own has no place in one column yet.
- **The recipe list's preview** does not show a draft: who saved it, when, and whether its checks hold.
- **The references the advice came with** (a screen recording and two sheets of frames from it) were in `docs/private/`, which is not committed, and were removed when the session closed on 2026-11-29. The board is the record.

### More from the references

On 2026-11-29 the owner asked the session and the planning conversation, separately, what else the references behind decisions 72 to 76 could give Aemeth. The two lists met on two ideas and were then checked against each other and the code.

**Drawn as proposals, then chosen:** a decision's consequence before it is made, with counts on the rows (decision 81), and a path stepped through (decision 82). The path played is still a proposal ([the prototype](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-AltDot)).

**Still proposals on the board, 2026-11-29:**

- **The path played, reworked at the owner's word** ([the prototype](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-AltDot)). The dot crosses the gap between two steps and stops at the next step's edge; it never passes under a card. The edge then lights softly from where the dot met it, round the border both ways to where the path leaves (the foot of the card, or its side where a failure edge starts), and fades back once the path has moved on, so that nothing stays lit but the step's own words. The failing step's edge lights in red. Pause works on the board, and with reduced motion nothing moves and the path is lit. Seven looks for the edge were tried on the board: a solid outline, a wide halo, three kinds of light traveling round the border, and a dot that rode the edge the shorter way. The owner kept this one: the traveling lights raced on the long side or read as a game, and a soft outline that fades says "this step, now" and no more. Whether M3 builds it is still Part A's (decision 75). A second version is kept beside it for a later choice ([the variant](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-AltDotShadow)): the same edge, with the card glowing once as the edge is drawn, rising with it and gone when it has faded. The owner asked on 2026-11-29 that both stay on the board.
- **Found on the board:** a board in the first place of a canvas page does not animate, and the same file animates anywhere else. A still board is kept there. Switching a board's theme with its Tweak also stops its animation for a while. Both are the board's behavior and not the design's: the same pages animate in both themes when rendered by themselves.
- **"Start a run" as a panel** was a proposal here and is now decision 83.

**Checked, and where each went:**

| Idea | What the code says | Where it went |
|---|---|---|
| A page with no login where a recipe is edited, checked and played in the browser | Core and the block declarations are pure, so nothing stops it, and [decision 0006](../decisions/0006-auth.md) is about a deployed engine. The editor is designed around the engine's API for drafts and the catalog, so it is not free, and it is a new public surface | Later |
| How long each step usually takes and how often it fails, on the recipe's cards | The index holds neither (decision 25). It means reading many logs or adding to the index. One way: work the figures out when a run's log is archived and keep them in a table of their own, which adds one write at the end of a run and a backfill | A question for M3's Part A |
| A history for each resource: every run that touched it, and how | The index has no record of which run touched which resource | Later, with the map of every resource |
| No recipe may destroy a resource of the Aemeth stage that runs it | A recipe's targets are given when a run starts, so the validator cannot see them: it would be the engine refusing a start, not an invariant. Recipes 3, 4 and 5 exist to change Aemeth's own Worker, index and tokens. [Decision 0008](../decisions/0008-out-of-band-path.md) covers the risk by having production operate staging first | A question for the milestone whose recipe first destroys something of Aemeth's own. The labeling half is decision 80 |
| Two runs of one recipe on one spine | It needs a run drawn on the spine | Later, with replay |
| A recipe drafted from a description | It needs the API for agents | Later |
| Branching on data, as one reference draws it | A step's outcome chooses the next step; data never does. That is why every path can be walked | Not taken |

### The layout review

After Part C the owner found the full-width run list busy and asked for other layouts, keeping the left navigation and giving it more to do. Five were drawn on a "Proposals" page of the board, with the same runs in each: a quiet table of limited width (A), a panel for each group (B), a narrow list of two-line rows beside a large preview (C), a table whose routine successes fold (D), and E, which the owner asked for as D's rows under B's "Needs you" card with C's preview as a panel that opens and closes. Seven ways to mark the current page in the navigation were drawn side by side. The owner chose E and the seventh mark, and on 2026-11-28 asked for E to be moved into the Run view page. Decisions 56 to 63 record it; the Proposals page and the boards that lost are gone from the board.

Every board now has the new navigation. The run's page, the recipe's page, the start form and the builder's screens keep their own layouts inside it, and are reviewed next.

## Part D: close

### D1: what outlives the session

- One pass over every document for American spelling, as the owner chose, kept apart from the design changes.
- A decision record for the UI's architecture and visual system. M3's and M4's sections in [../plan.md](../plan.md) gain what this session added to them. [../versions.md](../versions.md) and the README's status are brought up to date.
- **Shown to work by:** each thing the session must produce traced to its section here, and `bun run check` passing.

### What the session had to produce, and where it is

| It had to produce | Where |
|---|---|
| The screen list | [Screens and routes](#screens-and-routes), and the board's "Run view (M3)" and "Builder (M4)" pages |
| The Components of the run view, with their Model and Message Schemas | [The tree](#components); [../design/run-view.md](../design/run-view.md), "Components" |
| The Components of the builder, with their Schemas | [../design/builder.md](../design/builder.md), "The editor" |
| Their state diagrams | [../design/run-view.md](../design/run-view.md), five diagrams; [../design/builder.md](../design/builder.md), "Saving" and "Publishing" |
| The visual system | [Visual system](#visual-system), [../design/tokens.css](../../apps/web/src/styles/tokens.css) and the board's "Foundations" page |
| What M3 adds to the engine | [The table](#what-m3-adds-to-the-engine) |
| What outlives the session | [Decision 0013](../decisions/0013-ui-architecture-and-visual-system.md), and M3's and M4's sections in [../plan.md](../plan.md) |

### The board, checked at the close

On 2026-11-29 the board's generator was run again and its output compared with the live board: every artboard's content matched, so the generator is the source of all 44. The text of every artboard was then read against the decisions above, against the other artboards, and against the recipe files and the block declarations. The decisions and the boards agree. What did not agree was the sample data, in fourteen places, all fixed in the generator, rendered in both themes and published:

- **A destroy block was said to have nothing to undo.** `d1.destroyDatabase` declares that it cannot be undone, and [a run that needs attention](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunAttention) now says so. It is the kind of fault Part B found twice: wording written from a block's name and not its declaration.
- **A check's outputs were invented.** [The event log](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunLog) gave `verify` three outputs; `d1.checkAgainstExport` gives one, `rowsCompared`, as the builder's values lane already said. The event's time was also a day early for a run dated "yesterday".
- **`workers.shiftTraffic`'s undo was named as itself.** It is `workers.rollBack`, on [the compact cards](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-AltSpineCompact).
- **A for-each that could not have happened.** [The run over 212 items](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunForEach) showed an item waiting on a retry while a later batch ran, and two items that each took 36 seconds inside a step 50 seconds old. The engine runs batches of four and starts the next when the last has ended ([M2 decision 22](m2.md#decisions-made-in-this-spec)), so a retry holds its batch. The step is now 3 min 49 s old with three items that failed for good, and its counts still add up to 212. An item counted as failed and as done while it was still retrying is gone with it.
- **Two clocks on one list.** The run list showed a run 1 min 12 s old started at 14:06 beside one 3 min 40 s old started at 14:02. The running run now starts at 14:01, and the folded line of 14:05 sits above it, since a fold stands at the place of its latest run.
- **Two runs with one id,** in the run list: the last six characters were the same on a run of yesterday and one of Nov 26.
- **"5 of the last 6 succeeded"** on the recipe's page, its preview and the start panel, where the run list shows four of the drill's last six: one failed and one needs attention. The six marks now show both.
- **A run's input shown as a name** in the run list's preview, where the start panel takes a database's id and every other board shows one.
- **A header that could not be the drill's.** [The sheet of headers](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunStates) said "step 3 of 4" of a recipe with six steps, and "3 steps undone" of a failed `verify`, in a recipe where no step has an undo. That line is now a gradual release whose `rollBack` failed, which is the one way a run of today's recipes ends with three steps undone. Two lines named a step `check` that the gradual release calls `check50`.
- **A cleanup that ended after its run.** `destroyTemp`'s times on the attention board put `record` one second past the run's end.
- **Three drafts drawn and two counted.** The builder's recipe list marked two recipes as having a draft; a third, of the environment cleanup, is [drawn](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderForEach).
- **Three changes listed and four made.** The draft of v4 adds two checks, as the Details tab says; [the changes](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderChanges) and [the publish drawer](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderPublish) listed one.
- **One check, two answers.** The Details tab said `IrreversibleOnlyAfterApproval` bears on no step; the recipe's page names `restore` and `destroyTemp`. Details now agrees.
- **A version published before runs of the one before it.** Details dated v3 to Nov 21, and the run list has runs of v2 on Nov 26 and 27. v3 is now dated Nov 27, between the last run of v2 and the first of v3.

**Left as it is, and why:**

- **[The read-only recipe](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderReadOnly) is an eighth recipe, `nightly-restore`, that no list shows.** It is a draft with no published version, and the recipe list has no place for one yet. That place is a design question, not a slip in the data, so it is on M4's list in the plan.
- **The run view's recipe list shows no drafts and the builder's does.** The first is M3's screen, which has none.
- **The phone's waiting run has no counts on its timeline,** which decision 81 would give it. Decided and not drawn; on M3's list.
- **Two proposals are still open** on the "Proposals" page: the path played, in two versions, and compact cards.

### The spelling pass

Every tracked Markdown file was passed over for American spelling: "canceled" and "canceling" in prose, "afterward", "toward", "traveling", "serializes", "honors" and "authorized". Core's `Cancelled` tag and every other identifier are unchanged; a state table's label now reads "Canceled", as the user reads it. Code comments and test names were not part of this pass.

## Closed

Closed on 2026-11-29. The "Active milestone" section of [../plan.md](../plan.md) as it stood, with its links pointed from this file.

### Active milestone: Design session, the UI

Opened 2026-11-26, after M2 closed. Unnumbered, in four parts. What it must produce is under [Design session](#acceptance-criteria) below; the spec is [milestones/design.md](design.md).

**Why:** M3 builds the run view and M4 the builder on Effect UI ([decision 0011](../decisions/0011-effect-ui.md)), and both need their Components, their Model and Message schemas and their screens decided before code. The engine's API and its run states, which the screens show, are settled by M2 ([decision 0010](../decisions/0010-engine-run-model-and-stages.md)).

**What it sets up:** the screen list; the tree of Effect UI Components for the run view and the builder, with each one's Model and Message schemas and its queries; their state diagrams; the visual system; and what M3 must add to the engine for the screens ([the spec's table](design.md#what-m3-adds-to-the-engine)).

**Left out:** any UI code (M3 and M4). The mock-ups are on an artifact design board; it is cited by link and artboard name and no copy of it is kept in the repository. The tokens are in `docs/design/`.

**Split into parts,** one session each:

- **Part A: research and spec.** Effect UI's current API, a spike of a polled run view on core, what the engine does not yet give the UI, and the owner's design brief. Closes A1.
- **Part B: the run view.** The visual system and mock-ups of M3's screens, the API they need, their Components with Schemas, and their state diagrams. Closes B1 to B4. *The owner reviews the mock-ups.*
- **Part C: the builder.** The same for M4's screens. Closes C1 to C3. *The owner reviews the mock-ups.* Started on 2026-11-28 at the owner's word with B1 held open: the owner has more to say on the Run view and will ask for other views of some panels.
- **Part D: close.** A decision record, and M3's and M4's sections brought up to date. Closes D1.

**Done when:**

- [x] **A1. The spec is written,** with its findings, decisions flagged for the owner, and the later parts with their groups added here. *2026-11-28. [milestones/design.md](design.md). Effect UI was installed at snapshot `ce02e79` in the scratchpad and its `AGENTS.md` read. A spike of a run view on it and on `packages/core` type-checked with `effect-tsgo tsc` and passed three tests under Vitest 5.1.2 (a Story, a Scene and a Play): in the Play a query polled every 2 seconds, showed an approval at once and stopped once the log replayed to a final state, which answers M2 gap 7 without WebSockets. Eight things the engine does not yet give the UI were found, a route that lists runs among them. The owner accepted decisions 1 to 4 in the session, and decision 10 (who started a run, a new optional field on `RunStarted`). The "throwaway sketches from planning" were not found in the repository: `docs/archive/intro.md` has none of the UI, and the owner's brief stood in for them. `bun run deps` showed ten dependencies behind; none was moved.*
- [x] **B1. The visual system is checked and the mock-ups reviewed:** a script computes the contrast of every pair in the token file and fails under 4.5:1 for text or 3:1 for a control's edge, the typefaces are chosen from a few set side by side, and the owner has reviewed the mock-ups of M3's screens in both themes. *2026-11-28. The tokens are in [design/tokens.css](../../apps/web/src/styles/tokens.css) and `bun run contrast` passes its 56 pairs (and failed on a planted pale gray and on a token in no pair); [the board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg) is up with nine artboards in both themes and four type options: IBM Plex, Inter with JetBrains Mono, Helix Mono throughout, which the owner asked for in place of Geist, and Helix Mono with IBM Plex Sans for prose at 13px. The owner chose Helix Mono with IBM Plex Sans for prose (decision 15), and found the boxed state chips heavy in it, so the board now shows quiet ones (decision 26). The board was then reviewed against renders of every artboard in both themes and at a phone's width, which found and fixed two clipped frames and four smaller faults; succeeded and failed were given different lightness so that they stay apart for readers who cannot tell red from green (decision 27); and five other logos were drawn beside the current seal, which the owner kept (decision 21). After advice the owner brought from a planning conversation, each product it named was researched and a run's page was laid out again: the gate across the top, then the timeline or the event log beside a step inspector (decisions 28 to 31), with a new artboard of a run that succeeded. The Foundations page was then cleared of the type and logo comparisons. The layout was then held against screenshots of Temporal, Linear and GitHub, and Inngest's description, and rebuilt for a production's worth of data: a full-window frame with a left navigation, dense rows, a run list grouped by day and loaded by a cursor, a timeline on a time axis, a for-each of 212 items that folds, and an event log with filters that opens a row to its JSON (decisions 32 to 37). The owner then chose the quiet chips, confirmed the type and the layout's direction, and asked that the Run view designs be kept as they stand. After a second piece of advice, on showing what a recipe does to resources, the owner accepted a Resources tab, the plan of a run, a `Records` effect for the record blocks, a gate's list that starts unchecked and "Elapsed" in the header (decisions 38 to 42); all are on the board. The recipe's page was then rebuilt on advice the owner agreed with, and a recipe list added (decisions 43 to 46); holding the page against the blocks' declarations found two statements about undo on the board that were not so, now corrected. After Part C the owner asked for other layouts of the run list; five were drawn on a Proposals page, and the owner chose the fifth and a new mark for the current page, which were moved into the Run view page on 2026-11-28 with the recipe list in the same frame (decisions 56 to 64). The run's page was then reviewed: nine faults were fixed on the board, a gate may be approved with nothing checked, and an acknowledgment carries a note (decisions 65 and 66; [the spec](design.md#the-runs-page-reviewed)). `bun run contrast` passes its 56 pairs. The owner closed the check on 2026-11-28, and three boards were drawn after: a run's page on a phone, the recipe chooser, and the sheet of every state's header again. No screenshots are kept: the board is cited by link.*
- [x] **B2. The API the screens need is written as Schemas** that compile against core, and every field of every M3 screen is traced to a route or to a function of core. *2026-11-28. [design/run-view.md](../design/run-view.md), "The API" and "Where each screen's fields come from". The Schemas compiled with `effect-tsgo tsc` in the scratchpad against `packages/core`. Tracing the fields found two the index cannot give: a run that needs attention has no way to leave the pinned group (decision 22, which the owner accepted: it is acknowledged on its index row), and "3 steps undone" is not on a row of the list (decision 25).*
- [x] **B3. M3's Components have their Schemas,** compiling against the pinned snapshot with `update` written, and `Story.explore` finds no state of the gate panel or the cancel that has no way out. *2026-11-28. Nine Components in [design/run-view.md](../design/run-view.md), compiled against Effect UI `ce02e79` with no error. `Story.explore` closed on the gate panel and on the cancel: every reachable state was reached, and a decision is in flight exactly while the Component says it is submitting. A guard taken out of the cancel's confirm, so that a second press sent a second cancel, failed the search. The gate panel's guard against approving with nothing checked was later removed at the owner's choice (decision 65), and the search still closes. Five tests passed in the scratchpad under Vitest 5.1.2. The timeline's derived view was left for M3's Part A, against the real `validate` and `decide`.*
- [x] **B4. M3's state diagrams and wording are complete:** a state, a track or a reason of core with no wording does not compile, and every Message of B3 is on a transition. *2026-11-28. Five diagrams and the wording tables in [design/run-view.md](../design/run-view.md). The check changed from a script to records typed over core's literals (`Record<RejectionReason, …>` and the like), which the compiler holds to the same thing: 9 states, 3 tracks, 18 rejection reasons and 9 refusals have their words.*
- [x] **C1. The builder's mock-ups are reviewed** by the owner, and B1's script still passes. *2026-11-29. The builder's boards were first brought into line with the Run view (the recipe list, the recipes' versions, and path counts that were not computed). Two rounds of proposals followed, and the owner chose the spine over the table: decisions 67 to 71, with 72 to 76 from advice the owner brought, each checked against the code ([the spec](design.md#the-editor-reviewed)). The "Builder (M4)" page is sixteen boards on the spine, each rendered in both themes before it was published, and the recipe's page in the Run view is the same drawing. A second review the owner brought found three small things, all fixed: an unavailable Publish now looks unavailable and says why, an approval shows its failed ending too, and the path chooser's counts say what they count. Four requirements were accepted without boards (decisions 77 to 80), and two proposals were chosen for the Run view: a decision's consequence marked before it is made, and a path stepped through (decisions 81 and 82; [the review](design.md#more-from-the-references)). After the check closed the owner also chose "Start a run" as a panel over the page that is open, in place of a page of its own (decision 83). A path played with a moving dot, and compact cards, are left on the board's Proposals page, not decided. The owner closed the check on 2026-11-29. `bun run contrast` passes its 56 pairs and `bun run check` passes (1,156 tests).*
- [x] **C2. M4's Components have their Schemas and the API they need,** compiling with `update` written, and every case of core's `ValidationFailure` has a place on the screen. *2026-11-28. [design/builder.md](../design/builder.md). The builder's API Schemas and the `RecipeEditor` Component compiled with `effect-tsgo tsc` against `packages/core`, `packages/blocks` and Effect UI `ce02e79`, with no error. All six cases of `ValidationFailure` have a row in the table of where each shows. The editor is one Component where the spec named four, and five of its Messages have no update written yet; both are recorded under "Found while building Part C". A gap for M3 turned up: nothing ties a gate's lists to the outputs that approve them.*
- [x] **C3. M4's state diagrams are complete,** and `Story.explore` finds no draft that can be published with a failing check. *2026-11-28. Two diagrams, saving and publishing, in [design/builder.md](../design/builder.md). Two tests passed under Vitest 5.1.2 against the real `restore-drill` recipe and block catalog: the drill holds and without `destroyTemp` it does not; and to seven moves, over every order of removing that step, saving, opening the dialog, confirming and closing, with both answers of each Command, a publish is never sent for a draft that does not hold. With the guard taken out the search failed. The search was bounded at seven moves, not run to a close.*
- [x] **D1. The session is closed:** a decision record is written, M3's and M4's sections say what the session added to them, and `bun run check` passes. *2026-11-29. [Decision 0013](../decisions/0013-ui-architecture-and-visual-system.md) records the UI's architecture and visual system. M3's and M4's sections in the plan each say what was settled, what is decided and not drawn, and what their Part A takes up. Each thing the session had to produce is traced to its place in [the spec](design.md#what-the-session-had-to-produce-and-where-it-is). The board was checked first: its generator reproduces all 44 artboards, the decisions and the boards agree, and fourteen faults in the sample data were fixed and published ([the review](design.md#the-board-checked-at-the-close)). The spec's tree of Components was redrawn to match decisions 67 to 71 and 83; the two code sketches were left as compiled, with their notes. Every tracked document was passed over for American spelling. The reference material in `docs/private/inspiration/` was removed. `docs/versions.md` needed no change: Effect UI is still recorded at `ce02e79` and nothing was installed. `bun run check` passes (1,156 tests) and `bun run contrast` passes its 56 pairs. Two proposals stay open on the board, the path played and compact cards. M3 is opened with Part A.*
