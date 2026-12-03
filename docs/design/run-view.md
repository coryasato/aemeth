# The run view: API, Components and wording

Part B of the [design session](../milestones/design.md), 2026-11-28. The design of M3's screens, as far as code can state it. Every block of TypeScript here compiled in the session scratchpad with `effect-tsgo tsc`, against `packages/core` as it is and Effect UI at snapshot `ce02e79`. The views are stubs: a view is M3's work, and the mock-ups on the [design board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg) show what each draws.

**Changed after this was written, 2026-11-29.** The code below is as it compiled on 2026-11-28 and has not been compiled again. Four decisions since change what M3 builds from it, and M3's Part A takes them up: the recipe's page is drawn as a spine with a path that can be stepped through (decisions 67, 72 and 82); an open gate marks what an answer would do, with counts on the timeline's rows (decision 81); and starting a run is a panel in the URL's search (`?start`, `?start=<recipe>`) over whatever page is open, so the `StartRun` route and `StartRunPage` below become a panel of `App` (decision 83). They are in [the spec](../milestones/design.md#decisions-made-in-this-spec).

It is a sketch to build from, not code to copy: M3 writes each file where it belongs, with its tests.

## The API

What M3 adds to the engine, as Schemas. They go in `packages/core`, where the engine and the UI both import them (design decision 9).

| Route | Answers with | Used by |
|---|---|---|
| `GET /api/me` | `Me` | The shell |
| `GET /api/runs?state=&recipe=&id=&before=&limit=` | `RunsPage`, newest first, 50 at a time; `id` finds runs whose id starts with it | The run list |
| `GET /api/runs/counts` | How many runs are in each state, for the filters. Not yet in the sketch below | The run list |
| `GET /api/runs/:id/events?after=<seq>` | `EventsResponse` with the events after `seq` only. Not yet in the sketch below | A poll of a long log |
| `GET /api/runs/attention` | `AttentionResponse`: runs that wait for approval, and runs that need attention and are not acknowledged | The pinned group, and the count in the navigation and the title |
| `POST /api/runs/:id/acknowledge` | `AcknowledgedResponse` | Acknowledging a run that needs attention (design decision 22) |
| `GET /api/runs/:id/events` | `EventsResponse`, as today | The timeline, the event log |
| `GET /api/runs/:id/recipe` | `RecipeWithBlocks`: the document the run started with | The timeline, what comes next |
| `GET /api/recipes` | `RecipesResponse`. Each recipe also needs its last run, when it last succeeded, its count of runs and whether its blocks are built (design decision 46); not yet in the sketch below | The recipe list, recipe titles in the run list |
| `GET /api/recipes/:id` | `RecipeWithBlocks`, the latest version | The recipe page, the start form |
| `POST /api/runs` | `StartedResponse`, as today | Starting a run |
| `POST /api/runs/:id/gates/:step/approve` and `/deny`, `POST /api/runs/:id/cancel` | `EventResponse`, as today | The gate panel, the cancel |

The index's `runs` table gains: `WaitingForApproval` as a state, `waiting_since`, `started_by`, and `acknowledged_by` with `acknowledged_at`. `GET /api/runs/:id` (the state alone) is not used by the UI, which replays the events itself.

```ts
// B2: the Schemas of the API the M3 screens need. They belong in packages/core (decision 9).
import {
  Actor, BlockSpec, EventRejected, Inputs, Name, Outputs, Prose, Recipe, RecipeId, RecipeInput, RecipeRef, RunEvent,
  RunId, StepId, Version
} from "@aemeth/core"
import { Schema } from "effect"

const EpochMillis = Schema.Int

/** GET /api/me */
export const Me = Schema.Struct({
  actor: Actor,
  kind: Schema.Literals(["Person", "ServiceToken"])
})
export type Me = typeof Me.Type

/** The index row's state: what the list can know without waking a run. */
export const IndexedState = Schema.Literals([
  "Running", "WaitingForApproval", "Succeeded", "Failed", "Cancelled", "NeedsAttention"
])
export type IndexedState = typeof IndexedState.Type

/** Who took note of a run that needs attention, and what they say was done, so it leaves "Needs you". Not an event. */
export const Acknowledgment = Schema.Struct({ by: Actor, at: EpochMillis, note: Schema.String })

export const RunSummary = Schema.Struct({
  runId: RunId,
  recipe: RecipeRef,
  state: IndexedState,
  startedAt: EpochMillis,
  startedBy: Schema.NullOr(Actor),
  /** When the gate it waits at opened; null unless `state` is `WaitingForApproval`. */
  waitingSince: Schema.NullOr(EpochMillis),
  endedAt: Schema.NullOr(EpochMillis),
  acknowledged: Schema.NullOr(Acknowledgment)
})
export type RunSummary = typeof RunSummary.Type

/** GET /api/runs?state=&recipe=&before=&limit= */
export const ListRunsQuery = Schema.Struct({
  state: Schema.optional(IndexedState),
  recipe: Schema.optional(RecipeId),
  /** The `next` of the page before. */
  before: Schema.optional(Schema.String),
  limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })))
})
export const RunsPage = Schema.Struct({
  runs: Schema.Array(RunSummary),
  next: Schema.NullOr(Schema.String)
})

/** GET /api/runs/attention: the runs that need a person, for the pinned group and the count. */
export const AttentionResponse = Schema.Struct({ runs: Schema.Array(RunSummary) })

/** GET /api/recipes */
export const RecipeSummary = Schema.Struct({
  id: RecipeId,
  version: Version,
  title: Prose,
  description: Prose,
  inputs: Schema.Record(Name, RecipeInput)
})
export const RecipesResponse = Schema.Struct({ recipes: Schema.Array(RecipeSummary) })

/** GET /api/recipes/:id and GET /api/runs/:id/recipe: a document and the blocks it uses. */
export const RecipeWithBlocks = Schema.Struct({ recipe: Recipe, blocks: Schema.Array(BlockSpec) })
export type RecipeWithBlocks = typeof RecipeWithBlocks.Type

/** As today, moved from apps/engine/src/Api.ts. */
export const StartRequest = Schema.Struct({ recipe: RecipeId, inputs: Schema.optionalKey(Inputs) })
export const StartedResponse = Schema.Struct({ runId: RunId })
export const ApproveRequest = Schema.Struct({ outputs: Schema.optionalKey(Outputs) })
export const EventsResponse = Schema.Struct({ events: Schema.Array(RunEvent) })
export const EventResponse = Schema.Struct({ event: RunEvent })
/** POST /api/runs/:id/acknowledge */
export const AcknowledgedResponse = Schema.Struct({ acknowledged: Acknowledgment })

/** Every way the API says no, as its body. Today these are built by hand in Api.ts. */
export const Refusal = Schema.Union([
  Schema.Struct({ error: Schema.Literal("NoIdentity") }),
  Schema.Struct({ error: Schema.Literal("NotFound") }),
  Schema.Struct({ error: Schema.Literal("BadRequest") }),
  Schema.Struct({ error: Schema.Literal("ActorRefused") }),
  Schema.Struct({ error: Schema.Literal("RunNotFound"), runId: Schema.String }),
  Schema.Struct({
    error: Schema.Literal("RunRefused"),
    reason: Schema.Literals(["RecipeNotFound", "RecipeInvalid", "InputsInvalid"]),
    detail: Schema.String
  }),
  Schema.Struct({ error: Schema.Literal("EventRejected"), rejected: EventRejected }),
  Schema.Struct({
    error: Schema.Literal("ApprovalRefused"),
    reason: Schema.Literals(["NotAGate", "OutputsDoNotFit", "AlreadyAnswered"]),
    step: StepId
  }),
  /** Not the engine's: the request never got an answer the UI could read. */
  Schema.Struct({ error: Schema.Literal("Unreachable") })
])
export type Refusal = typeof Refusal.Type

export class ApiRefused extends Schema.TaggedError<ApiRefused>()("ApiRefused", { refusal: Refusal }) {}
```

## Where each screen's fields come from

| Screen | Field | From |
|---|---|---|
| Shell | Who is signed in | `GET /api/me` |
| Shell | The count beside "Runs", and in the page's title | `GET /api/runs/attention`, its length |
| Run list | The pinned group | `GET /api/runs/attention` |
| Run list | A row's chip, started, took, started by | `RunSummary`. A final run's duration is `endedAt - startedAt`; a waiting run's wait is from `waitingSince` |
| Run list | A row's recipe title | `GET /api/recipes`, by the row's recipe id. A recipe the engine no longer has shows its id |
| Run list | The filters | The route's search |
| Run detail | The chip and its sub-badge | `replay(events)` in core: the state's tag, its `track`, its `main` |
| Run detail | Started by, started at | The `RunStarted` event: `by` (design decision 10) and `at` |
| Run detail | "3 steps undone", "undo skipped by the recipe" | The `MainPhaseEnded` event's `undo`, and the count of `UndoSucceeded` events |
| Run detail | The timeline's steps and phases | `validate(recipe, blocks)` in core for the steps in order; the state's `attempts` for how each stands |
| Run detail | A step's attempts, times, errors, idempotency key | Its `StepStarted`, `StepSucceeded`, `StepFailed`, `UndoStarted`, `UndoSucceeded` and `UndoFailed` events |
| Run detail | A step's bar in the timeline | The `at` of its first and last event, against the run's first and last |
| Run detail | The inspector's inputs, and where each came from | The step's bindings in the recipe, resolved against the outputs in the log (`values` in core) |
| Run detail | The inspector's outputs | The step's `StepSucceeded` or `ApprovalGranted` event |
| Run detail | What a step declares | Its block's `BlockSpec`: effects and undo |
| Run detail | The attention banner | `failedCleanups(run)` in core, and each one's last `StepFailed` or `UndoFailed` |
| Gate panel | The lists to approve | The gate step's inputs, resolved from the outputs in the log (`values` in core), for each input that is also an output of the gate's block |
| Run detail | The resources tab, and the plan on the start form and the recipe's page | What each step touches on a path, and where the value came from: `PathView` in core, which M3 exports (design decision 40), with ids from the outputs in the log |
| Gate panel | "If you approve", "If you deny" | `decide` in core on the state the candidate event leads to, followed along the recipe to the next gate or the end; each step's words from its `BlockSpec` |
| Cancel | What a cancel does, or why it would change nothing | The state's `track` (`Handling`: it changes nothing), the open attempts, and the undo of each step that succeeded |
| Event log | Every row | The events |
| Recipe page | Steps, what each touches, where a failure leads, the `finally` list | `GET /api/recipes/:id` through `validate`: the blocks' declared effects, and the recipe's edges with the default for an outcome that has none |
| Recipe page | The chosen path: which step fails, which are not reached, how it ends | The paths `validate` returns |
| Recipe page | The last six runs, and when it last succeeded | `GET /api/runs?recipe=&limit=6`, and the recipe's entry in `GET /api/recipes` |
| Recipe page | Each check's rule, whether it is declared or always on, and its steps | The recipe's `invariants` and core's two always-on rules |
| Start form | One field per input, its type | The recipe's `inputs` |
| Start form | "What this run does" | The effects of every block on the recipe's paths, from `validate` |

One thing the board's first draft showed and the index cannot give: "3 steps undone" on a row of the run list. It is on the run's own page only.

## Routes

```ts
import { RecipeId, RunId, StepId } from "@aemeth/core"
import { Route } from "@effect/ui"
import { Effect, Schema } from "effect"
import { IndexedState } from "./api.ts"

export const AppRoute = Route.union({
  Runs: Route.make("/", {
    search: { state: Schema.optional(IndexedState), recipe: Schema.optional(RecipeId) }
  }),
  Run: Route.make("/runs/:runId", {
    params: { runId: RunId },
    // Which of the two views the left column shows, and the selected step, or the selected event
    // by its seq. At most one is shown as selected; the inspector on the right shows its step.
    search: {
      view: Schema.Literals(["timeline", "log"]).pipe(Schema.withDecodingDefaultKey(Effect.succeed("timeline" as const))),
      step: Schema.optional(StepId),
      event: Schema.optional(Schema.NumberFromString)
    }
  }),
  Recipes: Route.make("/recipes"),
  Recipe: Route.make("/recipes/:recipeId", { params: { recipeId: RecipeId } }),
  StartRun: Route.make("/recipes/:recipeId/start", { params: { recipeId: RecipeId } }),
  NotFound: Route.make("/*")
})
```

## Components

Three files of the sketch. `Api` and `Reads` are one service in M3; they are two here only because the sketch was written in two sittings.

### The lists after the layout review

The run list and the recipe list were laid out again after the code below was compiled ([design decisions 56 to 64](../milestones/design.md#decisions-made-in-this-spec)), so `RunListPage` and `RecipeListPage` below are behind the board in these ways. None of it is compiled; M3's Part A writes it.

| On the board | What the page needs that the code below lacks |
|---|---|
| The preview, [open](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunListPreview) | Whether it is open, kept as a preference; the selected run, in the search (`?run=`); a query of that run's events and recipe, made only while it is open |
| Up, down, Space and Enter | A subscription to keys, and Messages for moving the selection, opening and closing the preview, and opening the run |
| Folded successes | A pure function from the loaded page to rows and folds, and which folds are open, in the Model |
| The "Needs you" card, [five of twelve](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunListNeedsMany) | Whether it is expanded, in the Model |
| A filter for each indexed state, with counts | The counts by state (already asked of the engine); "Needs you" is no longer a value of the state filter |
| The recipe picker, [open](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunListRecipeFilter) | The recipes query on the run list, and the kit's combobox |
| Two lines a row when narrow | Nothing in the Model: one row view with two layouts, chosen by a container query |
| The recipe list's preview, [open](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RecipeListPreview) | The selected recipe in the search; its last six runs, from `runs({ recipe, limit: 6 })`; its `RecipeWithBlocks` |
| The navigation, [folded](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunListNavFolded) | Whether it is folded, kept as a preference on `App` |

### How a run's page is laid out

The app fills the window: a column of destinations on the left ("Needs you", "Runs", "Recipes") and the main area beside it (design decisions 32 to 37).

From the top of a run's page, and staying in view: a bar with the breadcrumb and the run's action (cancel, or acknowledge); the recipe's title with the state; a row of properties (started, by, took or running for, the step the run is at, its inputs). Then the gate panel while a gate waits, or the attention banner on a run that needs attention. Below, two panes that scroll by themselves:

- **Left:** three tabs, chosen by `view` in the route's search: the timeline, the event log and the resources (design decision 38; the sketch's route has the first two). The timeline is drawn on a time axis: a step's name, its bar, its duration. Waits are hatched and compressed unless "to scale" is chosen. Attempts nest under their step. A for-each is one row with its count, opening to its failed and running items. The event log is a table with filters, a search and a download; a row opens to its event as JSON. The resources tab has a column for each resource the run touched and a row for each step: a resource's line runs from the step that created it to the step that destroyed it, and one that was never closed is what the run left behind.
- **Right:** the step inspector, a view function with tabs of its own: Input (each binding with where it came from), Output, Error, Events, and Items for a for-each. With no step selected it shows the step the run is at.

Which inspector tab is open, whether waits are to scale, the log's filters and which rows are open are the page's Model; the sketch below was compiled before they were added, and M3 adds them to `RunPage` and `EventLog`.

The boards: [the run list](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunList), [a run waiting](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunWaiting), [a run that needs attention](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunAttention), [the same run by its resources](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunResources), [a run over many items](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunForEach), [a run as its event log](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-RunLog).

### GatePanel

```ts
import { Name, RunEvent, RunId, StepId } from "@aemeth/core"
import { Command, Query, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Context, Effect, Schema } from "effect"
import { ApiRefused, Refusal } from "./api.ts"

export const RunsTag = Query.Tag("runs")

/** The UI's I/O. Its Layer over HttpClient is M3's; a session that ended is reported once. */
export class Api extends Context.Service<Api, {
  approve(runId: RunId, step: StepId, outputs: { readonly [name: string]: Schema.Json }): Effect.Effect<RunEvent, ApiRefused>
  deny(runId: RunId, step: StepId): Effect.Effect<RunEvent, ApiRefused>
  cancel(runId: RunId): Effect.Effect<RunEvent, ApiRefused>
}>()("web/Api") {}

/** One list a gate asks a person to approve: an input of the gate that is also its output. */
export const GateList = Schema.Struct({
  name: Name,
  items: Schema.Array(Schema.Struct({ key: Schema.String, label: Schema.String, hint: Schema.String, value: Schema.Json }))
})
/** What a step would do, from its block's declaration. */
export const Consequence = Schema.Struct({
  step: StepId,
  says: Schema.String,
  irreversible: Schema.Boolean
})

export const Decision = Schema.Literals(["Approve", "Deny"])
export const GateStage = UiSchema.TaggedEnum({
  Choosing: {},
  Confirming: { decision: Decision },
  Submitting: { decision: Decision },
  Refused: { refusal: Refusal }
})

export const GatePanelMessage = UiSchema.TaggedEnum({
  ToggledItem: { list: Name, key: Schema.String, checked: Schema.Boolean },
  ClickedCheckAll: { list: Name },
  ClickedApprove: {},
  ClickedDeny: {},
  RequestedCloseConfirm: {},
  ClickedConfirm: {},
  SucceededAnswerGate: { event: RunEvent },
  FailedAnswerGate: { refusal: Refusal },
  ClickedDismissRefusal: {}
})
export const GatePanelEvents = UiSchema.TaggedEnum({ Answered: { event: RunEvent } })

const answered = Effect.match({
  onSuccess: (event: RunEvent) => GatePanelMessage.SucceededAnswerGate({ event }),
  onFailure: (error: ApiRefused) => GatePanelMessage.FailedAnswerGate({ refusal: error.refusal })
})

export class ApproveGate extends Command.Service<ApproveGate>()("runs/ApproveGate", {
  args: { runId: RunId, step: StepId, outputs: Schema.Record(Schema.String, Schema.Json) },
  success: GatePanelMessage,
  invalidates: () => [RunsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ outputs, runId, step }) => api.approve(runId, step, outputs).pipe(answered)
  }))
}
export class DenyGate extends Command.Service<DenyGate>()("runs/DenyGate", {
  args: { runId: RunId, step: StepId },
  success: GatePanelMessage,
  invalidates: () => [RunsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ runId, step }) => api.deny(runId, step).pipe(answered)
  }))
}

export const GatePanelProps = Schema.Struct({
  runId: RunId,
  step: StepId,
  title: Schema.String,
  lists: Schema.Array(GateList),
  ifApproved: Schema.Array(Consequence),
  ifDenied: Schema.Array(Consequence)
})

export const GatePanelNoDeps = Html.component({
  name: "GatePanel",
  props: GatePanelProps,
  // What the user checked, as `list/key`, and where the decision stands. Nothing is approved
  // until it is checked (design decision 39), so an approval always reflects a choice.
  model: Schema.Struct({ checked: Schema.Array(Schema.String), stage: GateStage }),
  message: GatePanelMessage,
  events: GatePanelEvents
}).make({
  init: () => ({ checked: [], stage: GateStage.Choosing() }),
  update: {
    ToggledItem: ($, { checked, key, list }) =>
      $.model.stage._tag !== "Choosing"
        ? $.model
        : $.evolve({
          checked: (now) =>
            checked ? [...now.filter((id) => id !== `${list}/${key}`), `${list}/${key}`] : now.filter((id) => id !== `${list}/${key}`)
        }),
    ClickedCheckAll: ($, { list }) =>
      $.model.stage._tag !== "Choosing"
        ? $.model
        : $.evolve({
          checked: (now) => [
            ...now.filter((id) => !id.startsWith(`${list}/`)),
            ...$.props.lists.filter((each) => each.name === list).flatMap((each) => each.items.map((item) => `${list}/${item.key}`))
          ]
        }),
    // A gate with lists is approved only with something checked (design decision 84).
    ClickedApprove: ($) =>
      $.model.stage._tag === "Choosing" && ($.props.lists.length === 0 || checkedCount($.props) > 0)
        ? $.evolve({ stage: GateStage.Confirming({ decision: "Approve" }) })
        : $.model,
    ClickedDeny: ($) =>
      $.model.stage._tag === "Choosing" ? $.evolve({ stage: GateStage.Confirming({ decision: "Deny" }) }) : $.model,
    RequestedCloseConfirm: ($) =>
      $.model.stage._tag === "Confirming" ? $.evolve({ stage: GateStage.Choosing() }) : $.model,
    ClickedConfirm: ($) => {
      const stage = $.model.stage
      if (stage._tag !== "Confirming") return $.model
      const next = $.evolve({ stage: GateStage.Submitting({ decision: stage.decision }) })
      return stage.decision === "Deny"
        ? next.run(DenyGate.make({ runId: $.props.runId, step: $.props.step }))
        : next.run(ApproveGate.make({
          runId: $.props.runId,
          step: $.props.step,
          outputs: Object.fromEntries($.props.lists.map((list) => [
            list.name,
            list.items.filter((item) => $.model.checked.includes(`${list.name}/${item.key}`)).map((item) => item.value)
          ]))
        }))
    },
    SucceededAnswerGate: ($, { event }) =>
      $.evolve({ stage: GateStage.Choosing() }).emit(GatePanelEvents.Answered({ event })),
    FailedAnswerGate: ($, { refusal }) => $.evolve({ stage: GateStage.Refused({ refusal }) }),
    ClickedDismissRefusal: ($) =>
      $.model.stage._tag === "Refused" ? $.evolve({ stage: GateStage.Choosing() }) : $.model
  },
  view: (h) => h.section()
})
```

```mermaid
stateDiagram-v2
  [*] --> Choosing
  Choosing --> Choosing: ToggledItem, ClickedCheckAll
  Choosing --> Confirming: ClickedApprove, ClickedDeny
  Confirming --> Choosing: RequestedCloseConfirm
  Confirming --> Submitting: ClickedConfirm / run ApproveGate or DenyGate
  Submitting --> Choosing: SucceededAnswerGate / emit Answered
  Submitting --> Refused: FailedAnswerGate
  Refused --> Choosing: ClickedDismissRefusal
```

After `Answered` the panel is at `Choosing` for a moment only: the Command invalidated the run's queries, the log now holds the answer, and the page stops drawing the panel. A refusal of `AlreadyAnswered` ends the same way, by the next read of the log.

### CancelRun

```ts
import { RunEvent, RunId } from "@aemeth/core"
import { Command, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Effect, Schema } from "effect"
import { Refusal } from "./api.ts"
import { Api, Consequence, RunsTag } from "./GatePanel.ts"

export const CancelStage = UiSchema.TaggedEnum({
  Idle: {},
  Confirming: {},
  Submitting: {},
  Refused: { refusal: Refusal }
})
export const CancelRunMessage = UiSchema.TaggedEnum({
  ClickedCancel: {},
  RequestedCloseConfirm: {},
  ClickedConfirm: {},
  SucceededCancelRun: { event: RunEvent },
  FailedCancelRun: { refusal: Refusal },
  ClickedDismissRefusal: {}
})
export const CancelRunEvents = UiSchema.TaggedEnum({ Requested: { event: RunEvent } })

export class CancelRunCommand extends Command.Service<CancelRunCommand>()("runs/CancelRun", {
  args: { runId: RunId },
  success: CancelRunMessage,
  invalidates: () => [RunsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ runId }) =>
      api.cancel(runId).pipe(Effect.match({
        onSuccess: (event) => CancelRunMessage.SucceededCancelRun({ event }),
        onFailure: (error) => CancelRunMessage.FailedCancelRun({ refusal: error.refusal })
      }))
  }))
}

export const CancelRunNoDeps = Html.component({
  name: "CancelRun",
  props: Schema.Struct({
    runId: RunId,
    /** Why a cancel would change nothing now, in words, or null when it would take effect. */
    wouldNot: Schema.NullOr(Schema.String),
    consequences: Schema.Array(Consequence)
  }),
  model: Schema.Struct({ stage: CancelStage }),
  message: CancelRunMessage,
  events: CancelRunEvents
}).make({
  init: () => ({ stage: CancelStage.Idle() }),
  update: {
    ClickedCancel: ($) => $.model.stage._tag === "Idle" ? { stage: CancelStage.Confirming() } : $.model,
    RequestedCloseConfirm: ($) => $.model.stage._tag === "Confirming" ? { stage: CancelStage.Idle() } : $.model,
    ClickedConfirm: ($) =>
      $.model.stage._tag === "Confirming"
        ? $.set({ stage: CancelStage.Submitting() }).run(CancelRunCommand.make({ runId: $.props.runId }))
        : $.model,
    SucceededCancelRun: ($, { event }) =>
      $.set({ stage: CancelStage.Idle() }).emit(CancelRunEvents.Requested({ event })),
    FailedCancelRun: (_, { refusal }) => ({ stage: CancelStage.Refused({ refusal }) }),
    ClickedDismissRefusal: ($) => $.model.stage._tag === "Refused" ? { stage: CancelStage.Idle() } : $.model
  },
  view: (h) => h.section()
})
```

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Confirming: ClickedCancel
  Confirming --> Idle: RequestedCloseConfirm
  Confirming --> Submitting: ClickedConfirm / run CancelRun
  Submitting --> Idle: SucceededCancelRun / emit Requested
  Submitting --> Refused: FailedCancelRun
  Refused --> Idle: ClickedDismissRefusal
```

The button is drawn while the run is not final. When `wouldNot` is set, the dialog says why a cancel would change nothing and still lets the person record one, since the engine records it (M2 decision 20).

### The pages and the root

```ts
import { type Recipe, RecipeId, replay, RunEvent, RunId, type RunState, StepId } from "@aemeth/core"
import { Command, Query, Router, Subscription, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Context, Effect, Result, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  ApiRefused, AttentionResponse, ListRunsQuery, Me, RecipesResponse, RecipeWithBlocks, Refusal, RunsPage
} from "./api.ts"
import { CancelRunNoDeps } from "./CancelRun.ts"
import { GatePanelNoDeps, RunsTag } from "./GatePanel.ts"
import { AppRoute } from "./routes.ts"

/** The reads, and the two writes the pages themselves make. `sessionEnded` fires once, on the first `NoIdentity`. */
export class Reads extends Context.Service<Reads, {
  readonly me: Effect.Effect<Me, ApiRefused>
  runs(query: typeof ListRunsQuery.Type): Effect.Effect<typeof RunsPage.Type, ApiRefused>
  readonly attention: Effect.Effect<typeof AttentionResponse.Type, ApiRefused>
  events(runId: RunId): Effect.Effect<ReadonlyArray<RunEvent>, ApiRefused>
  runRecipe(runId: RunId): Effect.Effect<RecipeWithBlocks, ApiRefused>
  readonly recipes: Effect.Effect<typeof RecipesResponse.Type, ApiRefused>
  recipe(id: RecipeId): Effect.Effect<RecipeWithBlocks, ApiRefused>
  start(recipe: RecipeId, inputs: { readonly [name: string]: Schema.Json }): Effect.Effect<RunId, ApiRefused>
  acknowledge(runId: RunId, note: string): Effect.Effect<void, ApiRefused>
  readonly sessionEnded: Stream.Stream<void>
}>()("web/Reads") {}

const reads = <A, Args>(f: (api: Reads["Service"]) => (args: Args) => Effect.Effect<A, ApiRefused>) =>
  Effect.gen(function*() {
    return f(yield* Reads)
  })

const finalTags: ReadonlyArray<RunState["_tag"]> = ["Succeeded", "Failed", "Cancelled", "NeedsAttention"]
const isFinal = (events: ReadonlyArray<RunEvent>): boolean =>
  Result.match(replay(events), { onFailure: () => true, onSuccess: (state) => finalTags.includes(state._tag) })

// ---- queries ---------------------------------------------------------------
export class GetMe extends Query.Service<GetMe>()("session/GetMe", {
  success: Me, error: ApiRefused, staleTime: "Infinity"
}) {
  static readonly layer = this.toLayer(reads((api) => () => api.me))
}
export class ListRuns extends Query.Service<ListRuns>()("runs/ListRuns", {
  args: ListRunsQuery, success: RunsPage, error: ApiRefused, staleTime: 0, refetchInterval: "5 seconds", tags: [RunsTag]
}) {
  static readonly layer = this.toLayer(reads((api) => (query: typeof ListRunsQuery.Type) => api.runs(query)))
}
export class ListAttention extends Query.Service<ListAttention>()("runs/ListAttention", {
  success: AttentionResponse, error: ApiRefused, staleTime: 0, refetchInterval: "5 seconds", tags: [RunsTag]
}) {
  static readonly layer = this.toLayer(reads((api) => () => api.attention))
}
export class GetRunEvents extends Query.Service<GetRunEvents>()("runs/GetRunEvents", {
  args: { runId: RunId }, success: Schema.Array(RunEvent), error: ApiRefused, staleTime: 0,
  // A log that replays to a final state, or does not replay at all, is read once.
  refetchInterval: (result) => result._tag === "Success" && isFinal(result.value) ? undefined : "2 seconds",
  tags: [RunsTag]
}) {
  static readonly layer = this.toLayer(reads((api) => ({ runId }: { readonly runId: RunId }) => api.events(runId)))
}
export class GetRunRecipe extends Query.Service<GetRunRecipe>()("runs/GetRunRecipe", {
  args: { runId: RunId }, success: RecipeWithBlocks, error: ApiRefused, staleTime: "Infinity"
}) {
  static readonly layer = this.toLayer(reads((api) => ({ runId }: { readonly runId: RunId }) => api.runRecipe(runId)))
}
export class ListRecipes extends Query.Service<ListRecipes>()("recipes/ListRecipes", {
  success: RecipesResponse, error: ApiRefused, staleTime: "1 minute"
}) {
  static readonly layer = this.toLayer(reads((api) => () => api.recipes))
}
export class GetRecipe extends Query.Service<GetRecipe>()("recipes/GetRecipe", {
  args: { recipeId: RecipeId }, success: RecipeWithBlocks, error: ApiRefused, staleTime: "1 minute"
}) {
  static readonly layer = this.toLayer(reads((api) => ({ recipeId }: { readonly recipeId: RecipeId }) => api.recipe(recipeId)))
}

// ---- RunListPage -----------------------------------------------------------
const RunsRoute = AppRoute.subset(["Runs"])
export const RunListPageMessage = UiSchema.TaggedEnum({
  SelectedState: { state: Schema.UndefinedOr(ListRunsQuery.fields.state.schema) },
  SelectedRecipe: { recipe: Schema.UndefinedOr(RecipeId) },
  ClickedAcknowledge: { runId: RunId, note: Schema.String },
  CompletedAcknowledge: {},
  FailedAcknowledge: { refusal: Refusal }
})
export class AcknowledgeRun extends Command.Service<AcknowledgeRun>()("runs/AcknowledgeRun", {
  args: { runId: RunId, note: Schema.String }, success: RunListPageMessage, invalidates: () => [RunsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Reads
    return ({ runId, note }) =>
      api.acknowledge(runId, note).pipe(Effect.match({
        onSuccess: () => RunListPageMessage.CompletedAcknowledge(),
        onFailure: (error) => RunListPageMessage.FailedAcknowledge({ refusal: error.refusal })
      }))
  }))
}
export const RunListPageNoDeps = Html.component({
  name: "RunListPage",
  props: Schema.Struct({ route: RunsRoute }),
  // The filters are the URL's. The Model holds only the last refusal to show.
  model: Schema.Struct({ refusal: Schema.NullOr(Refusal) }),
  message: RunListPageMessage,
  queries: {
    attention: { query: ListAttention, args: () => ({}) },
    runs: { query: ListRuns, args: ({ props }) => props.route.search },
    recipes: { query: ListRecipes, args: () => ({}) }
  }
}).make({
  init: () => ({ refusal: null }),
  update: {
    SelectedState: ($, { state }) =>
      $.run(Router.patchSearch(AppRoute, $.props.route, { state }).pipe(Command.asNoop)),
    SelectedRecipe: ($, { recipe }) =>
      $.run(Router.patchSearch(AppRoute, $.props.route, { recipe }).pipe(Command.asNoop)),
    ClickedAcknowledge: ($, { runId, note }) => $.evolve({ refusal: null }).run(AcknowledgeRun.make({ runId, note })),
    CompletedAcknowledge: ($) => $.model,
    FailedAcknowledge: ($, { refusal }) => $.evolve({ refusal })
  },
  view: (h) => h.main()
})

// ---- EventLog --------------------------------------------------------------
export const EventLogMessage = UiSchema.TaggedEnum({
  ScrolledAwayFromEnd: {},
  ScrolledToEnd: {},
  ClickedJumpToEnd: {},
  ClickedEvent: { seq: Schema.Number }
})
export const EventLogEvents = UiSchema.TaggedEnum({ Picked: { seq: Schema.Number } })
export const EventLog = Html.component({
  name: "EventLog",
  props: Schema.Struct({
    events: Schema.Array(RunEvent),
    selected: Schema.NullOr(Schema.Number),
    /** Show only the events of this step, when one is selected in the timeline. */
    step: Schema.NullOr(StepId)
  }),
  // Whether the log keeps its end in view as events arrive.
  model: Schema.Struct({ following: Schema.Boolean }),
  message: EventLogMessage,
  events: EventLogEvents
}).make({
  init: () => ({ following: true }),
  update: {
    ScrolledAwayFromEnd: () => ({ following: false }),
    ScrolledToEnd: () => ({ following: true }),
    ClickedJumpToEnd: () => ({ following: true }),
    ClickedEvent: ($, { seq }) => $.emit(EventLogEvents.Picked({ seq }))
  },
  view: (h) => h.section()
})

// ---- RunPage ---------------------------------------------------------------
const RunRoute = AppRoute.subset(["Run"])
export const RunPageMessage = UiSchema.TaggedEnum({
  SelectedView: { view: Schema.Literals(["timeline", "log"]) },
  ClickedStep: { step: StepId },
  PickedLogEvent: { seq: Schema.Number },
  ClickedClearSelection: {},
  AnsweredGate: { event: RunEvent },
  RequestedCancel: { event: RunEvent },
  FailedGatePanel: {},
  FailedCancelRun: {}
})
export const RunPageNoDeps = Html.component({
  name: "RunPage",
  props: Schema.Struct({ route: RunRoute }),
  // Selection is the URL's. The Model notes only a child that crashed.
  model: Schema.Struct({ crashed: Schema.NullOr(Schema.Literals(["GatePanel", "CancelRun"])) }),
  message: RunPageMessage,
  queries: {
    events: { query: GetRunEvents, args: ({ props }) => ({ runId: props.route.params.runId }) },
    recipe: { query: GetRunRecipe, args: ({ props }) => ({ runId: props.route.params.runId }) }
  }
}).make({
  init: () => ({ crashed: null }),
  update: {
    SelectedView: ($, { view }) =>
      $.run(Router.patchSearch(AppRoute, $.props.route, { view }).pipe(Command.asNoop)),
    ClickedStep: ($, { step }) =>
      $.run(Router.patchSearch(AppRoute, $.props.route, { step, event: undefined }).pipe(Command.asNoop)),
    PickedLogEvent: ($, { seq }) =>
      $.run(Router.patchSearch(AppRoute, $.props.route, { event: seq, step: undefined }).pipe(Command.asNoop)),
    ClickedClearSelection: ($) =>
      $.run(Router.patchSearch(AppRoute, $.props.route, { event: undefined, step: undefined }).pipe(Command.asNoop)),
    // The Commands invalidated the queries already; the new events arrive by themselves.
    AnsweredGate: ($) => $.model,
    RequestedCancel: ($) => $.model,
    FailedGatePanel: () => ({ crashed: "GatePanel" as const }),
    FailedCancelRun: () => ({ crashed: "CancelRun" as const })
  },
  view: (h) =>
    AsyncResult.match(h.queries.events, {
      onInitial: () => h.main("Loading"),
      onFailure: () => h.main("Refused"),
      onSuccess: () =>
        h.main(
          GatePanelNoDeps(h, {
            props: { runId: h.props.route.params.runId, step: "approve" as StepId, title: "", lists: [], ifApproved: [], ifDenied: [] },
            onEmit: { Answered: ({ event }) => RunPageMessage.AnsweredGate({ event }) },
            onFailure: () => RunPageMessage.FailedGatePanel(),
            fallback: () => h.p("The approval panel is unavailable. Reload the page.")
          }),
          CancelRunNoDeps(h, {
            props: { runId: h.props.route.params.runId, wouldNot: null, consequences: [] },
            onEmit: { Requested: ({ event }) => RunPageMessage.RequestedCancel({ event }) },
            onFailure: () => RunPageMessage.FailedCancelRun(),
            fallback: () => h.p("Cancel is unavailable. Reload the page.")
          }),
          EventLog(h, {
            props: { events: [], selected: h.props.route.search.event ?? null, step: h.props.route.search.step ?? null },
            onEmit: { Picked: ({ seq }) => RunPageMessage.PickedLogEvent({ seq }) }
          })
        )
    })
})
// ---- RecipeListPage, RecipePage -------------------------------------------
export const RecipeListPageNoDeps = Html.component({
  name: "RecipeListPage",
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { recipes: { query: ListRecipes, args: () => ({}) } }
}).make({ init: () => ({}), update: ($) => $.model, view: (h) => h.main() })

const RecipeRoute = AppRoute.subset(["Recipe"])
export const RecipePageNoDeps = Html.component({
  name: "RecipePage",
  props: Schema.Struct({ route: RecipeRoute }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { recipe: { query: GetRecipe, args: ({ props }) => ({ recipeId: props.route.params.recipeId }) } }
}).make({ init: () => ({}), update: ($) => $.model, view: (h) => h.main() })

// ---- StartRunPage ----------------------------------------------------------
const StartRoute = AppRoute.subset(["StartRun"])
export const StartRunPageMessage = UiSchema.TaggedEnum({
  UpdatedInput: { name: Schema.String, text: Schema.String },
  SubmittedForm: {},
  SucceededStartRun: { runId: RunId },
  FailedStartRun: { refusal: Refusal }
})
export class StartRun extends Command.Service<StartRun>()("recipes/StartRun", {
  args: { recipe: RecipeId, inputs: Schema.Record(Schema.String, Schema.Json) },
  success: StartRunPageMessage, invalidates: () => [RunsTag]
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Reads
    return ({ inputs, recipe }) =>
      api.start(recipe, inputs).pipe(Effect.match({
        onSuccess: (runId) => StartRunPageMessage.SucceededStartRun({ runId }),
        onFailure: (error) => StartRunPageMessage.FailedStartRun({ refusal: error.refusal })
      }))
  }))
}
/** Each input as typed, parsed against its DataType: the values to send, or what is wrong per input. */
export declare const parseInputs: (
  recipe: Recipe,
  typed: { readonly [name: string]: string }
) => Result.Result<{ readonly [name: string]: Schema.Json }, { readonly [name: string]: string }>

