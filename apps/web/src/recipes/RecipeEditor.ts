import {
  addCheck,
  addInput,
  addStep,
  BlockCatalog,
  clearBinding,
  clearForEach,
  Draft,
  hasChanges,
  listShape,
  moveStep,
  Name,
  nextStepId,
  own,
  Prose,
  Recipe,
  removeCheck,
  removeInput,
  RecipeId,
  removeStep,
  renameInput,
  renameStep,
  Revision,
  sameCheck,
  setBinding,
  setBlock,
  setFailurePathEnd,
  setFailureTarget,
  setDescription,
  setForEach,
  setInputType,
  setTitle,
  StepId,
} from "@aemeth/core";
import type { Binding, BlockSpec, ListShape, StepPlace } from "@aemeth/core";
import { ConfirmDialog } from "#components/ConfirmDialog";
import { Icon } from "#components/icons";
import { Spine } from "#components/Spine";
import { StateChip } from "#components/StateChip";
import { ThemeButton } from "#components/ThemeButton";
import { UpdatedAt } from "#components/UpdatedAt";
import {
  bindingWords,
  blockChoices,
  blockKey,
  checkedOf,
  checksWords,
  literalOf,
  notAListWords,
  placeOfMove,
  sourcesOf,
  targetChoices,
  typeWords,
  withSource,
} from "#domain/editor";
import type { BlockChoice, Target } from "#domain/editor";
import { checkedRowsOf, faultNotesOf, pathWords } from "#domain/checks";
import { checkOfForm, DetailsField, nextInputName, sameField, typeChoices } from "#domain/details";
import { ApiRefusal } from "#domain/refusal";
import { RecipesTag } from "#domain/tags";
import { changeLinesOf, changeMarksOf, changesFor, touchWords } from "#domain/changes";
import { checksOf, choicesOf, endsOf, marksOf, shownMarksOf } from "#domain/spine";
import { valueColumnsOf } from "#domain/values";
import { nextTheme, Theme } from "#domain/theme";
import { plural } from "#domain/preview";
import { stateLabel, wordsOf } from "#domain/wording";
import { Api } from "#services/Api";
import { layoutOf } from "@aemeth/spine";
import { Command, Component, Head, Router, Subscription } from "@effect/ui";
import { Html, HtmlSubscription } from "@effect/ui/html";
import { Effect, Layer, Option, Result, Schema, Stream } from "effect";
import { AppRoute } from "../routes";
import type { FieldProblem } from "./editorModel";
import {
  Finish,
  Leaving,
  RecipeEditorEvents,
  RecipeEditorMessage,
  RecipeEditorModel,
  SaveState,
} from "./editorModel";
import { ChecksDrawer } from "./ChecksDrawer";
import { DetailsTab } from "./DetailsTab";
import { changeRow, PublishDrawer } from "./PublishDrawer";
import { blockSummary, StepEditor } from "./StepEditor";

const EditRoute = AppRoute.subset(["RecipeEdit"]);
type EditRoute = typeof EditRoute.Type;

/**
 * Saves the draft against the revision this copy was read at. The engine refuses it if it holds
 * another, and nothing is merged. It reads no query again: the draft is the editor's from the
 * moment it opens.
 */
export class SaveDraft extends Command.Service<SaveDraft>()("recipes/SaveDraft", {
  args: { recipe: Recipe, revision: Revision },
  success: RecipeEditorMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ recipe, revision }) =>
        api.saveDraft(recipe, revision).pipe(
          Effect.match({
            onSuccess: (saved) => RecipeEditorMessage.SucceededSaveDraft(saved),
            onFailure: (error) => RecipeEditorMessage.FailedSaveDraft({ refusal: error.refusal }),
          }),
        );
    }),
  );
}

/**
 * Publishes the draft at the revision this copy holds. The engine validates it again and
 * decides; the recipe's queries are read again either way.
 */
export class PublishRecipe extends Command.Service<PublishRecipe>()("recipes/PublishRecipe", {
  args: { recipeId: RecipeId, revision: Revision },
  success: RecipeEditorMessage,
  invalidates: () => [RecipesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ recipeId, revision }) =>
        api.publish(recipeId, revision).pipe(
          Effect.match({
            onSuccess: ({ version }) => RecipeEditorMessage.SucceededPublish({ version }),
            onFailure: (error) => RecipeEditorMessage.FailedPublish({ refusal: error.refusal }),
          }),
        );
    }),
  );
}

/** Throws the draft at the revision this copy holds away. */
export class DiscardDraft extends Command.Service<DiscardDraft>()("recipes/DiscardDraft", {
  args: { recipeId: RecipeId, revision: Revision },
  success: RecipeEditorMessage,
  invalidates: () => [RecipesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ recipeId, revision }) =>
        api.discard(recipeId, revision).pipe(
          Effect.match({
            onSuccess: () => RecipeEditorMessage.SucceededDiscard(),
            onFailure: (error) => RecipeEditorMessage.FailedDiscard({ refusal: error.refusal }),
          }),
        );
    }),
  );
}

const specs = new WeakMap<BlockCatalog, ReadonlyArray<BlockSpec>>();

/** The catalog's declarations, the same array for the same catalog. */
const specsOf = (catalog: BlockCatalog): ReadonlyArray<BlockSpec> => {
  const found = specs.get(catalog);
  if (found !== undefined) {
    return found;
  }
  const made = catalog.blocks.map((each) => each.spec);
  specs.set(catalog, made);
  return made;
};

/** The route with a step selected and its editor open, or with none. */
const selecting = (route: EditRoute, step: StepId | undefined) =>
  Router.patchSearch(AppRoute, route, {
    step,
    drawer: step === undefined ? undefined : ("step" as const),
  }).pipe(Command.asNoop);

/**
 * What an edit changes besides the draft: one more edit counted and the save owed. An edit that
 * changed nothing changes nothing here. A conflict stays one until the person has chosen, so
 * that the autosave does not ask the engine again every two seconds.
 */
const changed = (model: RecipeEditorModel, draft: Recipe) =>
  // Nothing is edited while the draft is being published or discarded. Some of core's edits give
  // a new object for a document that says the same, so what counts is what the document says.
  model.finish._tag !== "Editing" ||
  draft === model.draft ||
  JSON.stringify(draft) === JSON.stringify(model.draft)
    ? {}
    : {
        draft,
        edits: model.edits + 1,
        problem: null,
        save:
          model.save._tag === "Saving"
            ? SaveState.Saving({ edited: true })
            : model.save._tag === "Conflict"
              ? model.save
              : SaveState.Unsaved(),
      };

/** The save of the draft as it is, at a revision. */
const saving = (model: RecipeEditorModel, revision: Revision = model.revision) =>
  SaveDraft.make({ recipe: model.draft, revision });

/** Runs a navigation that was held. The block is let go in the same update, or it is held again. */
const leave = (attempt: Router.Attempt) => Router.Retry.make({ attempt }).pipe(Command.asNoop);

/** Whether the list editor can draw the draft; one it cannot is read-only (design decision 47). */
const editable = (draft: Recipe): boolean => Result.isSuccess(listShape(draft));

