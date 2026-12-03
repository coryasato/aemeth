import {
  Actor,
  EpochMillis,
  Name,
  Recipe,
  Revision,
  StepId,
  StepPlace,
  Version,
} from "@aemeth/core";
import { CheckFieldName, DeclarableRule, DetailsField } from "#domain/details";
import { ApiRefusal } from "#domain/refusal";
import { Theme } from "#domain/theme";
import { Router, UiSchema } from "@effect/ui";
import { Schema } from "effect";

// The editor's Model and Messages (M4, "The web app"; design/builder.md, "The editor"), apart
// from the Component, so that the step editor's view can send them.

/**
 * Whether the draft as it is here is the draft the engine holds (builder.md, "Saving").
 * `Saving` is exactly while a save is in flight; an edit made meanwhile is remembered in it, so
 * the answer leaves the draft unsaved again.
 */
export const SaveState = UiSchema.TaggedEnum({
  Saved: {},
  Unsaved: {},
  Saving: { edited: Schema.Boolean },
  /** The engine holds a newer draft, at this revision. Nothing is saved over it unasked (M4 decision 11). */
  Conflict: { revision: Revision, savedBy: Actor },
  Failed: { refusal: ApiRefusal },
});
export type SaveState = typeof SaveState.Type;

/** The picker that adds a step: where the step would go, what it is drawn under, and its filter. */
const Adding = Schema.Struct({
  place: StepPlace,
  /** "Main", "Finally", or the step whose card it opens under. */
  under: Schema.String,
  text: Schema.String,
});

/** The picker of sources that is open in the step editor: an input's, or the for-each's for `null`. */
const Picking = Schema.Struct({ input: Schema.NullOr(Name), text: Schema.String });

/**
 * Text a person wrote that is not yet a value the draft can hold: a step id that is taken, a
 * literal that does not fit. It stays the field's, with what is wrong, and the draft stays a
 * document the engine will take (M4 decision 21).
 */
const Problem = Schema.Struct({
  step: StepId,
  /** `null` for the step's id, an input's name for its literal. */
  input: Schema.NullOr(Name),
  text: Schema.String,
  says: Schema.String,
});

/** Whether the person is on their way out with the draft not saved (M4 decision 44). */
export const Leaving = UiSchema.TaggedEnum({
  No: {},
  /** A navigation away was held: it runs once the draft is saved. */
  Held: { attempt: Router.Attempt },
  /** The person chose to leave without saving: nothing holds a navigation any more. */
  Abandoned: {},
});

/**
 * Whether the person is publishing or discarding the draft. Outside `Editing` the draft is not
 * edited: the publish drawer shows what will be published, and nothing changes under it. The
 * drawer opens only over a draft that holds and is saved (decision 0013), which is why it is the
 * Model's and not the address's.
 */
export const Finish = UiSchema.TaggedEnum({
  Editing: {},
  /** The publish drawer is open, waiting for "Publish" or "Go back". */
  ConfirmingPublish: {},
  /** The publish is in flight. */
  Publishing: {},
  /** The engine did not publish it: the drawer stays open and says why. */
  PublishFailed: { refusal: ApiRefusal },
  /** The dialog that asks whether to throw the draft away is open. */
  ConfirmingDiscard: {},
  Discarding: {},
  DiscardFailed: { refusal: ApiRefusal },
  /** Published or discarded: the editor is on its way out, and nothing is edited or saved. */
  Done: {},
});
export type Finish = typeof Finish.Type;

/**
 * Text a person wrote in a field of Details that is not yet a value the draft can hold: an empty
 * title, an input's name that is taken. Each field keeps its own, whatever is edited elsewhere.
 */
const FieldProblem = Schema.Struct({
  field: DetailsField,
  text: Schema.String,
  says: Schema.String,
});
export type FieldProblem = typeof FieldProblem.Type;

/** The form that declares a check, while it is open: its rule, once chosen, and what it is about so far. */
const NewCheck = Schema.Struct({
  rule: Schema.NullOr(DeclarableRule),
  about: Schema.Struct({
    input: Schema.optionalKey(Schema.String),
    made: Schema.optionalKey(Schema.String),
    step: Schema.optionalKey(Schema.String),
    then: Schema.optionalKey(Schema.String),
    requires: Schema.optionalKey(Schema.String),
    gate: Schema.optionalKey(Schema.String),
  }),
});

export const RecipeEditorModel = Schema.Struct({
  // The draft is the person's own work, so it is Model and not query data.
  draft: Recipe,
  revision: Revision,
  savedAt: EpochMillis,
  /** Counts edits, so the autosave's wait starts again on each. */
  edits: Schema.Int,
  save: SaveState,
  adding: Schema.NullOr(Adding),
  picking: Schema.NullOr(Picking),
  problem: Schema.NullOr(Problem),
  leaving: Leaving,
  /** The failing check whose shortest path is lit on the cards, by its row's key (design decision 69). */
  shown: Schema.NullOr(Schema.String),
  /** The path chosen in the chooser while the draft holds, by its choice's key. */
  choice: Schema.NullOr(Schema.String),
  fieldProblems: Schema.Array(FieldProblem),
  newCheck: Schema.NullOr(NewCheck),
  finish: Finish,
});
export type RecipeEditorModel = typeof RecipeEditorModel.Type;