export const StartRunPageNoDeps = Html.component({
  name: "StartRunPage",
  props: Schema.Struct({ route: StartRoute }),
  model: Schema.Struct({
    // Each input as text, as typed. Problems are derived from it, never stored.
    typed: Schema.Record(Schema.String, Schema.String),
    tried: Schema.Boolean,
    stage: UiSchema.TaggedEnum({ Editing: {}, Starting: {}, Refused: { refusal: Refusal } })
  }),
  message: StartRunPageMessage,
  queries: { recipe: { query: GetRecipe, args: ({ props }) => ({ recipeId: props.route.params.recipeId }) } }
}).make({
  init: () => ({ typed: {}, tried: false, stage: { _tag: "Editing" as const } }),
  update: {
    UpdatedInput: ($, { name, text }) =>
      $.model.stage._tag === "Starting"
        ? $.model
        : $.evolve({ typed: (typed) => ({ ...typed, [name]: text }), stage: { _tag: "Editing" as const } }),
    SubmittedForm: ($) => {
      const recipe = $.queries.recipe
      if ($.model.stage._tag === "Starting" || !AsyncResult.isSuccess(recipe)) return $.model
      return Result.match(parseInputs(recipe.value.recipe, $.model.typed), {
        onFailure: () => $.evolve({ tried: true }),
        onSuccess: (inputs) =>
          $.evolve({ tried: true, stage: { _tag: "Starting" as const } })
            .run(StartRun.make({ recipe: $.props.route.params.recipeId, inputs }))
      })
    },
    SucceededStartRun: ($, { runId }) =>
      $.run(Router.push(AppRoute, AppRoute.Run({ params: { runId } })).pipe(Command.asNoop)),
    FailedStartRun: ($, { refusal }) => $.evolve({ stage: { _tag: "Refused" as const, refusal } })
  },
  view: (h) => h.main()
})

