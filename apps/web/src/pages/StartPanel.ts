import { InputProblems, RecipeId, RunId, Values, Version } from "@aemeth/core";
import type {
  DataType,
  PublishedRecipeSummary,
  RecipeResponse,
  RecipeSummary,
  Value,
} from "@aemeth/core";
import { isPublished } from "@aemeth/core";
import { Icon } from "#components/icons";
import { OwnMark, OwnMarkLine, OwnNotKnown } from "#components/OwnMark";
import { fieldOf, hintOf, parseInput } from "#domain/inputs";
import type { Parsed } from "#domain/inputs";
import { markedPlanOf, ownKnownOf, ownMarksOf, ownResourcesOf } from "#domain/own";
import { allSucceed, factsOf, planOf } from "#domain/plan";
import { plural } from "#domain/preview";
import { ApiRefusal, refusalOf } from "#domain/refusal";
import { kindOf } from "#domain/resources";
import { RecipesTag, RunsTag } from "#domain/tags";
import { clock, dayLabel, dayOf } from "#domain/time";
import { validOf } from "#domain/valid";
import { wordsOf } from "#domain/wording";
import { GetMe } from "#queries/GetMe";
import { GetRecipe } from "#queries/GetRecipe";
import { ReadRecipeList } from "#queries/ReadRecipeList";
import { Api } from "#services/Api";
import { Command, Component, Router, UiSchema } from "@effect/ui";
import type { View } from "@effect/ui";
import { Html, HtmlSubscription } from "@effect/ui/html";
import { Effect, Layer, Option, Result, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { AppRoute, withoutStart, withStart } from "../routes";

// "Start a run" (design decision 83): a panel over whatever page is open, kept in the search as
// `?start`. Its first step chooses the recipe, its second takes the recipe's inputs and shows what
// the run will touch. Pressing Start lands on the new run. Each step is a Component of its own,
// chosen by `?start`'s value, so the form reads its recipe only once one is chosen.

const AppNavigation = Router.navigable(AppRoute);

/** Goes to a route, adding to the history: Back undoes it. */
const goTo = (route: AppRoute) => Router.push(AppRoute, route).pipe(Command.asNoop);

/** "today 14:05", "yesterday 18:30", "Nov 26 19:41". */
const when = (at: number, now: number, zone: string): string => {
  const day = dayLabel(dayOf(at, zone), now, zone);
  return `${day === "Today" || day === "Yesterday" ? day.toLowerCase() : day} ${clock(at, zone)}`;
};

/** The panel's frame: its heading, the way to close it, what it holds and its buttons. */
const Frame = <M, B extends View.Children<M>, F extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly route: AppRoute;
    readonly label: string;
    readonly says: string;
    readonly body: B;
    readonly foot: F;
  },
) =>
  h.aside
    .class("startpanel insp")
    .attrs({ role: "dialog", "aria-label": options.label })
    .children(
      h.div.class("row startpanel-head").children(
        h.div
          .class("col gap2")
          .children(
            h.span.class("title").children("Start a run"),
            h.span.class("muted small").children(options.says),
          ),
        h.a
          .class("iconbtn")
          .attrs({
            href: AppRoute.print(withoutStart(options.route)),
            "aria-label": "Close the panel",
            title: "Close the panel",
          })
          .children(Icon(h, "close")),
      ),
      h.div.class("scroll").children(options.body),
      options.foot,
    );

/** Escape closes the panel from anywhere on the page, unless something already took the key. */
const closesOnEscape = <M>(message: M) =>
  HtmlSubscription.onDocument("keydown", ({ key, defaultPrevented }) =>
    key === "Escape" && !defaultPrevented ? message : undefined,
  );

// ---- The chooser ---------------------------------------------------------------------------

const ChooserMessage = UiSchema.TaggedEnum({
  TypedSearch: { text: Schema.String },
  PressedKey: { key: Schema.String },
  PressedEscape: {},
});

/**
 * The recipes as the chooser lists them: those that can run first, in the list's own order. Only
 * those with a published version: a draft cannot be started.
 */