/** One of the editor's lists, as a Message names it: the main path with `finally`, or a failure path by its first step. */
const List = Schema.NullOr(StepId);

export const RecipeEditorMessage = UiSchema.TaggedEnum({
  // The spine
  ClickedStep: { step: StepId },
  ClickedAdd: { place: StepPlace, under: Schema.String },
  UpdatedAddText: { text: Schema.String },
  /** A block chosen for the step being added, as `id@version`. */
  PickedBlock: { key: Schema.String },
  /** The card at `from` of a list is to end up at `to`; `list` is null for the main path with `finally`. */
  MovedStep: { list: List, from: Schema.Int, to: Schema.Int },
  /** Escape, or a press on what a picker was opened from: whichever picker is open closes. */
  RequestedClosePickers: {},
  // The step editor
  ChangedStepId: { step: StepId, text: Schema.String },
  ChangedStepBlock: { step: StepId, key: Schema.String },
  ClickedRemoveStep: { step: StepId },
  ClickedCloseStep: {},
  /** An input's picker of sources, or the for-each's for `null`: opened, or closed if it was open. */
  ToggledPicker: { input: Schema.NullOr(Name) },
  UpdatedPickerText: { text: Schema.String },
  /** A source chosen, by its binding's key. */
  PickedSource: { step: StepId, input: Schema.NullOr(Name), key: Schema.String },
  ClearedBinding: { step: StepId, input: Name },
  ChangedLiteral: { step: StepId, input: Name, text: Schema.String },
  ToggledForEach: { step: StepId, on: Schema.Boolean },
  ChangedOnItemFailure: { step: StepId, value: Schema.String },
  /** Where the step leads when it fails, as the `select`'s value. */
  ChangedFailureTarget: { step: StepId, key: Schema.String },
  ChangedFailurePathEnd: { head: StepId, undo: Schema.String },
  // The checks, the path chooser and the lane
  /** The checks' button in the bar: opens the drawer on them, or closes it. */
  ClickedChecks: {},
  /** A failing check's "Show path": lights its shortest path, or puts it away. */
  ClickedShowPath: { key: Schema.String },
  /** "Go to" on a problem: the step selected, with the input's picker open if there is one. */
  ClickedGoTo: { step: StepId, input: Schema.NullOr(Name) },
  ClickedChoice: { key: Schema.String },
  ClickedLane: { lane: Schema.Literals(["paths", "values"]) },
  ClickedTab: { tab: Schema.Literals(["steps", "details"]) },
  // Details
  ChangedTitle: { text: Schema.String },
  ChangedDescription: { text: Schema.String },
  ChangedInputName: { name: Name, text: Schema.String },
  ChangedInputType: { name: Name, key: Schema.String },
  ClickedRemoveInput: { name: Name },
  ClickedAddInput: {},
  ClickedRemoveCheck: { index: Schema.Int },
  ClickedNewCheck: {},
  ChangedNewCheckRule: { rule: Schema.NullOr(DeclarableRule) },
  ChangedNewCheckAbout: { field: CheckFieldName, value: Schema.String },
  ClickedAddCheck: {},
  ClickedCancelCheck: {},
  // Saving, which a Subscription asks for two seconds after the last edit
  RequestedSave: {},
  SucceededSaveDraft: { revision: Revision, savedAt: EpochMillis },
  FailedSaveDraft: { refusal: ApiRefusal },
  ClickedKeepMine: {},
  ClickedLoadTheirs: {},
  ClickedRetrySave: {},
  // Leaving with the draft not saved: the navigation is held, and the draft saved first
  RequestedLeave: { attempt: Router.Attempt },
  ClickedLeaveUnsaved: {},
  ClickedStay: {},
  ClickedTheme: {},
  // Publishing and discarding
  /** "N changes since vN": the marks on the cards and the line of changes, shown or put away. */
  ClickedChanges: {},
  /** "Publish vN" in the bar: opens the publish drawer, if the draft holds and is saved. */
  ClickedPublish: {},
  /** "Publish vN" in the drawer. */
  ClickedConfirmPublish: {},
  /** "Go back" in the drawer, or in the dialog that asks about a discard. */
  ClickedGoBack: {},
  SucceededPublish: { version: Version },
  FailedPublish: { refusal: ApiRefusal },
  ClickedDiscard: {},
  ClickedConfirmDiscard: {},
  SucceededDiscard: {},
  FailedDiscard: { refusal: ApiRefusal },
});
export type RecipeEditorMessage = typeof RecipeEditorMessage.Type;

export const RecipeEditorEvents = UiSchema.TaggedEnum({
  /** The theme the switcher in the editor's bar asks for; the app owns it. */
  RequestedTheme: { theme: Theme },
  /** After a conflict: the person asked for the draft the engine holds, in place of theirs. */
  RequestedTheirDraft: {},
});