// ---- App -------------------------------------------------------------------
export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  EndedSession: {},
  ClickedReload: {}
})
export const App = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({ route: AppRoute, session: Schema.Literals(["Active", "Ended"]) }),
  message: AppMessage,
  queries: { me: { query: GetMe, args: () => ({}) }, attention: { query: ListAttention, args: () => ({}) } }
}).make({
  init: ($) => ({ route: $.props.route, session: "Active" as const }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
    // Whatever page is open, the app stops and offers a reload.
    EndedSession: ($) => $.evolve({ session: "Ended" as const }),
    ClickedReload: ($) => $.model
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    model.session === "Active" &&
    Subscription.make("session", null, () =>
      Stream.unwrap(Effect.gen(function*() {
        const api = yield* Reads
        return Stream.map(api.sessionEnded, () => AppMessage.EndedSession())
      })))
  ],
  view: (h, model) =>
    model.session === "Ended"
      ? h.main(h.h1("You are signed out"), h.button.on("click", AppMessage.ClickedReload()).children("Reload to sign in"))
      : AppRoute.match(model.route, {
        Runs: (route) => RunListPageNoDeps(h, { key: AppRoute.printPath(route), props: { route } }),
        Run: (route) => RunPageNoDeps(h, { key: AppRoute.printPath(route), props: { route } }),
        Recipes: (route) => RecipeListPageNoDeps(h, { key: AppRoute.printPath(route) }),
        Recipe: (route) => RecipePageNoDeps(h, { key: AppRoute.printPath(route), props: { route } }),
        StartRun: (route) => StartRunPageNoDeps(h, { key: AppRoute.printPath(route), props: { route } }),
        NotFound: () => h.main(h.h1("Page not found"))
      })
})
```

```mermaid
stateDiagram-v2
  state "App: session" as S {
    [*] --> Active
    Active --> Active: ChangedRoute
    Active --> Ended: EndedSession
    Ended --> Ended: ClickedReload / the browser reloads
  }