/** Why the draft cannot be published as it is here, in words for the button; none if it can. */
const notPublishable = (
  model: RecipeEditorModel,
  published: Recipe | null,
  blocks: ReadonlyArray<BlockSpec>,
  result: ReturnType<typeof checkedOf>,
  changes: ReturnType<typeof changesFor> | null,
): string | undefined => {
  if (!editable(model.draft)) {
    return "The editor cannot draw this recipe, so it is not published from here.";
  }
  if (Result.isFailure(result)) {
    return "Its checks must hold before it is published.";
  }
  if (published !== null && changes !== null && !hasChanges(changes)) {
    return `Nothing has changed since v${published.version}.`;
  }
  if (model.save._tag !== "Saved") {
    return "The draft is published once it is saved.";
  }
  if (model.leaving._tag !== "No") {
    return "You are leaving the editor.";
  }
  return publishable(model, published, blocks) ? undefined : "It cannot be published yet.";
};

/**
 * Whether the draft can be published as it is here (decision 0013): the list editor draws it,
 * its checks hold, it is saved, nobody is leaving, and it changes something of the version it
 * is based on. The publish drawer opens only then, and a publish is sent only then.
 */
const publishable = (
  model: RecipeEditorModel,
  published: Recipe | null,
  blocks: ReadonlyArray<BlockSpec>,
): boolean =>
  model.save._tag === "Saved" &&
  model.leaving._tag === "No" &&
  editable(model.draft) &&
  Result.isSuccess(checkedOf(model.draft, blocks)) &&
  (published === null || hasChanges(changesFor(published, model.draft, blocks)));

const stepIdOf = Schema.decodeOption(StepId);
const nameOf = Schema.decodeOption(Name);
const proseOf = Schema.decodeOption(Prose);

/** Why text is not `Prose`: it is empty, or longer than 2,000 characters. */
const proseWords = (text: string, what: string): string =>
  text.trim() === ""
    ? `${what} cannot be empty.`
    : `${what} is at most 2,000 characters; this is ${text.trim().length}.`;

/** The problems of Details with the one of a field put in, or taken out for `null`. */
const problemsWith = (
  problems: ReadonlyArray<FieldProblem>,
  field: DetailsField,
  problem: { readonly text: string; readonly says: string } | null,
): ReadonlyArray<FieldProblem> => [
  ...problems.filter((each) => !sameField(each.field, field)),
  ...(problem === null ? [] : [{ field, ...problem }]),
];

const RecipeEditorDef = Html.component({
  name: "RecipeEditor",
  props: Schema.Struct({
    route: EditRoute,
    /** The draft as loaded. A seed: the Model holds the draft from then on. */
    initial: Draft,
    catalog: BlockCatalog,
    timeZone: Schema.String,
    theme: Theme,
    /** The published version the draft was made from, or null for a recipe never published. */
    published: Schema.NullOr(Recipe),
    /** Why the draft could not be read again, after "Load their draft" asked for it. */
    theirsRefused: Schema.optional(ApiRefusal),
  }),
  model: RecipeEditorModel,
  message: RecipeEditorMessage,
  events: RecipeEditorEvents,
  // The editor starts from the draft as read, never from a Model the history kept: that one
  // may say a save is in flight that is not, at a revision the engine has moved on from.
  restore: false,
});

/** The picker that adds a step: the blocks that fit at the place first, then the rest with what is missing. */
const AddPicker = RecipeEditorDef.fragment(
  (
    h,
    options: {
      readonly choices: ReadonlyArray<BlockChoice>;
      readonly text: string;
      readonly where: string;
    },
  ) => {
    const row = (choice: BlockChoice) =>
      h.button
        .key(choice.key)
        .class(`src block ${choice.fits ? "" : "no"}`)
        .attr("type", "button")
        .on("click", RecipeEditorMessage.PickedBlock({ key: choice.key }))
        .children(
          h.span.class("mono").children(`${choice.spec.id} v${choice.spec.version}`),
          h.span
            .class("col minw0")
            .children(
              h.span.children(choice.spec.title),
              h.span.class("muted small").children(blockSummary(choice.spec)),
            ),
          h.span.class("muted srcfit").children(choice.says),
        );
    const fits = options.choices.filter((choice) => choice.fits);
    const rest = options.choices.filter((choice) => !choice.fits);
    return h.div
      .class("picker addpicker")
      .attrs({ role: "dialog", "aria-label": `Add a step ${options.where}` })
      .children(
        h.div.class("row gap6").children(
          h.input
            .class("input grow")
            .attrs({
              type: "search",
              "aria-label": "Find a block",
              placeholder: "Find a block by name or by what it takes",
            })
            .value(options.text)
            .on("input", ({ value }) => RecipeEditorMessage.UpdatedAddText({ text: value })),
          h.span.class("muted small").children(options.where),
        ),
        options.choices.length === 0
          ? h.span.class("muted small").children("No block matches.")
          : null,
        fits.length === 0
          ? null
          : h.span.class("h2").children("Fits here: every input it needs can be fed at this point"),
        ...fits.map(row),
        rest.length === 0
          ? null
          : h.span.class("h2").children("Needs something this recipe does not have yet"),
        ...rest.map(row),
        h.div
          .class("row between")
          .children(
            h.span.class("muted small").children("Tab moves · Enter adds · Esc closes"),
            h.button
              .class("mini")
              .attr("type", "button")
              .on("click", RecipeEditorMessage.RequestedClosePickers())
              .children("Close"),
          ),
      );
  },
);

/** Where a step added at a place would go, in a few words. */
const placeWords = (place: StepPlace): string => {
  switch (place._tag) {
    case "After":
      return `after ${place.step}`;
    case "FirstInMain":
      return "first on the main path";
    case "FirstInFinally":
      return "first in Finally";
    case "FirstInFailurePath":
      return `before ${place.head}`;
    case "NewFailurePath":
      return `as a failure path from ${place.from}`;
  }
};

/** Where "+ Add a step" under a section puts the step: after the section's last, or first in it. */
const endOf = (shape: ListShape, section: "Main" | "Finally"): StepPlace => {
  const last = (section === "Main" ? shape.main : shape.finally).at(-1);
  return last !== undefined
    ? { _tag: "After", step: last }
    : section === "Main"
      ? { _tag: "FirstInMain" }
      : { _tag: "FirstInFinally" };
};

/**
 * The editor (M4, "The web app"; design decisions 47 to 51 and 68 to 70): a draft held in the
 * Model, edited on the spine and in the drawer beside it, and saved two seconds after the last
 * edit against the revision it was read at.
 *
 * Every edit is one of core's, which never refuses, so the draft is always a recipe document.
 * Whether it holds is `validate`'s to say, here in the browser against the catalog; the engine
 * says it again at publish. A draft the list editor cannot draw is shown and not edited.
 */
