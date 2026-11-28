# Design session: the UI

The design session before M3. It builds no product code. What it must produce is in [../plan.md](../plan.md#design-session-the-ui): the screen list, the Effect UI Components of the run view and the builder with their Model and Message schemas, and their state diagrams.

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
| `/runs/:runId` | Run detail: header, timeline, event log, gate panel, cancel. The selected step or event is in the search (`?step=`, `?event=`) | M3 |
| `/recipes` | Recipe list: read-only in M3; drafts and versions in M4 | M3, M4 |
| `/recipes/:recipeId` | Recipe: its steps, failure paths, `finally` list and invariants, read-only | M3 |
| `/recipes/:recipeId/start` | Start a run: a form of the recipe's typed inputs | M3 |
| `/recipes/:recipeId/edit` | Editor: step list, step editor, checks panel, publish | M4 |
| `/*` | Not found | M3 |

The run list keeps its filters in the search (`?state=`, `?recipe=`). Two things are not routes: the Worker's plain answer to a request with no identity, and the app's "signed out" state when its own session ends mid-use.

### Components

A first cut. Parts B and C settle each one's Schemas.

```
App                     Model: route. Queries: me, attention (count of waiting and needs-attention runs)
├─ Shell                view function: navigation, the attention count, who is signed in
├─ RunListPage          Queries: runs (by the route's filters), polled
│  ├─ RunRow            view function
│  └─ StateChip         view function, used everywhere a state is shown
├─ RunPage              Queries: events (polled until final), recipe (never stale)
│  ├─ RunHeader         view function
│  ├─ Timeline          view function over a derived view; selection is the route's
│  ├─ EventLog          Component: follows the end of the log until the user scrolls away
│  ├─ GatePanel         Component: Commands ApproveGate, DenyGate. Event: Answered
│  └─ CancelRun         Component: Command CancelRun
├─ RecipeListPage       Queries: recipes
├─ RecipePage           Queries: recipe, blocks
├─ StartRunPage         Model: the form. Command StartRun, then a push to the run
└─ RecipeEditorPage     (M4) Model: the draft document, the selection. Queries: blocks, the saved draft
   ├─ StepList          Component over the kit's SortableList
   ├─ StepEditor        Component: block, bindings, for-each
   ├─ ChecksPanel       view function over validate(draft, blocks), computed, never stored
   └─ PublishDialog     Component: Command PublishRecipe
```

- **A view function has no state; a Component has a Model, a Command or both.** `StateChip` and `Timeline` are functions. `GatePanel` is a Component because it has a confirmation in progress and Commands of its own.
- **The timeline is a pure function** in `apps/web/src/domain`: from a `ValidRecipe` and a run's events to phases, steps, attempts, for-each items and waits. It is where M3's third criterion is met, and it is tested with core's generators, not through a view.
- **A draft recipe is Model,** not query data: the user wrote it. Its checks are computed from it in the view.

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
| `Succeeded` | Succeeded | green tint | `#86D39C` / `#16321F` | `#1F6034` / `#DDEFE2` |
| `Failed` | Failed | red tint | `#F49A94` / `#3E1615` | `#8A1C16` / `#F7DAD7` |
| `Cancelled` | Cancelled | muted text, border-strong | `#9A948A` | `#6E675C` |
| `NeedsAttention` | Needs attention | solid red | `#141316` / `#F2776F` | `#FFFDF8` / `#B3261E` |

- **`Failed` and `NeedsAttention` share a hue and differ in weight.** A failed run is a tinted chip like any other. A run that needs attention is a solid chip, is pinned above every other run, and puts a banner on its own page that names the cleanups that failed (`failedCleanups` in core).
- **A `Failed` run says what became of its work:** "3 steps undone", or "undo skipped by the recipe", read from `MainPhaseEnded` in its log.
- **Sub-badges:** "cancel requested" and "handling a failure" from `Track`; "after success", "after failure" or "after cancel" on `NeedsAttention` from `main`.
- **Contrast, computed in Part A:** body text 14.9:1 and 15.2:1; muted text 5.0:1 or more; every tinted chip between 6.1:1 and 8.3:1; the solid red 6.7:1 and 6.4:1 for its text, and 6.7:1 and 5.9:1 against the page; border-strong 3.4:1 or more.

**Type:** a sans for the interface and a monospace for run ids, keys, payloads and JSON, chosen in B1 (decision 15) and served by Aemeth itself; two weights, regular and medium; sentence case. The wordmark is drawn, so no third font is loaded.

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
| `GET /api/me` | The shell |
| `GET /api/runs`, with filters by state and recipe and a cursor | The run list |
| The index row's state gains `WaitingForApproval`, written when a gate opens and when it closes | Decision 4 |
| `GET /api/recipes` and `GET /api/recipes/:id` | The recipe list and starting a run |
| `GET /api/runs/:id/recipe`: the document the run started with, and the declarations of its blocks | The timeline, and what comes next |
| `RunStarted` gains an optional `by` | Decision 10 |

## Decisions made in this spec

Change any of these by saying so; otherwise later parts follow them. Decisions 1 to 4 were put to the owner on 2026-11-28 and accepted, and decision 10 the same day. Decision 15's typefaces are to be chosen in B1. The rest are defaults the owner can overturn.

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
13. **Styles are plain CSS with custom properties,** following the system's light or dark setting. No Tailwind, no toggle in M3.
14. **A second border token, `border-strong`,** at 3:1 or more, for inputs, buttons and any chip whose border carries meaning.
15. **The typefaces are chosen in B1, from a few set side by side** on the real screens, as the owner asked: IBM Plex Sans and Mono are the first candidates. Whichever are chosen are served by Aemeth. Icons are its own SVG functions from Tabler's outlines.
16. **Keyboard shortcuts in M3, through `HtmlSubscription`; the command palette is under "Later".** Six screens do not need one yet.
17. **A shortcut opens a decision and never makes it.** Approve, deny and cancel each open the kit's `AlertDialog` with the consequences, and are confirmed there.
18. **A run that waits or needs attention shows in three places:** pinned above the run list, as a count in the navigation, and as a count in the page's title. Browser notifications are under "Later".
19. **One density.**
20. **Each state has a `Case`,** so the DevTools workbench shows every run state, track and refusal as a page of its own. Logic is tested as Stories, views as Scenes, and a few flows as Plays: polling, an approval, routing.
21. **The seal is an original mark** of concentric shapes after the *Sigillum Dei Aemeth*'s geometry, drawn in Part B as one SVG.

## Part B: the run view

The design of M3's screens. One session. *The owner reviews the mock-ups.*

### B1: the visual system and mock-ups

- The tokens as one CSS file in `docs/design/`, which M3 takes as it is. The mock-ups on an artifact design board, as the owner asked, built from that file: the run list, a run in each of the nine states with its sub-badges, the gate panel with and without values to approve, the cancel dialog, the recipe page and the start form. Both themes. A few typefaces set side by side on the same screens (decision 15). The seal.
- The board's link is recorded here, and a screenshot of each reviewed screen is kept in `docs/design/`, so the repository holds what was agreed.
- **Shown to work by:** a script that computes the contrast of every text and fill pair in the token file and fails under 4.5:1 for text or 3:1 for a control's edge; the owner's choice of typefaces, and the owner's review of the board.

### B2: the API the screens need

- The request and response Schemas of the additions in the table above, written in this spec, with the index's change.
- **Shown to work by:** the Schemas compiling in the scratchpad against core, and each screen's every field traced to a route or to a function of core.

### B3: Components and their Schemas

- For `App`, `RunListPage`, `RunPage`, `EventLog`, `GatePanel`, `CancelRun`, `RecipeListPage`, `RecipePage` and `StartRunPage`: Props, Model, Messages, events, queries and Commands, written in this spec. The timeline's derived view as a type.
- **Shown to work by:** every Schema compiling in the scratchpad against the pinned snapshot, with `update` written and the views as stubs; and `Story.explore` over `GatePanel` and `CancelRun` finding no state that has no way out.

### B4: state diagrams and wording

- A state diagram for each Component with a Model, and for the app's identity. The wording for every `RunState`, `Track`, `RejectionReason` and API refusal.
- **Shown to work by:** a script that reads core's literals and fails if a state, a track or a reason has no row; and every Message of B3 appearing on a transition.

## Part C: the builder

The design of M4's screens. One session. *The owner reviews the mock-ups.*

### C1: mock-ups

- The recipe list with drafts and versions, the editor (the main path, each step's failure path, the `finally` list), the step editor with its five kinds of binding and for-each, the checks panel with a failing path lit in the step list, and the publish dialog.
- **Shown to work by:** the owner's review, and B1's contrast script still passing.

### C2: Components, Schemas and the API

- `RecipeEditorPage`, `StepList`, `StepEditor` and `PublishDialog`; the draft as Model; how a `Violation`'s path maps to steps in the list. The routes and tables that drafts, versions and publishing need.
- **Shown to work by:** the Schemas compiling in the scratchpad with `update` written, and each of core's `ValidationFailure` cases having a place on the screen.

### C3: state diagrams

- A draft from new to checked to published, the editor's own states, and publishing refused.
- **Shown to work by:** every Message of C2 appearing on a transition, and `Story.explore` over the editor finding no draft that can be published with a failing check.

## Part D: close

### D1: what outlives the session

- A decision record for the UI's architecture and visual system. M3's and M4's sections in [../plan.md](../plan.md) gain what this session added to them. [../versions.md](../versions.md) and the README's status are brought up to date.
- **Shown to work by:** each thing the session must produce traced to its section here, and `bun run check` passing.