```

```mermaid
stateDiagram-v2
  state "StartRunPage: stage" as P {
    [*] --> Editing
    Editing --> Editing: UpdatedInput
    Editing --> Editing: SubmittedForm, inputs do not parse
    Editing --> Starting: SubmittedForm / run StartRun
    Starting --> [*]: SucceededStartRun / push the run's route
    Starting --> Refused: FailedStartRun
    Refused --> Editing: UpdatedInput
    Refused --> Starting: SubmittedForm / run StartRun
  }
```

```mermaid
stateDiagram-v2
  state "EventLog: following" as E {
    [*] --> Following
    Following --> Away: ScrolledAwayFromEnd
    Away --> Following: ScrolledToEnd, ClickedJumpToEnd
    Following --> Following: ClickedEvent / emit Picked
    Away --> Away: ClickedEvent / emit Picked
  }
```

`RunListPage` and `RunPage` have no stages of their own. Their Messages either write the route's search (`SelectedState`, `SelectedRecipe`, `SelectedView`, `ClickedStep`, `PickedLogEvent`, `ClickedClearSelection`), relay a child (`AnsweredGate`, `RequestedCancel`, `FailedGatePanel`, `FailedCancelRun`), or run the acknowledgment (`ClickedAcknowledge`, then `CompletedAcknowledge` or `FailedAcknowledge`). `RecipeListPage` and `RecipePage` have no Messages.

### What was explored

`Story.explore` tried every order of the gate panel's Messages and of both results of each Command, and the same for the cancel. Both searches closed: every state that can be reached was reached. In every one of them a decision is in flight exactly while the Component says it is submitting, and never two at once. The search first also held that the gate panel never sends an approval with nothing checked; the owner then chose to allow that (design decision 65), the guard was taken out, and the search still closes. A guard taken out of the cancel's `ClickedConfirm`, so that a second press sent a second cancel, failed the search at once.

## Wording

Generated from the sketch's `wording.ts`, whose records are typed over core's own literals: a state, a track or a reason with no wording does not compile.

### States

| `RunState` | Label |
|---|---|
| `NotStarted` | Not started |
| `Running` | Running |
| `WaitingForApproval` | Waiting for approval |
| `Compensating` | Undoing |
| `Finalizing` | Finishing |
| `Succeeded` | Succeeded |
| `Failed` | Failed |
| `Cancelled` | Canceled |
| `NeedsAttention` | Needs attention |

### Sub-badges

| From | Value | Badge |
|---|---|---|
| `track` | `Normal` | none |
| `track` | `CancelRequested` | cancel requested |
| `track` | `Handling` | handling a failure |
| `NeedsAttention.main` | `Succeeded` | after success |
| `NeedsAttention.main` | `Failed` | after failure |
| `NeedsAttention.main` | `Cancelled` | after cancel |

### When the engine rejects an approval, a denial or a cancel

| `RejectionReason` | The UI says | The next move |
|---|---|---|
| `RunNotStarted` | This run has not started yet. | Wait a moment and try again. |
| `RunAlreadyStarted` | This run has already started. | Nothing to do. |
| `RunAlreadyEnded` | This run is already over. | Nothing more can be done to it. |
| `OutOfSequence` | The run moved on while you were deciding. | The page has reloaded it: look again, then decide. |
| `DifferentRun` | That was meant for another run. | Reload the page. |
| `RecipeChanged` | That was meant for another version of the recipe. | Reload the page. |
| `WrongPhase` | The run is past the point where that applies. | The page has reloaded it. |
| `GateWaiting` | The run is waiting at a gate. | Answer the gate first. |
| `AttemptsOpen` | Work is still in flight. | It will finish first; the page updates when it does. |
| `NoOpenAttempt` | This gate is not open any more. | Someone answered it, or the run was canceled. |
| `AttemptOutOfOrder` | That does not follow what the run did last. | Reload the page. |
| `StepAlreadyRan` | That step already ran. | Nothing to do. |
| `CancellationPending` | A cancel was already requested. | No new step starts; the run is winding down. |
| `NotCancelled` | The run was not canceled. | Reload the page. |
| `NothingToUndo` | There is nothing to undo there. | Nothing to do. |
| `UndoOutOfOrder` | Undo runs in reverse order. | Nothing to do. |
| `WrongIdempotencyKey` | That does not belong to this piece of work. | Reload the page. |
| `FinalResultMismatch` | The run's end does not agree with its log. | Tell whoever runs Aemeth: this is a fault in the engine. |

### When the API refuses

| `error` | The UI says | The next move |
|---|---|---|
| `NoIdentity` | You are signed out. | Reload to sign in again. Nothing you did was lost on the server. |
| `NotFound` | There is nothing at that address. | Go back to the runs. |
| `BadRequest` | The engine could not read that request. | This is a fault in Aemeth's UI: tell whoever runs it. |
| `ActorRefused` | The engine could not record who you are. | Sign in again. |
| `RunNotFound` | There is no run with that id. | Go back to the runs. |
| `RunRefused` | The run was not started. | See what the engine said about the recipe or the inputs below. |
| `EventRejected` | The run is not in a state that takes this. | See why below. |
| `ApprovalRefused` | The approval was not taken. | See why below. |
| `Unreachable` | The engine did not answer. | Nothing was recorded unless the log shows it. Try again. |

| `ApprovalRefused.reason` | The UI says |
|---|---|
| `NotAGate` | That step is not a gate. |
| `OutputsDoNotFit` | What you approved does not fit what the gate asks for. |
| `AlreadyAnswered` | This gate was already answered, by someone else or with other values. |

| `RunRefused.reason` | The UI says |
|---|---|
| `RecipeNotFound` | The engine has no recipe by that name. |
| `RecipeInvalid` | The recipe does not pass its checks, so it cannot run. |
| `InputsInvalid` | The inputs do not fit what the recipe asks for. |