const chooserRows = (
  recipes: ReadonlyArray<RecipeSummary>,
  search: string,
): ReadonlyArray<PublishedRecipeSummary> => {
  const words = search.trim().toLowerCase();
  const matching = recipes
    .filter(isPublished)
    .filter(
      (recipe) =>
        words === "" ||
        recipe.id.toLowerCase().includes(words) ||
        recipe.title.toLowerCase().includes(words),
    );
  return [
    ...matching.filter((recipe) => recipe.runnable),
    ...matching.filter((recipe) => !recipe.runnable),
  ];
};

/** The panel's first step: which recipe to run (design decision 64, as decision 83 changed it). */
const StartChooserNoDeps = Html.component({
  name: "StartChooser",
  props: Schema.Struct({ route: AppRoute, timeZone: Schema.String }),
  model: Schema.Struct({ search: Schema.String, highlight: Schema.Finite }),
  message: ChooserMessage,
  queries: { recipes: { query: ReadRecipeList, args: () => ({}) } },
}).make({
  init: () => ({ search: "", highlight: 0 }),
  subscriptions: () => [closesOnEscape(ChooserMessage.PressedEscape())],
  update: {
    TypedSearch: ($, { text }) => $.evolve({ search: text, highlight: 0 }),
    PressedKey: ($, { key }) => {
      const read = Option.getOrUndefined(AsyncResult.value($.queries.recipes));
      const rows = chooserRows(read?.recipes ?? [], $.model.search);
      const at = Math.min($.model.highlight, Math.max(rows.length - 1, 0));
      if (key === "ArrowDown" || key === "ArrowUp") {
        const by = key === "ArrowDown" ? 1 : -1;
        return $.evolve({ highlight: Math.max(0, Math.min(at + by, rows.length - 1)) });
      }
      const chosen = rows[at];
      return key === "Enter" && chosen !== undefined
        ? $.run(goTo(withStart($.props.route, chosen.id)))
        : $.model;
    },
    PressedEscape: ($) => $.run(goTo(withoutStart($.props.route))),
  },
  view: (h, model) => {
    const { route, timeZone: zone } = h.props;
    const read = h.queries.recipes;
    const answer = Option.getOrUndefined(AsyncResult.value(read));
    const rows = chooserRows(answer?.recipes ?? [], model.search);
    const at = Math.min(model.highlight, Math.max(rows.length - 1, 0));
    const ready = rows.filter((recipe) => recipe.runnable);
    const notYet = rows.filter((recipe) => !recipe.runnable);
    const row = (recipe: PublishedRecipeSummary) => {
      const inputs = Object.keys(recipe.inputs).length;
      const index = rows.indexOf(recipe);
      return h.a
        .key(recipe.id)
        .class(`chooserow${index === at ? " hl" : ""}`)
        .attrs({
          href: AppRoute.print(withStart(route, recipe.id)),
          "aria-current": index === at ? "true" : "false",
        })
        .children(
          h.span
            .class("col gap2")
            .children(
              h.span.children(
                h.span.class("strong").children(recipe.title),
                " ",
                h.span.class("id").children(recipe.id),
              ),
              h.span
                .class("muted small")
                .children(
                  !recipe.runnable
                    ? "its blocks are not built"
                    : [
                        inputs === 0 ? "no inputs" : plural(inputs, "input", "inputs"),
                        recipe.lastRun === null || answer === undefined
                          ? " · never run"
                          : ` · last run ${when(recipe.lastRun.startedAt, answer.at, zone)}`,
                      ].join(""),
                ),
            ),
        );
    };
    return Frame(h, {
      route,
      label: "Start a run: choose the recipe",
      says: "first, which recipe",
      body: [
        h.div.class("startpanel-search").children(
          h.input
            .class("input")
            .attrs({
              type: "search",
              "aria-label": "Find a recipe",
              placeholder: "Find a recipe",
              spellcheck: "false",
              autofocus: "",
            })
            .value(model.search)
            .on("input", ({ value }) => ChooserMessage.TypedSearch({ text: value }))
            .on(
              "keydown",
              ({ key }) =>
                key === "ArrowDown" || key === "ArrowUp" || key === "Enter"
                  ? ChooserMessage.PressedKey({ key })
                  : undefined,
              { preventDefault: true },
            ),
        ),
        answer === undefined
          ? h.p
              .class("muted small startpanel-line")
              .attr("role", AsyncResult.isFailure(read) ? "alert" : "status")
              .children(
                AsyncResult.isFailure(read)
                  ? wordsOf(refusalOf(read.cause)).says
                  : "Reading the recipes…",
              )
          : rows.length === 0
            ? h.p.class("muted small startpanel-line").children("No recipe matches.")
            : h.div
                .class("col")
                .children(
                  ready.length === 0 ? null : h.div.class("group").children("Ready to run"),
                  ...ready.map(row),
                  notYet.length === 0 ? null : h.div.class("group").children("Cannot run yet"),
                  ...notYet.map(row),
                ),
      ],
      foot: [
        h.div
          .class("row startpanel-foot muted small")
          .children("↑ ↓ move · Enter choose · Esc close"),
      ],
    });
  },
});

