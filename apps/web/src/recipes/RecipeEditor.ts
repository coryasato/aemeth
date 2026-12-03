import {
  addStep,
  BlockCatalog,
  clearBinding,
  clearForEach,
  Draft,
  listShape,
  moveStep,
  nextStepId,
  own,
  Recipe,
  removeStep,
  renameStep,
  Revision,
  setBinding,
  setBlock,
  setFailurePathEnd,
  setFailureTarget,
  setForEach,
  StepId,
} from "@aemeth/core";
import type { Binding, BlockSpec, ListShape, StepPlace } from "@aemeth/core";
import { Spine } from "#components/Spine";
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
import { ApiRefusal } from "#domain/refusal";
import { checksOf } from "#domain/spine";
import { nextTheme, Theme } from "#domain/theme";
import { wordsOf } from "#domain/wording";
import { Api } from "#services/Api";
import { layoutOf } from "@aemeth/spine";
import { Command, Component, Head, Router, Subscription } from "@effect/ui";
import { Html, HtmlSubscription } from "@effect/ui/html";
import { Effect, Layer, Option, Result, Schema, Stream } from "effect";
import { AppRoute } from "../routes";
import {
  Leaving,
  RecipeEditorEvents,
  RecipeEditorMessage,
  RecipeEditorModel,
  SaveState,
} from "./editorModel";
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
  // Some of core's edits give a new object for a document that says the same, so what counts is
  // what the document says.
  draft === model.draft || JSON.stringify(draft) === JSON.stringify(model.draft)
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

const stepIdOf = Schema.decodeOption(StepId);

const RecipeEditorDef = Html.component({
  name: "RecipeEditor",
  props: Schema.Struct({
    route: EditRoute,
    /** The draft as loaded. A seed: the Model holds the draft from then on. */
    initial: Draft,
    catalog: BlockCatalog,
    timeZone: Schema.String,
    theme: Theme,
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
    // One save is in flight at a time: asked for again while it is, nothing is sent.
    RequestedSave: ($) =>
      $.model.save._tag === "Unsaved"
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
  },
  subscriptions: ({ model }) => [
    // The autosave (M4 decision 9): `edits` is in its key, so each edit starts the wait again.
    model.save._tag === "Unsaved" &&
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
    const checks = checksWords(checkedOf(draft, blocks), draft, checksOf(draft).length);
    const selected =
      route.search.step === undefined
        ? undefined
        : draft.nodes.find((node) => node.id === route.search.step);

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
      h.span
        .class(`badge ${checks.holds ? "" : "bad"}`)
        .attr("title", "The checks, by the validator, on this draft as it is here")
        .children(checks.says),
      ThemeButton(h, h.props.theme, RecipeEditorMessage.ClickedTheme()),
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
    const layout = layoutOf(
      draft,
      blocks,
      selected === undefined || takes.length === 0
        ? undefined
        : new Map([[selected.id, `Takes ${takes.join(" · ")}`]]),
      "Edit",
    );
    const adding = model.adding;

    return h.section.class("page editorpage").children(
      bar,
      title,
      notice,
      h.div.class(`ep ${selected === undefined ? "closed" : ""}`).children(
        h.section
          .attr("aria-label", "Steps")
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
                marks: null,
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
        selected === undefined
          ? null
          : StepEditor(h, { draft, blocks, shape, step: selected, model }),
      ),
    );
  },
});

/** The editor with its Command. */
export const RecipeEditor = RecipeEditorNoDeps.pipe(
  Component.provide(SaveDraft.layer.pipe(Layer.provideMerge(Api.layer))),
);
