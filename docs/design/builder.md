# The builder: screens, API, the editor and its checks

Part C of the [design session](../milestones/design.md), 2026-11-28. The design of M4's screens, as far as code can state it. Every block of TypeScript here compiled in the session scratchpad with `effect-tsgo tsc`, against `packages/core` and `packages/blocks` as they are and Effect UI at snapshot `ce02e79`. The view is a stub. It is a sketch to build from, not code to copy.

The mock-ups are on the "Builder (M4)" page of the [design board](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderEditor): [the recipe list with drafts](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderList), [the editor](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderEditor), [a failing check with its path lit](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderFailing), [wrong wiring](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderWiring), [a gate and a shared failure path](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderHandlers), [where each value comes from](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderFlow) and [publishing](https://claude.ai/artifact/NKimxDG8LJ82PGLpSCVMKg#artboard-BuilderPublish).

## What the list editor can draw

All seven recipe files were read for their shape. Every one is the same three things:

- **A main path:** a chain from `start`, each step leading to the next by its `Succeeded` or `Approved` edge.
- **Failure paths:** where a step's `Failed` or `Denied` edge leads. Most have no such edge and take the default, a failed end with the undo phase. Some end at once as failed with undo skipped (`revoke` in secret rotation). Some go to a short chain of steps that then ends as failed (`rollBack` in the gradual release, shared by six steps; `revert` in the schema migration, shared by two).
- **`finally`:** an ordered list.

The editor draws exactly that: the main path as a list, each failure path as a named group below it that the steps point to, and `finally`. A recipe document can say more than this, since several edges may enter one step: a failure path could rejoin the main path. No recipe does. A recipe whose graph is not this shape, written by hand or by an agent, opens read-only with the reason (`listShape` below), and its checks still run.

## The editor's screen

- **A bar:** the breadcrumb, when the draft was last saved and what it is based on, "Discard draft" and "Publish". When the draft does not hold, Publish is unavailable and the bar says why.
- **Three tabs:** Steps, Data flow, and Details (title, description, the recipe's inputs and the checks it declares).
- **Steps, on the left:** the list. A row is the step, its block, and what it touches, as on the recipe's page in M3. A step's failure target shows under it only when it is not the default; a gate always shows where a denial goes. That row and the step editor's "If it fails" are two views of one edge in the draft, and both send `PickedFailureTarget`. Steps are numbered in order down the whole list. Rows are moved by dragging (the kit's `SortableList`) or from the keyboard.
- **The step editor, on the right:** the step's id, its block, one field per input, for-each, and where a failure leads. An input's field opens a picker of everything that could feed it at that point, grouped by where it comes from, each marked as fitting or not and why not.
- **Checks, along the bottom:** always in view. It lists what fails first, then what holds.

## Checks: where each kind of failure shows

The validator runs in stages, and a later stage runs only when the earlier ones passed. The panel says so: with a wiring problem it shows "the 7 checks have not run", not seven green marks.

| `ValidationFailure` | In the panel | In the step list |
|---|---|---|
| `Structure` | One row per error, with its place | The step or the input it names is marked; "Go to" selects it |
| `Size` | One row: how many steps, or edges into one step, against the cap | The step with too many edges into it |
| `Cycle` | One row naming the steps on the cycle | Those steps are lit |
| `Wiring` | One row per error: what the input takes, what it was given, and a way to put it right | The step is marked, and the input's field in the step editor says the same |
| `TooManyPaths` | One row: the recipe has more paths than can be walked | Nothing |
| `Invariants` | One row per rule that fails, not per path: how many paths it fails on, the shortest of them in words, and a hint. "Show path" lights that path | The steps on the path are lit, and the step at fault is marked |

A violation comes per path, and a recipe may have thousands of paths, so the panel groups them by rule and message and shows the shortest path first.

The editor validates in the browser with core's `validate` and the catalog from `GET /api/blocks`. The engine validates again when a draft is published and is the one that decides.

## The API

For M4's Part A to specify. Published versions and drafts are in the engine's D1 database from M4, as [decision 0004](../decisions/0004-persistence.md) and the plan say.

| Route | Answers with | For |
|---|---|---|
| `GET /api/blocks` | `BlockCatalog` | The block picker, and validating in the browser |
| `GET /api/recipes/:id/versions` | `VersionsResponse` | The recipe's page |
| `GET /api/recipes/:id/versions/:version` | A `Recipe` | Reading an earlier version, and the publish dialog's "since v3" |
| `POST /api/recipes` | A `Draft` | "New recipe" |
| `GET /api/recipes/:id/draft` | A `Draft` | Opening the editor |
| `PUT /api/recipes/:id/draft` | `DraftSaved` | Saving, two seconds after the last edit |
| `DELETE /api/recipes/:id/draft` | Nothing | "Discard draft" |
| `POST /api/recipes/:id/publish` | `Published` | Publishing |

Two tables: `recipe_versions` (id, version, the document, who published it and when), which is only ever added to, and `recipe_drafts` (id, the document, its revision, the version it is based on, who saved it and when), one row per recipe. The recipe files the engine is deployed with become version rows the first time a stage with M4 starts.

```ts
// C2: the Schemas of the API the builder needs, beside M3's. They belong in packages/core.
import { Actor, BlockSpec, Recipe, RecipeId, Version } from "@aemeth/core"
import { Schema } from "effect"

const EpochMillis = Schema.Int
/** Counts every save of a draft, so a save made on an older copy is refused, not merged. */
export const Revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** GET /api/blocks: every block the engine has, and whether it can run it yet. */
export const BlockCatalog = Schema.Struct({
  blocks: Schema.Array(Schema.Struct({ spec: BlockSpec, implemented: Schema.Boolean }))
})

/** One published version. Published versions are never changed or removed. */
export const VersionSummary = Schema.Struct({
  version: Version,
  publishedBy: Actor,
  publishedAt: EpochMillis
})
/** GET /api/recipes/:id/versions, newest first; GET /api/recipes/:id/versions/:version is a `Recipe`. */
export const VersionsResponse = Schema.Struct({ versions: Schema.Array(VersionSummary) })

/** GET /api/recipes/:id/draft. A recipe has at most one draft. */
export const Draft = Schema.Struct({
  recipe: Recipe,
  revision: Revision,
  /** The published version it started from, or null for a recipe that has never been published. */
  basedOn: Schema.NullOr(Version),
  savedBy: Actor,
  savedAt: EpochMillis
})
export type Draft = typeof Draft.Type

/** POST /api/recipes: starts a recipe as a draft with no steps. */
export const CreateRequest = Schema.Struct({ id: RecipeId, title: Schema.String })
/** PUT /api/recipes/:id/draft: saved only if `revision` is the one the server holds. */
export const SaveDraftRequest = Schema.Struct({ recipe: Recipe, revision: Revision })
export const DraftSaved = Schema.Struct({ revision: Revision, savedAt: EpochMillis })
/** POST /api/recipes/:id/publish: the engine validates the draft at `revision` itself. */
export const PublishRequest = Schema.Struct({ revision: Revision })
export const Published = Schema.Struct({ version: Version })

/** What the builder's routes add to the ways the API says no. */
export const BuilderRefusal = Schema.Union([
  Schema.Struct({ error: Schema.Literal("NoIdentity") }),
  Schema.Struct({ error: Schema.Literal("RecipeNotFound"), id: Schema.String }),
  Schema.Struct({ error: Schema.Literal("RecipeExists"), id: RecipeId }),
  Schema.Struct({ error: Schema.Literal("NoDraft"), id: RecipeId }),
  /** Someone saved the draft since this copy was read. */
  Schema.Struct({ error: Schema.Literal("DraftChanged"), revision: Revision, savedBy: Actor }),
  /**
   * The engine's own validation refused the draft. It names the stage; the UI validates again
   * with the same function and a fresh catalog, and shows what it finds.
   */
  Schema.Struct({
    error: Schema.Literal("PublishRefused"),
    stage: Schema.Literals(["Decode", "Structure", "Size", "Cycle", "Wiring", "TooManyPaths", "Invariants"])
  }),
  Schema.Struct({ error: Schema.Literal("Unreachable") })
])
export type BuilderRefusal = typeof BuilderRefusal.Type
```

## The editor

```ts
import { BlockId, BlockSpec, Binding, Name, Recipe, RecipeId, StepId, validate, Version } from "@aemeth/core"
import { Command, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Context, Effect, Result, Schema } from "effect"
import { BuilderRefusal, DraftSaved, Published, Revision } from "./api.ts"

/** The builder's writes. Its Layer over HttpClient is M4's. */
export class Drafts extends Context.Service<Drafts, {
  save(recipe: Recipe, revision: number): Effect.Effect<typeof DraftSaved.Type, { readonly refusal: BuilderRefusal }>
  publish(id: RecipeId, revision: number): Effect.Effect<typeof Published.Type, { readonly refusal: BuilderRefusal }>
}>()("web/Drafts") {}

/** Where a step that fails, or a gate that is denied, leads. What the list editor can draw. */
export const FailureTarget = UiSchema.TaggedEnum({
  /** No edge: the main path ends as failed and the undo phase runs. */
  Default: {},
  EndFailed: { undo: Schema.Literals(["Run", "Skip"]) },
  /** The first step of a failure path. */
  Path: { step: StepId }
})

/** Which path the step list is showing, if any: one of `validate`'s, by its place in the list. */
export const Showing = UiSchema.TaggedEnum({
  Nothing: {},
  Path: { index: Schema.Int },
  /** The path of one violation of one rule. */
  Violation: { rule: Schema.String, index: Schema.Int }
})

export const SaveState = UiSchema.TaggedEnum({
  Saved: {},
  Unsaved: {},
  Saving: {},
  /** The server holds a newer draft. Nothing is saved over it. */
  Conflict: { savedBy: Schema.String },
  Failed: { refusal: BuilderRefusal }
})
export const PublishStage = UiSchema.TaggedEnum({
  Closed: {},
  Confirming: {},
  Publishing: {},
  Refused: { refusal: BuilderRefusal }
})

export const RecipeEditorMessage = UiSchema.TaggedEnum({
  // The step list
  ClickedStep: { step: StepId },
  ClickedAddStep: { section: Schema.Literals(["Main", "Finally"]), after: Schema.NullOr(StepId) },
  PickedBlock: { step: StepId, block: BlockId, version: Version },
  RenamedStep: { step: StepId, to: StepId },
  ClickedRemoveStep: { step: StepId },
  MovedStep: { step: StepId, before: Schema.NullOr(StepId) },
  PickedFailureTarget: { step: StepId, target: FailureTarget },
  // The step editor
  PickedBinding: { step: StepId, input: Name, binding: Binding },
  ClearedBinding: { step: StepId, input: Name },
  ToggledForEach: { step: StepId, on: Schema.Boolean },
  PickedForEachOver: { step: StepId, over: Binding },
  PickedOnItemFailure: { step: StepId, onItemFailure: Schema.Literals(["Stop", "Continue"]) },
  // The checks panel
  ClickedShowPath: { showing: Showing },
  // Saving, which a Subscription asks for two seconds after the last edit
  RequestedSave: {},
  SucceededSaveDraft: { revision: Revision },
  FailedSaveDraft: { refusal: BuilderRefusal },
  // Publishing
  ClickedPublish: {},
  RequestedClosePublish: {},
  ClickedConfirmPublish: {},
  SucceededPublishRecipe: { version: Version },
  FailedPublishRecipe: { refusal: BuilderRefusal }
})
export const RecipeEditorEvents = UiSchema.TaggedEnum({ Published: { version: Version } })

export class SaveDraft extends Command.Service<SaveDraft>()("recipes/SaveDraft", {
  args: { recipe: Recipe, revision: Revision },
  success: RecipeEditorMessage,
  // A newer edit's save takes the place of one still waiting.
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const drafts = yield* Drafts
    return ({ recipe, revision }) =>
      drafts.save(recipe, revision).pipe(Effect.match({
        onSuccess: (saved) => RecipeEditorMessage.SucceededSaveDraft({ revision: saved.revision }),
        onFailure: (error) => RecipeEditorMessage.FailedSaveDraft({ refusal: error.refusal })
      }))
  }))
}
export class PublishRecipe extends Command.Service<PublishRecipe>()("recipes/PublishRecipe", {
  args: { id: RecipeId, revision: Revision },
  success: RecipeEditorMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const drafts = yield* Drafts
    return ({ id, revision }) =>
      drafts.publish(id, revision).pipe(Effect.match({
        onSuccess: (published) => RecipeEditorMessage.SucceededPublishRecipe({ version: published.version }),
        onFailure: (error) => RecipeEditorMessage.FailedPublishRecipe({ refusal: error.refusal })
      }))
  }))
}

// The edits are pure functions over a recipe document, in `domain/`. Two are written out here;
// the rest are M4's. An edit never refuses: a draft that no longer holds together is a state,
// and the checks panel says what is wrong with it.
export const removeStep = (recipe: Recipe, step: StepId): Recipe => ({
  ...recipe,
  nodes: recipe.nodes.filter((node) => node.id !== step),
  edges: recipe.edges.filter((edge) => edge.from !== step && !(edge.to._tag === "Step" && edge.to.id === step)),
  finally: recipe.finally.filter((id) => id !== step)
})
export const setBinding = (recipe: Recipe, step: StepId, input: Name, binding: Binding): Recipe => ({
  ...recipe,
  nodes: recipe.nodes.map((node) => node.id === step ? { ...node, inputs: { ...node.inputs, [input]: binding } } : node)
})
export declare const addStep: (recipe: Recipe, section: "Main" | "Finally", after: StepId | null) => Recipe
export declare const setBlock: (recipe: Recipe, step: StepId, block: BlockId, version: Version) => Recipe
export declare const renameStep: (recipe: Recipe, step: StepId, to: StepId) => Recipe
export declare const moveStep: (recipe: Recipe, step: StepId, before: StepId | null) => Recipe
export declare const setFailureTarget: (recipe: Recipe, step: StepId, target: typeof FailureTarget.Type) => Recipe
/** Whether the list editor can draw this recipe: a main path, failure paths that end, and `finally`. */
export declare const listShape: (recipe: Recipe) => Result.Result<unknown, "NotAList">

/** Whether the draft passes every stage of the validator, with the catalog the editor was given. */
export const holds = (draft: Recipe, blocks: ReadonlyArray<BlockSpec>): boolean => Result.isSuccess(validate(draft, blocks))

const RecipeEditorDef = Html.component({
  name: "RecipeEditor",
  props: Schema.Struct({
    /** The draft as loaded. A seed: the Model holds the draft from then on. */
    initialDraft: Recipe,
    initialRevision: Revision,
    blocks: Schema.Array(BlockSpec)
  }),
  model: Schema.Struct({
    // The draft is the user's own work, so it is Model and not query data.
    draft: Recipe,
    revision: Revision,
    /** Counts edits, so the save Subscription restarts its wait on each. */
    edits: Schema.Int,
    selected: Schema.NullOr(StepId),
    showing: Showing,
    save: SaveState,
    publish: PublishStage
  }),
  message: RecipeEditorMessage,
  events: RecipeEditorEvents
})

// Every edit: one more edit counted, the save marked as owed, and no path shown.
const edited = { edits: (n: number) => n + 1, save: SaveState.Unsaved(), showing: Showing.Nothing() }
const canEdit = (publish: typeof PublishStage.Type): boolean => publish._tag === "Closed" || publish._tag === "Refused"

export const RecipeEditor = RecipeEditorDef.make({
  init: ($) => ({
    draft: $.props.initialDraft,
    revision: $.props.initialRevision,
    edits: 0,
    selected: null,
    showing: Showing.Nothing(),
    save: SaveState.Saved(),
    publish: PublishStage.Closed()
  }),
  update: {
    ClickedStep: ($, { step }) => $.evolve({ selected: step }),
    ClickedAddStep: ($, { after, section }) =>
      canEdit($.model.publish) ? $.evolve({ draft: (draft) => addStep(draft, section, after), ...edited }) : $.model,
    PickedBlock: ($, { block, step, version }) =>
      canEdit($.model.publish) ? $.evolve({ draft: (draft) => setBlock(draft, step, block, version), ...edited }) : $.model,
    RenamedStep: ($, { step, to }) =>
      canEdit($.model.publish)
        ? $.evolve({ draft: (draft) => renameStep(draft, step, to), selected: to, ...edited })
        : $.model,
    ClickedRemoveStep: ($, { step }) =>
      canEdit($.model.publish)
        ? $.evolve({ draft: (draft) => removeStep(draft, step), selected: null, ...edited })
        : $.model,
    MovedStep: ($, { before, step }) =>
      canEdit($.model.publish) ? $.evolve({ draft: (draft) => moveStep(draft, step, before), ...edited }) : $.model,
    PickedFailureTarget: ($, { step, target }) =>
      canEdit($.model.publish) ? $.evolve({ draft: (draft) => setFailureTarget(draft, step, target), ...edited }) : $.model,
    PickedBinding: ($, { binding, input, step }) =>
      canEdit($.model.publish) ? $.evolve({ draft: (draft) => setBinding(draft, step, input, binding), ...edited }) : $.model,
    ClearedBinding: ($) => $.model,
    ToggledForEach: ($) => $.model,
    PickedForEachOver: ($) => $.model,
    PickedOnItemFailure: ($) => $.model,
    ClickedShowPath: ($, { showing }) => $.evolve({ showing }),
    RequestedSave: ($) =>
      $.model.save._tag === "Unsaved"
        ? $.evolve({ save: SaveState.Saving() }).run(SaveDraft.make({ recipe: $.model.draft, revision: $.model.revision }))
        : $.model,
    // An edit made while the save was in flight leaves the draft unsaved again.
    SucceededSaveDraft: ($, { revision }) =>
      $.evolve({ revision, save: (save) => save._tag === "Saving" ? SaveState.Saved() : save }),
    FailedSaveDraft: ($, { refusal }) =>
      $.evolve({
        save: refusal.error === "DraftChanged" ? SaveState.Conflict({ savedBy: refusal.savedBy }) : SaveState.Failed({ refusal })
      }),
    // Publishing is offered only for a draft that is saved and holds; the engine checks it again.
    ClickedPublish: ($) =>
      $.model.publish._tag === "Closed" && $.model.save._tag === "Saved" && holds($.model.draft, $.props.blocks)
        ? $.evolve({ publish: PublishStage.Confirming() })
        : $.model,
    RequestedClosePublish: ($) =>
      $.model.publish._tag === "Confirming" || $.model.publish._tag === "Refused"
        ? $.evolve({ publish: PublishStage.Closed() })
        : $.model,
    ClickedConfirmPublish: ($) =>
      $.model.publish._tag === "Confirming"
        ? $.evolve({ publish: PublishStage.Publishing() })
          .run(PublishRecipe.make({ id: $.model.draft.id, revision: $.model.revision }))
        : $.model,
    SucceededPublishRecipe: ($, { version }) =>
      $.evolve({ publish: PublishStage.Closed() }).emit(RecipeEditorEvents.Published({ version })),
    FailedPublishRecipe: ($, { refusal }) => $.evolve({ publish: PublishStage.Refused({ refusal }) })
  },
  view: (h) => h.main()
})
```

`RecipeEditorPage` is around it: it loads the draft and the block catalog as queries and renders `RecipeEditor` with them, keyed by the recipe's id, so the editor itself has no query and can be explored as a pure Component. `StepList`, `StepEditor` and `PublishDialog` are view functions of the editor's Model in this sketch; M4 makes a Component of whichever turns out to need a Model of its own, the binding picker's open state first.

### Saving

```mermaid
stateDiagram-v2
  [*] --> Saved
  Saved --> Unsaved: any edit
  Unsaved --> Unsaved: any edit
  Unsaved --> Saving: RequestedSave / run SaveDraft
  Saving --> Saved: SucceededSaveDraft
  Saving --> Unsaved: any edit, then SucceededSaveDraft
  Saving --> Conflict: FailedSaveDraft (DraftChanged)
  Saving --> Failed: FailedSaveDraft (anything else)
  Failed --> Unsaved: any edit
  Conflict --> Unsaved: any edit
```

`RequestedSave` comes from a Subscription that waits two seconds after the last edit, as the note editor in Effect UI's own guide does. A conflict means someone saved the draft since this copy was read: nothing is written over theirs, and the editor says who and offers to load their draft or keep editing this one as a copy. That choice is M4's to draw.

### Publishing

```mermaid
stateDiagram-v2
  [*] --> Closed
  Closed --> Confirming: ClickedPublish (the draft is saved and holds)
  Confirming --> Closed: RequestedClosePublish
  Confirming --> Publishing: ClickedConfirmPublish / run PublishRecipe
  Publishing --> Closed: SucceededPublishRecipe / emit Published
  Publishing --> Refused: FailedPublishRecipe
  Refused --> Closed: RequestedClosePublish
```

While the dialog is open the draft cannot be edited, so what is confirmed is what is published.

### What was explored

Two tests ran in the scratchpad against the real `restore-drill` recipe and the real block catalog:

- The drill holds, and with `destroyTemp` removed it does not: `validate` refuses it.
- `Story.explore` tried every order, to seven moves, of removing that step, saving, opening the dialog, confirming and closing, with both answers of each Command. A publish is never sent for a draft that does not hold, and the dialog is never open over one. With the guard taken out of `ClickedPublish` the search failed at once.

## Not settled here

- **What a gate approves is not tied to what it showed.** `gate.approveDestruction` takes `stacks` and `orphans` and gives `approvedStacks` and `approvedOrphans`. Nothing in a block's declaration says which output answers which input, and the engine's `approve` checks only the outputs' names and types. So an approval sent to the API can name a stack the gate never showed, and `DestroysOnlyApproved`, which reads the recipe and not the values, still holds. This is a safety rule first and a display need second. M3's Part A settles it: the gate's declaration says which input each output is drawn from, the engine refuses an approval whose values are not all among that input's, and the gate panel reads the same field.
- **Details tab:** editing the recipe's inputs and the checks it declares is not drawn. Removing a declared check is a real weakening of that recipe, so the publish dialog names every check removed since the last version.
- **Who may publish.** Anyone who is signed in, since roles are not decided ([decision 0006](../decisions/0006-auth.md)). The version records who.