export const StartChooser = StartChooserNoDeps.pipe(
  Component.provide(ReadRecipeList.layer.pipe(Layer.provideMerge(Api.layer))),
);

// ---- The form ------------------------------------------------------------------------------

const StartStage = UiSchema.TaggedEnum({
  Idle: {},
  Sending: {},
  Refused: { refusal: ApiRefusal },
});

const FormMessage = UiSchema.TaggedEnum({
  ChangedInput: { name: Schema.String, text: Schema.String },
  ClickedStart: {},
  PressedEscape: {},
  SucceededStartRun: { runId: RunId },
  FailedStartRun: { refusal: ApiRefusal },
});

/**
 * Starts a run of the version the form was drawn from (M4 decision 6). The lists read again, and
 * the recipe with them: refused because a newer version was published, the form then shows it.
 * Otherwise the panel goes to the new run.
 */
class StartRun extends Command.Service<StartRun>()("start/StartRun", {
  args: {
    recipe: RecipeId,
    version: Version,
    inputs: Values,
  },
  success: FormMessage,
  invalidates: () => [RunsTag, RecipesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ inputs, recipe, version }) =>
        api.start(recipe, version, inputs).pipe(
          Effect.match({
            onSuccess: (runId) => FormMessage.SucceededStartRun({ runId }),
            onFailure: (error) => FormMessage.FailedStartRun({ refusal: error.refusal }),
          }),
        );
    }),
  );
}

/** What the engine said of each input, by its name, when it refused the inputs; and the rest. */
type EngineSays = {
  readonly byInput: ReadonlyMap<string, string>;
  readonly others: ReadonlyArray<string>;
};

const decodeProblems = Schema.decodeUnknownResult(InputProblems);

const engineSays = (refusal: ApiRefusal | undefined): EngineSays => {
  if (refusal?.error !== "RunRefused" || refusal.reason !== "InputsInvalid") {
    return { byInput: new Map(), others: [] };
  }
  const problems = decodeProblems(refusal.detail);
  if (Result.isFailure(problems)) {
    return { byInput: new Map(), others: [] };
  }
  const byInput = new Map<string, string>();
  const others: Array<string> = [];
  for (const problem of problems.success) {
    switch (problem._tag) {
      case "InputMissing":
        byInput.set(problem.name, "The engine needs a value for it.");
        break;
      case "InputDoesNotFit":
        byInput.set(problem.name, `The engine takes ${kindOf(problem.expected)} here.`);
        break;
      case "InputUnknown":
        others.push(
          `The engine has no input named ${problem.name}: the recipe may have changed since this panel read it.`,
        );
        break;
    }
  }
  return { byInput, others };
};

/** Each input's text read as a value of its type, in the recipe's order. */
const readInputs = (
  inputs: { readonly [name: string]: { readonly type: DataType } },
  texts: { readonly [name: string]: string },
): ReadonlyArray<readonly [string, DataType, Parsed]> =>
  Object.entries(inputs).map(([name, { type }]) => [
    name,
    type,
    parseInput(type, texts[name] ?? ""),
  ]);

/** The values to send, once every input reads as one. */
const valuesOf = (
  read: ReadonlyArray<readonly [string, DataType, Parsed]>,
): { readonly [name: string]: Value } | undefined =>
  read.every(([, , parsed]) => parsed._tag === "Parsed")
    ? Object.fromEntries(
        read.flatMap(([name, , parsed]) =>
          parsed._tag === "Parsed" ? [[name, parsed.value]] : [],
        ),
      )
    : undefined;