export const RecipeEditorNoDeps = RecipeEditorDef.make({
  init: ($) => ({
    draft: $.props.initial.recipe,
    revision: $.props.initial.revision,
    savedAt: $.props.initial.savedAt,
    edits: 0,
    save: SaveState.Saved(),
    adding: null,
    picking: null,
    problem: null,
    leaving: Leaving.No(),
    shown: null,
    choice: null,
    fieldProblems: [],
    newCheck: null,
    finish: Finish.Editing(),
  }),
  update: {
    // The selection is the address's, so a link to it opens the same step.
    ClickedStep: ($, { step }) =>
      $.evolve({ picking: null, problem: null }).run(selecting($.props.route, step)),
    ClickedAdd: ($, { place, under }) =>
      !editable($.model.draft)
        ? $.model
        : $.evolve({
            // Pressing what opened it closes it; another place under the same card moves it there.
            adding:
              $.model.adding?.under === under &&
              JSON.stringify($.model.adding.place) === JSON.stringify(place)
                ? null
                : { place, under, text: "" },
            picking: null,
          }),
    UpdatedAddText: ($, { text }) =>
      $.model.adding === null ? $.model : $.evolve({ adding: { ...$.model.adding, text } }),
    PickedBlock: ($, { key }) => {
      const { adding, draft } = $.model;
      const blocks = specsOf($.props.catalog);
      const spec = blocks.find((each) => blockKey(each) === key);
      if (adding === null || spec === undefined) {
        return $.model;
      }
      const id = nextStepId(draft);
      const next = addStep(draft, blocks, adding.place, spec.id, spec.version);
      return next === draft
        ? $.evolve({ adding: null })
        : $.evolve({ ...changed($.model, next), adding: null }).run(selecting($.props.route, id));
    },
    MovedStep: ($, { from, list, to }) => {
      const shape = Result.getOrUndefined(listShape($.model.draft));
      const move =
        shape === undefined
          ? undefined
          : placeOfMove(
              shape,
              list === null ? { _tag: "Main" } : { _tag: "Path", head: list },
              from,
              to,
            );
      return move === undefined
        ? $.model
        : $.evolve({
            ...changed(
              $.model,
              moveStep($.model.draft, specsOf($.props.catalog), move.step, move.place),
            ),
            // A picker was opened at a place, which the move may have made another.
            adding: null,
            picking: null,
          });
    },
    RequestedClosePickers: ($) => $.evolve({ adding: null, picking: null }),
    ChangedStepId: ($, { step, text }) => {
      const { draft } = $.model;
      const wanted = text.trim();
      if (!editable(draft) || wanted === step) {
        return $.evolve({ problem: null });
      }
      const to = stepIdOf(wanted);
      const says = Option.isNone(to)
        ? "A step's id is one word: letters and digits, starting with a small letter, as in checkArchive."
        : draft.nodes.some((node) => node.id === to.value)
          ? `Another step is named ${to.value}.`
          : undefined;
      if (Option.isNone(to) || says !== undefined) {
        return $.evolve({
          problem: { step, input: null, text, says: says ?? "" },
        });
      }
      const next = renameStep(draft, step, to.value);
      return next === draft
        ? $.model
        : $.evolve({ ...changed($.model, next), adding: null, picking: null }).run(
            selecting($.props.route, to.value),
          );
    },
    ChangedStepBlock: ($, { key, step }) => {
      const blocks = specsOf($.props.catalog);
      const spec = blocks.find((each) => blockKey(each) === key);
      return spec === undefined || !editable($.model.draft)
        ? $.model
        : $.evolve(changed($.model, setBlock($.model.draft, blocks, step, spec.id, spec.version)));
    },
    ClickedRemoveStep: ($, { step }) => {
      const next = removeStep($.model.draft, step);
      return next === $.model.draft
        ? $.model
        : $.evolve({ ...changed($.model, next), picking: null, adding: null }).run(
            selecting($.props.route, undefined),
          );
    },
    ClickedCloseStep: ($) =>
      $.evolve({ picking: null, problem: null }).run(selecting($.props.route, undefined)),
    ToggledPicker: ($, { input }) =>
      $.evolve({
        picking:
          $.model.picking !== null && $.model.picking.input === input ? null : { input, text: "" },
        adding: null,
      }),
    UpdatedPickerText: ($, { text }) =>
      $.model.picking === null ? $.model : $.evolve({ picking: { ...$.model.picking, text } }),
    PickedSource: ($, { input, key, step }) => {
      const { draft } = $.model;
      const blocks = specsOf($.props.catalog);
      const node = draft.nodes.find((each) => each.id === step);
      const target: Target = input === null ? { _tag: "ForEachOver" } : { _tag: "Input", input };
      const source =
        node === undefined || !editable(draft)
          ? undefined
          : sourcesOf(draft, blocks, step, target).find((each) => each.key === key);
      // A source that does not fit is not offered, and is not taken if it is sent.
      return node === undefined || source === undefined || source.fit._tag === "No"
        ? $.model
        : $.evolve({
            ...changed($.model, withSource(draft, node, target, source.binding)),
            picking: null,
          });
    },
    ClearedBinding: ($, { input, step }) =>
      editable($.model.draft)
        ? $.evolve(changed($.model, clearBinding($.model.draft, step, input)))
        : $.model,
    ChangedLiteral: ($, { input, step, text }) => {
      const { draft } = $.model;
      const node = draft.nodes.find((each) => each.id === step);
      const block = specsOf($.props.catalog).find(
        (each) => each.id === node?.block && each.version === node.version,
      );
      const type = own(block?.inputs ?? {}, input)?.type;
      if (type === undefined || !editable(draft)) {
        return $.model;
      }
      const value = literalOf(type, text);
      return value === undefined
        ? $.evolve({
            problem: {
              step,
              input,
              text,
              says: `That is not ${typeWords(type)}. Anything but text is written as JSON.`,
            },
          })
        : $.evolve({
            problem: null,
            ...changed($.model, setBinding(draft, step, input, { _tag: "Literal", value })),
          });
    },
    ToggledForEach: ($, { on, step }) => {
      const { draft } = $.model;
      if (!editable(draft)) {
        return $.model;
      }
      if (!on) {
        return $.evolve({ ...changed($.model, clearForEach(draft, step)), picking: null });
      }
      // It starts over the first list that fits, or over none: the checks then say so.
      const first = sourcesOf(draft, specsOf($.props.catalog), step, { _tag: "ForEachOver" }).find(
        (source) => source.fit._tag === "Fits",
      );
      const over: Binding = first?.binding ?? { _tag: "Literal", value: [] };
      return $.evolve(changed($.model, setForEach(draft, step, { over, onItemFailure: "Stop" })));
    },
    ChangedOnItemFailure: ($, { step, value }) => {
      const forEach = $.model.draft.nodes.find((each) => each.id === step)?.forEach;
      return forEach === undefined ||
        (value !== "Stop" && value !== "Continue") ||
        !editable($.model.draft)
        ? $.model
        : $.evolve(
            changed($.model, setForEach($.model.draft, step, { ...forEach, onItemFailure: value })),
          );
    },
    ChangedFailureTarget: ($, { key, step }) => {
      const { draft } = $.model;
      const shape = Result.getOrUndefined(listShape(draft));
      const choice =
        shape === undefined
          ? undefined
          : targetChoices(draft, shape, step).find((each) => each.key === key);
      return choice === undefined
        ? $.model
        : $.evolve(
            changed(
              $.model,
              setFailureTarget(draft, specsOf($.props.catalog), step, choice.target),
            ),
          );
    },
    ChangedFailurePathEnd: ($, { head, undo }) =>
      undo !== "Run" && undo !== "Skip"
        ? $.model
        : $.evolve(
            changed(
              $.model,
              setFailurePathEnd($.model.draft, specsOf($.props.catalog), head, undo),
            ),
          ),
    // The checks open in the drawer the step editor uses; closed, the drawer goes back to the
    // step selected, if there is one.
    ClickedChecks: ($) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, {
          drawer:
            $.props.route.search.drawer === "checks"
              ? $.props.route.search.step === undefined
                ? undefined
                : ("step" as const)
              : ("checks" as const),
        }).pipe(Command.asNoop),
      ),
    // One path is lit at a time: a failing check's, or the chooser's. It is lit on the spine, so
    // from Details the Steps tab is shown.
    ClickedShowPath: ($, { key }) => {
      const next = $.evolve({ shown: $.model.shown === key ? null : key, choice: null });
      return $.props.route.search.tab === "steps"
        ? next
        : next.run(
            Router.patchSearch(AppRoute, $.props.route, { tab: "steps" }).pipe(Command.asNoop),
          );
    },
    // The step at fault, in its editor on the Steps tab, with the input's picker open.
    ClickedGoTo: ($, { input, step }) =>
      $.evolve({
        adding: null,
        problem: null,
        newCheck: null,
        picking: input === null ? null : { input, text: "" },
      }).run(
        Router.patchSearch(AppRoute, $.props.route, {
          tab: "steps",
          step,
          drawer: "step" as const,
        }).pipe(Command.asNoop),
      ),
    ClickedChoice: ($, { key }) =>
      $.evolve({ choice: $.model.choice === key ? null : key, shown: null }),
    ClickedLane: ($, { lane }) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, {
          lane: lane === "values" ? ("values" as const) : undefined,
        }).pipe(Command.asNoop),
      ),
    ClickedTab: ($, { tab }) =>
      $.evolve({ adding: null, picking: null, newCheck: null }).run(
        Router.patchSearch(AppRoute, $.props.route, { tab }).pipe(Command.asNoop),
      ),
    // Details: each field is one of core's edits, and text that is not yet a value stays the
    // field's with what is wrong (M4 decision 21), whatever is edited elsewhere.
    ChangedTitle: ($, { text }) => {
      if (!editable($.model.draft)) {
        return $.model;
      }
      const field = DetailsField.Title();
      const title = proseOf(text.trim());
      return Option.isNone(title)
        ? $.evolve({
            fieldProblems: problemsWith($.model.fieldProblems, field, {
              text,
              says: proseWords(text, "A title"),
            }),
          })
        : $.evolve({
            ...changed($.model, setTitle($.model.draft, title.value)),
            fieldProblems: problemsWith($.model.fieldProblems, field, null),
          });
    },
    ChangedDescription: ($, { text }) => {
      if (!editable($.model.draft)) {
        return $.model;
      }
      const field = DetailsField.Description();
      const description = proseOf(text.trim());
      return Option.isNone(description)
        ? $.evolve({
            fieldProblems: problemsWith($.model.fieldProblems, field, {
              text,
              says: proseWords(text, "A description"),
            }),
          })
        : $.evolve({
            ...changed($.model, setDescription($.model.draft, description.value)),
            fieldProblems: problemsWith($.model.fieldProblems, field, null),
          });
    },
    ChangedInputName: ($, { name, text }) => {
      const { draft } = $.model;
      const field = DetailsField.InputName({ name });
      const wanted = text.trim();
      if (!editable(draft)) {
        return $.model;
      }
      if (wanted === name) {
        return $.evolve({ fieldProblems: problemsWith($.model.fieldProblems, field, null) });
      }
      const to = nameOf(wanted);
      const says = Option.isNone(to)
        ? "An input's name is one word: letters and digits, starting with a small letter, as in production."
        : own(draft.inputs, to.value) !== undefined
          ? `Another input is named ${to.value}.`
          : undefined;
      return Option.isNone(to) || says !== undefined
        ? $.evolve({
            fieldProblems: problemsWith($.model.fieldProblems, field, { text, says: says ?? "" }),
          })
        : $.evolve({
            ...changed($.model, renameInput(draft, name, to.value)),
            fieldProblems: problemsWith($.model.fieldProblems, field, null),
          });
    },
    ChangedInputType: ($, { key, name }) => {
      const { draft } = $.model;
      const choice = typeChoices(draft, specsOf($.props.catalog)).find((each) => each.key === key);
      return choice === undefined || !editable(draft)
        ? $.model
        : $.evolve(changed($.model, setInputType(draft, name, choice.type)));
    },
    ClickedRemoveInput: ($, { name }) =>
      editable($.model.draft)
        ? $.evolve({
            ...changed($.model, removeInput($.model.draft, name)),
            fieldProblems: problemsWith(
              $.model.fieldProblems,
              DetailsField.InputName({ name }),
              null,
            ),
          })
        : $.model,
    // A new input is named as a new step is, and given the first type there is; the person
    // renames it and chooses its type.
    ClickedAddInput: ($) => {
      const { draft } = $.model;
      const type = typeChoices(draft, specsOf($.props.catalog))[0]?.type;
      return type === undefined || !editable(draft)
        ? $.model
        : $.evolve(changed($.model, addInput(draft, nextInputName(draft), type)));
    },
    ClickedRemoveCheck: ($, { index }) => {
      const check = $.model.draft.invariants[index];
      return check === undefined || !editable($.model.draft)
        ? $.model
        : $.evolve(changed($.model, removeCheck($.model.draft, check)));
    },
    ClickedNewCheck: ($) =>
      editable($.model.draft) ? $.evolve({ newCheck: { rule: null, about: {} } }) : $.model,
    // Another rule asks about other things: what was chosen for the last one goes.
    ChangedNewCheckRule: ($, { rule }) =>
      $.model.newCheck === null ? $.model : $.evolve({ newCheck: { rule, about: {} } }),
    ChangedNewCheckAbout: ($, { field, value }) => {
      const form = $.model.newCheck;
      return form === null
        ? $.model
        : $.evolve({ newCheck: { ...form, about: { ...form.about, [field]: value } } });
    },
    // A check the draft declares already is not added, and the form stays open saying so.
    ClickedAddCheck: ($) => {
      const form = $.model.newCheck;
      const check = form === null ? undefined : checkOfForm(form.rule, form.about);
      return check === undefined ||
        !editable($.model.draft) ||
        $.model.draft.invariants.some((each) => sameCheck(each, check))
        ? $.model
        : $.evolve({ ...changed($.model, addCheck($.model.draft, check)), newCheck: null });
    },
    ClickedCancelCheck: ($) => $.evolve({ newCheck: null }),
    // One save is in flight at a time: asked for again while it is, nothing is sent.
    // Nothing is saved while the draft is published or discarded, or once it is gone.
    RequestedSave: ($) =>
      $.model.save._tag === "Unsaved" && $.model.finish._tag === "Editing"
        ? $.evolve({ save: SaveState.Saving({ edited: false }) }).run(saving($.model))
        : $.model,
    SucceededSaveDraft: ($, { revision, savedAt }) => {
      const { leaving, save } = $.model;
      if (save._tag !== "Saving") {
        return $.model;
      }
      // An edit made while the save was in flight leaves the draft unsaved again. If the person
      // is leaving, it is saved at once, and they leave when that is done.
      if (save.edited) {
        return leaving._tag !== "Held"
          ? $.evolve({ revision, savedAt, save: SaveState.Unsaved() })
          : $.evolve({ revision, savedAt, save: SaveState.Saving({ edited: false }) }).run(
              saving($.model, revision),
            );
      }
      return leaving._tag === "Held"
        ? $.evolve({ revision, savedAt, save: SaveState.Saved(), leaving: Leaving.No() }).run(
            leave(leaving.attempt),
          )
        : $.evolve({ revision, savedAt, save: SaveState.Saved() });
    },
    FailedSaveDraft: ($, { refusal }) =>
      $.model.save._tag === "Saving"
        ? $.evolve({
            save:
              refusal.error === "DraftChanged"
                ? SaveState.Conflict({ revision: refusal.revision, savedBy: refusal.savedBy })
                : SaveState.Failed({ refusal }),
          })
        : $.model,
    // "Keep mine" saves this copy at the revision the conflict named: over theirs, never merged
    // (M4 decision 11).
    ClickedKeepMine: ($) =>
      $.model.save._tag === "Conflict"
        ? $.evolve({
            revision: $.model.save.revision,
            save: SaveState.Saving({ edited: false }),
          }).run(saving($.model, $.model.save.revision))
        : $.model,
    ClickedLoadTheirs: ($) =>
      $.model.save._tag === "Conflict" ? $.emit(RecipeEditorEvents.RequestedTheirDraft()) : $.model,
    ClickedRetrySave: ($) =>
      $.model.save._tag === "Failed"
        ? $.evolve({ save: SaveState.Saving({ edited: false }) }).run(saving($.model))
        : $.model,
    // A navigation away was held, since the draft is not saved (M4 decision 9). It is saved at
    // once, and the navigation runs when it is. A save that is refused leaves the choice to the
    // person: stay, or leave without saving.
    RequestedLeave: ($, { attempt }) =>
      $.model.save._tag === "Unsaved"
        ? $.evolve({
            leaving: Leaving.Held({ attempt }),
            save: SaveState.Saving({ edited: false }),
          }).run(saving($.model))
        : $.model.save._tag === "Saved"
          ? // Held a moment ago and saved since: nothing is owed, so it runs.
            $.run(leave(attempt))
          : $.evolve({ leaving: Leaving.Held({ attempt }) }),
    ClickedLeaveUnsaved: ($) =>
      $.model.leaving._tag === "Held"
        ? $.evolve({ leaving: Leaving.Abandoned() }).run(leave($.model.leaving.attempt))
        : $.model,
    ClickedStay: ($) =>
      $.model.leaving._tag === "Held" ? $.evolve({ leaving: Leaving.No() }) : $.model,
    ClickedTheme: ($) =>
      $.emit(RecipeEditorEvents.RequestedTheme({ theme: nextTheme($.props.theme) })),
    ClickedChanges: ($) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, {
          marks: $.props.route.search.marks === "changes" ? undefined : ("changes" as const),
        }).pipe(Command.asNoop),
      ),
    // The guard of decision 0013: the drawer never opens over a draft that does not hold or is
    // not saved. Its way back takes the focus as it is drawn.
    ClickedPublish: ($) =>
      $.model.finish._tag === "Editing" &&
      publishable($.model, $.props.published, specsOf($.props.catalog))
        ? $.evolve({ finish: Finish.ConfirmingPublish(), adding: null, picking: null })
        : $.model,
    ClickedConfirmPublish: ($) =>
      ($.model.finish._tag === "ConfirmingPublish" || $.model.finish._tag === "PublishFailed") &&
      publishable($.model, $.props.published, specsOf($.props.catalog))
        ? $.evolve({ finish: Finish.Publishing() }).run(
            PublishRecipe.make({
              recipeId: $.props.route.params.recipeId,
              revision: $.model.revision,
            }),
          )
        : $.model,
    ClickedGoBack: ($) => {
      switch ($.model.finish._tag) {
        case "ConfirmingPublish":
        case "PublishFailed":
        case "ConfirmingDiscard":
        case "DiscardFailed":
          return $.evolve({ finish: Finish.Editing() });
        default:
          return $.model;
      }
    },
    // Published: the draft is gone, and the recipe's page shows the new version, its latest. The
    // editor is done: nothing is edited or saved on the way out.
    SucceededPublish: ($) =>
      $.model.finish._tag === "Publishing"
        ? $.evolve({ finish: Finish.Done(), leaving: Leaving.Abandoned() }).run(
            Router.push(
              AppRoute,
              AppRoute.Recipe({ params: $.props.route.params, search: {} }),
            ).pipe(Command.asNoop),
          )
        : $.model,
    // Someone saved the draft since: the conflict's own notice takes over, with "Load their
    // draft" and "Keep mine", and the drawer closes.
    FailedPublish: ($, { refusal }) =>
      $.model.finish._tag !== "Publishing"
        ? $.model
        : refusal.error === "DraftChanged"
          ? $.evolve({
              finish: Finish.Editing(),
              save: SaveState.Conflict({ revision: refusal.revision, savedBy: refusal.savedBy }),
            })
          : $.evolve({ finish: Finish.PublishFailed({ refusal }) }),
    // A discard is asked about first. A save in flight would change the revision it names, so it
    // waits for that; from the publish drawer it is how a draft over an old version is let go.
    ClickedDiscard: ($) =>
      ($.model.finish._tag === "Editing" || $.model.finish._tag === "PublishFailed") &&
      $.model.save._tag !== "Saving"
        ? $.evolve({ finish: Finish.ConfirmingDiscard(), adding: null, picking: null })
        : $.model,
    ClickedConfirmDiscard: ($) =>
      ($.model.finish._tag === "ConfirmingDiscard" || $.model.finish._tag === "DiscardFailed") &&
      $.model.save._tag !== "Saving"
        ? $.evolve({ finish: Finish.Discarding() }).run(
            DiscardDraft.make({
              recipeId: $.props.route.params.recipeId,
              revision: $.model.revision,
            }),
          )
        : $.model,
    // Discarded: nothing is owed any more, so nothing holds the way out. A recipe that has a
    // version shows it; one that had only this draft is gone, and the list is shown.
    SucceededDiscard: ($) =>
      $.model.finish._tag === "Discarding"
        ? $.evolve({ finish: Finish.Done(), leaving: Leaving.Abandoned() }).run(
            Router.push(
              AppRoute,
              $.props.initial.basedOn === null
                ? AppRoute.Recipes({ search: {} })
                : AppRoute.Recipe({ params: $.props.route.params, search: {} }),
            ).pipe(Command.asNoop),
          )
        : $.model,
    FailedDiscard: ($, { refusal }) =>
      $.model.finish._tag !== "Discarding"
        ? $.model
        : refusal.error === "DraftChanged"
          ? $.evolve({
              finish: Finish.Editing(),
              save: SaveState.Conflict({ revision: refusal.revision, savedBy: refusal.savedBy }),
            })
          : $.evolve({ finish: Finish.DiscardFailed({ refusal }) }),
  },
  subscriptions: ({ model }) => [
    // The autosave (M4 decision 9): `edits` is in its key, so each edit starts the wait again.
    // It waits while the draft is being published or discarded, which name its revision.
    model.save._tag === "Unsaved" &&
      model.finish._tag === "Editing" &&
      Subscription.make("autosave", model.edits, () =>
        Stream.fromEffect(
          Effect.as(Effect.sleep("2 seconds"), RecipeEditorMessage.RequestedSave()),
        ),
      ),
    // While the draft is not saved, a navigation away is held and reported, and the browser
    // warns before the page unloads.
    model.save._tag !== "Saved" &&
      model.leaving._tag !== "Abandoned" &&
      Router.blocked("editor", (attempt) => RecipeEditorMessage.RequestedLeave({ attempt })),
    // Leaving the window saves at once, without the wait.
    model.save._tag === "Unsaved" &&
      model.finish._tag === "Editing" &&
      HtmlSubscription.onWindow("blur", RecipeEditorMessage.RequestedSave()),
    (model.adding !== null || model.picking !== null) &&
      HtmlSubscription.onDocument("keydown", ({ defaultPrevented, key }) =>
        key === "Escape" && !defaultPrevented
          ? RecipeEditorMessage.RequestedClosePickers()
          : undefined,
      ),
  ],
  head: ($) => [Head.title(`Edit ${$.model.draft.title}`)],
  view: (h, model) => {
    const { catalog, initial, route, timeZone } = h.props;
    const { draft, save } = model;
    const blocks = specsOf(catalog);
    const listed = listShape(draft);
    const shape = Result.getOrUndefined(listed);
    const result = checkedOf(draft, blocks);
    const checks = checksWords(result, draft, checksOf(draft).length);
    const checked = checkedRowsOf(result, draft);
    const tab = route.search.tab;
    const selected =
      route.search.step === undefined
        ? undefined
        : draft.nodes.find((node) => node.id === route.search.step);
    const { published } = h.props;
    const changes = published === null ? null : changesFor(published, draft, blocks);
    const finish = model.finish;
    const publishOpen =
      finish._tag === "ConfirmingPublish" ||
      finish._tag === "Publishing" ||
      finish._tag === "PublishFailed";
    const discardOpen =
      finish._tag === "ConfirmingDiscard" ||
      finish._tag === "Discarding" ||
      finish._tag === "DiscardFailed";
    const lines =
      published === null || changes === null ? [] : changeLinesOf(changes, published, draft);
    // The marks are on the cards while the changes are shown, and while the publish drawer is open.
    const marked =
      changes !== null && (route.search.marks === "changes" || publishOpen)
        ? changeMarksOf(changes)
        : undefined;
    const why = notPublishable(model, published, blocks, result, changes);

    const bar = h.div.class("bar").children(
      h.nav
        .class("crumbs muted")
        .attr("aria-label", "Breadcrumb")
        .children(
          h.a.attr("href", AppRoute.Recipes.href()).children("Recipes"),
          h.span.children("/"),
          initial.basedOn === null
            ? h.span.class("id ellipsis").children(draft.id)
            : h.a
                .class("id ellipsis")
                .attr("href", AppRoute.Recipe.href({ params: route.params }))
                .children(draft.id),
          h.span.children("/"),
          h.span.children("draft"),
        ),
      h.span.class("grow"),
      h.span
        .class("muted small row gap6")
        .attrs({ role: "status", "aria-label": "Draft" })
        .children(
          save._tag === "Saved"
            ? UpdatedAt(h, {
                key: "saved",
                props: { at: model.savedAt, timeZone, label: "Saved" },
              })
            : save._tag === "Saving"
              ? model.leaving._tag === "Held"
                ? "Saving before leaving…"
                : "Saving…"
              : save._tag === "Unsaved"
                ? "Unsaved changes"
                : "Not saved",
          initial.basedOn === null ? " · not published yet" : ` · based on v${initial.basedOn}`,
        ),
      h.button
        .class(`btn checksbtn ${checks.holds ? "" : "bad"}`)
        .attrs({
          type: "button",
          "aria-pressed": route.search.drawer === "checks" ? "true" : "false",
          title: "The checks, by the validator, on this draft as it is here",
        })
        .on("click", RecipeEditorMessage.ClickedChecks())
        .children(
          Icon(h, checks.holds ? "succeeded" : "failed"),
          checks.says,
          h.span.class("muted").attr("aria-hidden", "true").children("▾"),
        ),
      published === null
        ? null
        : h.button
            .class("btn")
            .attrs({
              type: "button",
              "aria-pressed": route.search.marks === "changes" ? "true" : "false",
              title: "What changed since the version this draft was made from, marked on the steps",
            })
            .on("click", RecipeEditorMessage.ClickedChanges())
            .children(
              lines.length === 0
                ? `No changes since v${published.version}`
                : `${plural(lines.length, "change", "changes")} since v${published.version}`,
            ),
      h.button
        .class("btn")
        .attr("type", "button")
        .disabled(finish._tag !== "Editing" || save._tag === "Saving")
        .on("click", RecipeEditorMessage.ClickedDiscard())
        .children("Discard draft"),
      h.button
        .class("btn btn-primary")
        .attrs({
          type: "button",
          title: why ?? `Publish this draft as version ${draft.version}`,
        })
        .disabled(why !== undefined || finish._tag !== "Editing")
        .on("click", RecipeEditorMessage.ClickedPublish())
        .children(`Publish v${draft.version}`),
      ThemeButton(h, h.props.theme, RecipeEditorMessage.ClickedTheme()),
      ConfirmDialog(h, {
        open: discardOpen,
        title: "Discard this draft?",
        back: "Keep the draft",
        closed: RecipeEditorMessage.ClickedGoBack(),
        body: [
          h.p
            .key("what")
            .class("prose")
            .children(
              initial.basedOn === null
                ? `Every change to ${draft.id} is thrown away, and with it the recipe: it was never published.`
                : `Every change since v${initial.basedOn} is thrown away. v${initial.basedOn} stays the version runs start on.`,
            ),
          finish._tag === "DiscardFailed"
            ? h.p
                .key("refused")
                .class("prose")
                .attr("role", "alert")
                .children(`${wordsOf(finish.refusal).says} ${wordsOf(finish.refusal).next}`)
            : null,
        ],
        action: [
          h.button
            .key("discard")
            .class("btn btn-danger tall")
            .attr("type", "button")
            .disabled(finish._tag === "Discarding")
            .on("click", RecipeEditorMessage.ClickedConfirmDiscard())
            .children(finish._tag === "Discarding" ? "Discarding…" : "Discard"),
        ],
      }),
    );

    // A navigation is held and the save it waited for was refused: the choice is the person's.
    const held =
      model.leaving._tag !== "Held"
        ? null
        : h.div
            .class("row gap6")
            .children(
              h.span.children("You were leaving, and the draft is not saved."),
              h.button
                .class("btn")
                .attr("type", "button")
                .on("click", RecipeEditorMessage.ClickedStay())
                .children("Stay"),
              h.button
                .class("btn btn-danger-outline")
                .attr("type", "button")
                .on("click", RecipeEditorMessage.ClickedLeaveUnsaved())
                .children("Leave without saving"),
            );
    const notice =
      save._tag === "Conflict"
        ? h.div
            .class("state-line editor-notice")
            .attr("role", "alert")
            .children(
              h.p.children(
                h.span.class("strong").children(save.savedBy),
                " saved this draft after you opened it. Nothing of yours has been saved over theirs.",
              ),
              h.div
                .class("row gap6")
                .children(
                  h.button
                    .class("btn")
                    .attr("type", "button")
                    .on("click", RecipeEditorMessage.ClickedLoadTheirs())
                    .children("Load their draft"),
                  h.button
                    .class("btn btn-danger-outline")
                    .attr("type", "button")
                    .on("click", RecipeEditorMessage.ClickedKeepMine())
                    .children("Keep mine"),
                  h.span
                    .class("muted small")
                    .children(
                      "Loading theirs drops what you changed here. Keeping yours saves it over theirs.",
                    ),
                ),
              h.props.theirsRefused === undefined
                ? null
                : h.p.children(
                    `Their draft could not be read. ${wordsOf(h.props.theirsRefused).says} ${wordsOf(h.props.theirsRefused).next}`,
                  ),
              held,
            )
        : save._tag === "Failed"
          ? h.div
              .class("state-line editor-notice")
              .attr("role", "alert")
              .children(
                h.p.children(`The draft was not saved. ${wordsOf(save.refusal).says}`),
                h.div
                  .class("row gap6")
                  .children(
                    h.button
                      .class("btn")
                      .attr("type", "button")
                      .on("click", RecipeEditorMessage.ClickedRetrySave())
                      .children("Try again"),
                    h.span.class("muted small").children(wordsOf(save.refusal).next),
                  ),
                held,
              )
          : null;

    const title = h.div
      .class("bar titlebar")
      .children(
        h.h1
          .class("h1")
          .children(draft.title, " ", h.span.class("muted version").children(`v${draft.version}`)),
        h.span.class("badge").children("draft"),
        shape === undefined ? h.span.class("badge").children("read-only here") : null,
      );

    if (shape === undefined) {
      // What the list editor cannot draw is read as the document has it (design decision 47).
      const goes = (from: StepId, on: ReadonlyArray<string>, otherwise: string): string => {
        const edge = draft.edges.find((each) => each.from === from && on.includes(each.on));
        return edge === undefined
          ? otherwise
          : edge.to._tag === "Step"
            ? edge.to.id
            : edge.to.result === "Succeeded"
              ? "ends as succeeded"
              : `ends as failed · ${edge.to.undo === "Run" ? "then Undo" : "undo skipped"}`;
      };
      return h.section.class("page editorpage").children(
        bar,
        title,
        notice,
        h.div
          .class("readonly-why")
          .attr("role", "note")
          .children(
            h.span.class("strong").children("This recipe can be read here, and not edited."),
            h.span
              .class("prose")
              .children(
                Result.isFailure(listed) ? notAListWords(listed.failure) : "",
                " The editor draws a main path, failure paths that end, and Finally.",
              ),
            h.span
              .class("prose muted")
              .children("Its checks still run. To edit it here, change its file to that shape."),
          ),
        h.div.class(`ep ${route.search.drawer === "checks" ? "" : "closed"}`).children(
          h.div.class("scroll").children(
            h.div
              .class("group")
              .children(
                h.span.class("strong").children("Steps, as the document has them"),
                h.span.class("muted hint").children(" each step, and where each outcome leads"),
              ),
            h.ol
              .class("rsteps")
              .attr("aria-label", "Steps")
              .children(
                draft.nodes.map((node, index) =>
                  h.li
                    .key(`${index}/${node.id}`)
                    .class("rstep")
                    .children(
                      h.span.class("muted num").children(String(index + 1)),
                      h.span.class("strong").children(node.id),
                      h.span.class("id").children(`${node.block} v${node.version}`),
                      draft.finally.includes(node.id)
                        ? h.span.class("muted").children("in Finally")
                        : [
                            h.span
                              .key("on")
                              .children(
                                h.span.class("muted").children("goes on → "),
                                goes(node.id, ["Succeeded", "Approved"], "ends as succeeded"),
                              ),
                            h.span
                              .key("fails")
                              .children(
                                h.span.class("muted").children("fails → "),
                                goes(node.id, ["Failed", "Denied"], "ends as failed · then Undo"),
                              ),
                          ],
                    ),
                ),
              ),
          ),
          // Its checks still run (design decision 47), so the drawer opens on them here too.
          route.search.drawer === "checks"
            ? ChecksDrawer(h, { checked, shown: model.shown, onSpine: false })
            : null,
        ),
      );
    }

    const takes =
      selected === undefined
        ? []
        : Object.entries(selected.inputs).map(
            ([name, binding]) => `${name} ← ${bindingWords(binding)}`,
          );
    const makers = new Set(
      selected === undefined
        ? []
        : [
            ...Object.values(selected.inputs),
            ...(selected.forEach === undefined ? [] : [selected.forEach.over]),
          ].flatMap((binding) =>
            binding._tag === "StepOutput" || binding._tag === "OptionalStepOutput"
              ? [binding.step]
              : [],
          ),
    );
    // One path is lit at a time: a failing check's shortest (design decision 69), or the one
    // chosen while the draft holds.
    const failing =
      checked._tag === "Fails" ? checked.rows.find((row) => row.key === model.shown) : undefined;
    const valid = Result.getOrUndefined(result);
    const choices = valid === undefined ? [] : choicesOf(valid);
    const choice = choices.find((each) => each.key === model.choice);
    const marks =
      failing !== undefined
        ? shownMarksOf(draft, failing.path)
        : valid !== undefined && choice !== undefined
          ? marksOf(valid, choice.shown, null)
          : null;
    const faults = faultNotesOf(checked);
    // The cards at fault: a problem's, or the one a shown failing check names.
    const culprits = new Set<string>([
      ...faults.keys(),
      ...(failing?.culprit === undefined ? [] : [failing.culprit]),
    ]);
    const notes = new Map<string, string>();
    const note = (step: string, line: string) => {
      if (line !== "") {
        const had = notes.get(step);
        notes.set(step, had === undefined ? line : `${had} · ${line}`);
      }
    };
    for (const [step, line] of faults) {
      note(step, line);
    }
    if (failing?.culprit !== undefined) {
      note(failing.culprit, `breaks ${failing.rule}`);
    }
    for (const [step, mark] of marks?.cards ?? []) {
      note(step, mark.note);
    }
    if (selected !== undefined && takes.length > 0) {
      note(selected.id, `Takes ${takes.join(" · ")}`);
    }
    const layout = layoutOf(draft, blocks, notes, "Edit");
    const values = route.search.lane === "values" ? valueColumnsOf(draft, shape) : undefined;

    const pathBar =
      failing !== undefined
        ? h.div
            .class("bar pathbar")
            .attrs({ role: "status", "aria-label": "Path shown" })
            .children(
              h.span.class("strong").children("Showing a failing path"),
              h.span.class("ellipsis").children(pathWords(failing.path)),
              h.span.class("grow"),
              h.button
                .class("mini")
                .attr("type", "button")
                .on("click", RecipeEditorMessage.ClickedShowPath({ key: failing.key }))
                .children("Stop showing"),
            )
        : valid === undefined
          ? null
          : h.div.class("bar pathbar").children(
              h.span
                .class("muted")
                .attr(
                  "title",
                  "How many of the validator's paths each choice stands for. A choice is more than one path because an undo or a Finally step can fail, and a cancel can land before any step.",
                )
                .children(`Path · ${valid.paths.length} in all`),
              h.div
                .class("segs")
                .attrs({ role: "group", "aria-label": "Path" })
                .children(
                  choices.map((each) =>
                    h.button
                      .key(each.key)
                      .class("seg")
                      .attrs({
                        type: "button",
                        "aria-pressed": each.key === choice?.key ? "true" : "false",
                      })
                      .on("click", RecipeEditorMessage.ClickedChoice({ key: each.key }))
                      .children(
                        each.label,
                        " ",
                        h.span.class("muted num regular").children(String(each.paths.length)),
                      ),
                  ),
                ),
              h.span.class("grow"),
              choice === undefined
                ? h.span.class("muted small").children("Choose a path to see where it leads.")
                : (() => {
                    const ends = endsOf(valid, choice);
                    return h.span.class("row gap6 muted small pathends").children(
                      "ends as",
                      StateChip(h, ends.result),
                      ends.others.map((other) =>
                        h.span
                          .key(other.result)
                          .children(
                            `· or ${stateLabel[other.result].toLowerCase()}${other.when === "" ? "" : `, ${other.when}`}: ${other.count} of these ${plural(ends.total, "path", "paths")}`,
                          ),
                      ),
                    );
                  })(),
            );
    const adding = model.adding;

    const tabs = h.div.class("tabs").children(
      h.div
        .class("row")
        .attrs({ role: "tablist", "aria-label": "Editor views" })
        .children(
          (["steps", "details"] as const).map((each) =>
            h.button
              .key(each)
              .class("tab")
              .attrs({
                role: "tab",
                type: "button",
                "aria-selected": tab === each ? "true" : "false",
              })
              .on("click", RecipeEditorMessage.ClickedTab({ tab: each }))
              .children(each === "steps" ? "Steps" : "Details"),
          ),
        ),
      h.span.class("grow"),
      tab !== "steps"
        ? null
        : h.span
            .class("segs")
            .attrs({ role: "group", "aria-label": "Beside the steps" })
            .children(
              (["paths", "values"] as const).map((lane) =>
                h.button
                  .key(lane)
                  .class("seg")
                  .attrs({
                    type: "button",
                    "aria-pressed": (route.search.lane ?? "paths") === lane ? "true" : "false",
                  })
                  .on("click", RecipeEditorMessage.ClickedLane({ lane }))
                  .children(lane === "paths" ? "Failure paths" : "Values"),
              ),
            ),
    );

    const changesLine =
      published === null || route.search.marks !== "changes"
        ? null
        : h.div
            .class("changesline")
            .attrs({ role: "region", "aria-label": `Since v${published.version}` })
            .children(
              h.span.class("strong").children(`Since v${published.version}`),
              lines.length === 0
                ? h.span.class("muted").children("Nothing has changed.")
                : lines.map((line) => changeRow(h, line)),
              changes?.newlyTouched._tag === "Compared"
                ? changes.newlyTouched.touches.map((touch, index) =>
                    h.span
                      .key(`touch/${index}`)
                      .class("muted")
                      .children(`a run of v${draft.version} also ${touchWords(touch)}`),
                  )
                : null,
              h.span.class("grow"),
              h.button
                .class("mini")
                .attr("type", "button")
                .on("click", RecipeEditorMessage.ClickedChanges())
                .children("Stop showing"),
            );

    const drawer = publishOpen
      ? PublishDrawer(h, {
          draft,
          published,
          changes,
          checks: { count: checksOf(draft).length, paths: valid?.paths.length ?? 0 },
          finish,
        })
      : route.search.drawer === "checks"
        ? ChecksDrawer(h, { checked, shown: model.shown, onSpine: true })
        : selected === undefined
          ? null
          : StepEditor(h, { draft, blocks, shape, step: selected, model });

    if (tab === "details") {
      return h.section.class("page editorpage").children(
        bar,
        title,
        notice,
        tabs,
        // The publish drawer opens over Details as over the steps, and Details is not edited
        // while it is open.
        h.div
          .class(`ep ${route.search.drawer === "checks" || publishOpen ? "" : "closed"}`)
          .children(
            h.div
              .class("contents")
              .attr("inert", finish._tag === "Editing" ? undefined : "")
              .children(DetailsTab(h, { draft, blocks, model, checked, basedOn: initial.basedOn })),
            route.search.drawer === "checks" || publishOpen ? drawer : null,
          ),
      );
    }

    return h.section.class("page editorpage").children(
      bar,
      title,
      notice,
      tabs,
      changesLine,
      pathBar,
      h.div.class(`ep ${drawer === null ? "closed" : ""}`).children(
        h.section
          .attrs({
            "aria-label": "Steps",
            // Nothing is edited while the draft is published or discarded.
            inert: finish._tag === "Editing" ? undefined : "",
          })
          .class("col minh0")
          .children(
            draft.nodes.length === 0
              ? h.p
                  .class("muted state-line")
                  .children(
                    "This recipe has no steps yet. Add one to the main path: its checks run once it has a step.",
                  )
              : null,
            h.div.class("scroll spine-scroll").children(
              Spine(h, {
                layout,
                marks,
                culprits,
                values,
                changes: marked,
                edit: {
                  shape,
                  selected: selected?.id ?? null,
                  makers,
                  select: (step) => RecipeEditorMessage.ClickedStep({ step }),
                  moved: (list, from, to) =>
                    RecipeEditorMessage.MovedStep({
                      list: list._tag === "Main" ? null : list.head,
                      from,
                      to,
                    }),
                  add: (section) =>
                    RecipeEditorMessage.ClickedAdd({
                      place: endOf(shape, section),
                      under: section,
                    }),
                  adding:
                    adding === null
                      ? null
                      : {
                          under: adding.under,
                          picker: [
                            AddPicker(h, {
                              choices: blockChoices(draft, blocks, adding.place, adding.text),
                              text: adding.text,
                              where: placeWords(adding.place),
                            }),
                          ],
                        },
                },
              }),
            ),
          ),
        drawer,
      ),
    );
  },
});

/** The editor with its Command. */
export const RecipeEditor = RecipeEditorNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(SaveDraft.layer, PublishRecipe.layer, DiscardDraft.layer).pipe(
      Layer.provideMerge(Api.layer),
    ),
  ),
);