/** Why the recipe cannot be started from here, if it cannot. */
const blockedBy = (answer: RecipeResponse): string | undefined =>
  !answer.runnable
    ? "Its blocks are not built, so it cannot run yet."
    : Result.isFailure(validOf(answer))
      ? `It does not pass its checks here (${validOf(answer).pipe(Result.match({ onFailure: (f) => f._tag, onSuccess: () => "" }))}), so the engine would refuse it.`
      : undefined;

/** The panel's second step: the recipe's inputs and what the run will touch. */
const StartFormNoDeps = Html.component({
  name: "StartForm",
  props: Schema.Struct({ route: AppRoute, recipeId: RecipeId, timeZone: Schema.String }),
  model: Schema.Struct({
    /** Each input's text as typed, by its name. */
    texts: Schema.Record(Schema.String, Schema.String),
    /** Whether Start was pressed, after which every input says what is wrong with it. */
    tried: Schema.Boolean,
    stage: StartStage,
  }),
  message: FormMessage,
  queries: {
    recipe: { query: GetRecipe, args: ({ props }) => ({ recipeId: props.recipeId }) },
    recipes: { query: ReadRecipeList, args: () => ({}) },
    /** Aemeth's own resources, whose values carry the mark (design decision 80). */
    me: { query: GetMe, args: () => ({}) },
  },
  restore: (model) => ({ ...model, stage: StartStage.Idle() }),
}).make({
  init: () => ({ texts: {}, tried: false, stage: StartStage.Idle() }),
  subscriptions: () => [closesOnEscape(FormMessage.PressedEscape())],
  update: {
    // What the engine said of the inputs was said of what they held then.
    ChangedInput: ($, { name, text }) =>
      $.model.stage._tag === "Sending"
        ? $.model
        : $.evolve({
            texts: (texts) => ({ ...texts, [name]: text }),
            stage: StartStage.Idle(),
          }),
    ClickedStart: ($) => {
      const answer = Option.getOrUndefined(AsyncResult.value($.queries.recipe));
      if (
        $.model.stage._tag === "Sending" ||
        answer === undefined ||
        blockedBy(answer) !== undefined
      ) {
        return $.model;
      }
      const values = valuesOf(readInputs(answer.recipe.inputs, $.model.texts));
      return values === undefined
        ? $.evolve({ tried: true })
        : $.evolve({ tried: true, stage: StartStage.Sending() }).run(
            StartRun.make({
              recipe: $.props.recipeId,
              version: answer.recipe.version,
              inputs: values,
            }),
          );
    },
    PressedEscape: ($) => $.run(goTo(withoutStart($.props.route))),
    // Lands on the new run, under "Runs", with its header in view (design decision 83).
    SucceededStartRun: ($, { runId }) =>
      $.model.stage._tag === "Sending"
        ? $.evolve({ stage: StartStage.Idle() }).run(
            AppNavigation.Run.push({ params: { runId } }).pipe(Command.asNoop),
          )
        : $.model,
    FailedStartRun: ($, { refusal }) =>
      $.model.stage._tag === "Sending"
        ? $.evolve({ stage: StartStage.Refused({ refusal }) })
        : $.model,
  },
  view: (h, model) => {
    const { route, recipeId, timeZone: zone } = h.props;
    const read = h.queries.recipe;
    const answer = Option.getOrUndefined(AsyncResult.value(read));
    const list = Option.getOrUndefined(AsyncResult.value(h.queries.recipes));
    const summary = list?.recipes.filter(isPublished).find((recipe) => recipe.id === recipeId);
    const chooser = AppRoute.print(withStart(route, ""));
    const sending = model.stage._tag === "Sending";
    const refusal = model.stage._tag === "Refused" ? model.stage.refusal : undefined;
    const engine = engineSays(refusal);

    const frame = <B extends View.Children<typeof FormMessage.Type>>(body: B, startable: boolean) =>
      Frame(h, {
        route,
        label: answer === undefined ? "Start a run" : `Start a run of ${answer.recipe.title}`,
        says: "nothing runs until you press Start",
        body,
        foot: [
          h.div.class("row startpanel-foot").children(
            h.a.class("btn").attr("href", chooser).children("Go back"),
            h.button
              .class("btn btn-primary")
              .attrs({ type: "button", "aria-busy": sending ? "true" : "false" })
              .disabled(!startable || sending)
              .on("click", FormMessage.ClickedStart())
              .children(sending ? "Starting…" : "Start the run"),
          ),
        ],
      });

    if (answer === undefined) {
      const refused = AsyncResult.isFailure(read) ? refusalOf(read.cause) : null;
      return frame(
        [
          h.p
            .class("muted small startpanel-line")
            .attr("role", refused === null ? "status" : "alert")
            .children(
              refused === null
                ? "Reading the recipe…"
                : refused.error === "NotFound"
                  ? "The engine has no recipe by that name."
                  : wordsOf(refused).says,
            ),
        ],
        false,
      );
    }
    const { recipe } = answer;
    const valid = Result.getOrUndefined(validOf(answer));
    const blocked = blockedBy(answer);
    const fields = readInputs(recipe.inputs, model.texts);
    const plan = valid === undefined ? undefined : allSucceed(valid);
    const ownKnown = ownKnownOf(h.queries.me);
    const own = ownResourcesOf(ownKnown);
    // The inputs that read as values, as typed so far: what the plan's marks are of.
    const typed = Object.fromEntries(
      fields.flatMap(([name, , parsed]) =>
        parsed._tag === "Parsed" ? [[name, parsed.value]] : [],
      ),
    );
    const steps = valid === undefined ? [] : [...valid.resolved.main, ...valid.resolved.finally];

    const field = ([name, type, parsed]: readonly [string, DataType, Parsed]) => {
      const text = model.texts[name] ?? "";
      const kind = fieldOf(type);
      const id = `start-${name}`;
      // An input says what is wrong once something is typed in it, or once Start was pressed.
      const said =
        engine.byInput.get(name) ??
        (parsed._tag === "Refused" && (model.tried || text.trim() !== "")
          ? parsed.reason
          : undefined);
      const control =
        kind === "Choice"
          ? h.select
              .class("input")
              .attrs({ id, "aria-invalid": said === undefined ? "false" : "true" })
              .on("change", ({ value }) => FormMessage.ChangedInput({ name, text: value }))
              .children(
                h.option
                  .attr("value", "")
                  .selected(text === "")
                  .children("Choose"),
                h.option
                  .attr("value", "true")
                  .selected(text === "true")
                  .children("yes"),
                h.option
                  .attr("value", "false")
                  .selected(text === "false")
                  .children("no"),
              )
          : kind === "Line"
            ? h.input
                .class(`input${said === undefined ? "" : " bad"}`)
                .attrs({
                  id,
                  type: "text",
                  spellcheck: "false",
                  autocomplete: "off",
                  "aria-invalid": said === undefined ? "false" : "true",
                  "aria-describedby": `${id}-hint`,
                })
                .value(text)
                .on("input", ({ value }) => FormMessage.ChangedInput({ name, text: value }))
            : h.textarea
                .class(`input area${said === undefined ? "" : " bad"}`)
                .attrs({
                  id,
                  rows: "4",
                  spellcheck: "false",
                  "aria-invalid": said === undefined ? "false" : "true",
                  "aria-describedby": `${id}-hint`,
                })
                .value(text)
                .on("input", ({ value }) => FormMessage.ChangedInput({ name, text: value }));
      return h.div
        .key(name)
        .class("col gap4")
        .children(
          h.div.class("row startpanel-label").children(
            h.label.class("strong").attr("for", id).children(name),
            h.span
              .class("muted tiny")
              .attr("id", `${id}-hint`)
              .children(`${hintOf(type)} · required`),
          ),
          control,
          said === undefined
            ? null
            : h.span.class("small bad-text").attr("role", "alert").children(said),
          ...(parsed._tag === "Parsed" ? ownMarksOf(own, parsed.value) : []).map((mark) =>
            OwnMarkLine(h, mark),
          ),
        );
    };

    const facts = valid === undefined ? [] : factsOf(valid);
    return frame(
      [
        h.div.class("col startpanel-body").children(
          h.div.class("col gap4").children(
            h.span.class("strong").children("Recipe"),
            h.a
              .class("pick")
              .attrs({ href: chooser, title: "Choose another recipe" })
              .children(
                h.span
                  .class("ellipsis")
                  .children(
                    h.span.class("strong").children(recipe.title),
                    " ",
                    h.span.class("muted").children(`v${recipe.version}`),
                    " ",
                    h.span.class("id").children(recipe.id),
                  ),
                h.span.class("muted").attr("aria-hidden", "true").children("▾"),
              ),
            h.span
              .class("row startpanel-label small")
              .children(
                h.span
                  .class("muted")
                  .children(
                    summary === undefined || list === undefined
                      ? ""
                      : summary.lastSucceededAt === null
                        ? `never succeeded · ${plural(summary.runs, "run", "runs")} in all`
                        : `last succeeded ${when(summary.lastSucceededAt, list.at, zone)} · ${plural(summary.runs, "run", "runs")} in all`,
                  ),
                h.a
                  .attr("href", AppRoute.Recipe.href({ params: { recipeId } }))
                  .children("View recipe"),
              ),
            h.span.class("small").children(`Runs v${recipe.version}, the version new runs use.`),
          ),
          blocked === undefined
            ? null
            : h.p.class("small bad-text").attr("role", "alert").children(blocked),
          fields.length === 0 ? h.span.class("muted small").children("It takes no inputs.") : null,
          ...fields.map(field),
        ),
        ...(plan === undefined
          ? []
          : [
              h.div
                .class("group")
                .children(
                  h.span.children("This run will touch"),
                  h.span.class("hint").children("if every step succeeds"),
                ),
              ...markedPlanOf(planOf(plan), own, typed).map((line) =>
                h.div
                  .key(line.key)
                  .class("planline")
                  .children(
                    h.span.class("sym").attr("aria-hidden", "true").children(line.symbol),
                    h.span
                      .class("wrap-anywhere")
                      .children(line.says, ...line.marks.map((mark) => OwnMark(h, mark))),
                    h.span.class("muted small").children(line.step),
                  ),
              ),
              ownKnown._tag === "NotKnown"
                ? h.div.class("startpanel-line").children(OwnNotKnown(h, ownKnown))
                : null,
            ]),
        // What holds whatever happens, and the steps, need only the recipe to have passed.
        ...(valid === undefined
          ? []
          : [
              h.div
                .class("col gap6 startpanel-body")
                .children(
                  ...facts.map((fact) => h.span.key(fact).class("prose small").children(fact)),
                  h.span
                    .class("prose muted small")
                    .children("You are recorded as the person who started it."),
                ),
              h.details
                .class("startpanel-steps")
                .children(
                  h.summary
                    .class("group")
                    .children(
                      h.span.children("Steps"),
                      h.span.class("hint").children(`${steps.length}, in order`),
                    ),
                  h.ol
                    .class("startpanel-steplist")
                    .children(
                      ...steps.map(({ step, track, block }) =>
                        h.li
                          .key(step.id)
                          .children(
                            h.span.class("strong").children(step.id),
                            " ",
                            h.span
                              .class("muted")
                              .children(`${block.title}${track === "Finally" ? " · finally" : ""}`),
                          ),
                      ),
                    ),
                ),
            ]),
        ...(refusal === undefined || engine.byInput.size > 0
          ? engine.others.map((other) =>
              h.p
                .key(other)
                .class("small bad-text startpanel-line")
                .attr("role", "alert")
                .children(other),
            )
          : [
              h.p
                .class("small bad-text startpanel-line")
                .attr("role", "alert")
                .children([wordsOf(refusal).says, ...engine.others].join(" ")),
            ]),
      ],
      blocked === undefined,
    );
  },
});

export const StartForm = StartFormNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetRecipe.layer, ReadRecipeList.layer, GetMe.layer, StartRun.layer).pipe(
      Layer.provideMerge(Api.layer),
    ),
  ),
);

/** Whether `?start`'s value can name a recipe. */
export const isRecipeId = Schema.is(RecipeId);
