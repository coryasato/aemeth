import { Prose, RecipeId } from "@aemeth/core";
import type {
  BlockCatalog,
  Draft,
  PublishedRecipeSummary,
  RecipeResponse,
  RecipeSummary,
} from "@aemeth/core";
import { isPublished } from "@aemeth/core";
import type { ReadRunsPage } from "#domain/lists";
import { Icon } from "#components/icons";
import { dayAndTime, RunMarks, tallyOf } from "#components/RunMarks";
import { StateChip } from "#components/StateChip";
import { ConfirmDialog } from "#components/ConfirmDialog";
import { ThemeButton } from "#components/ThemeButton";
import { checkedOf, checksWords } from "#domain/editor";
import { allSucceed, planOf } from "#domain/plan";
import { plural } from "#domain/preview";
import { ApiRefusal, refusalOf } from "#domain/refusal";
import { RecipesTag } from "#domain/tags";
import type { ApiRefused } from "#domain/refusal";
import { kindOf } from "#domain/resources";
import { checksOf } from "#domain/spine";
import { nextTheme, Theme } from "#domain/theme";
import { validOf } from "#domain/valid";
import { wordsOf } from "#domain/wording";
import { GetBlocks } from "#queries/GetBlocks";
import { PeekDraft } from "#queries/PeekDraft";
import { GetRecipe } from "#queries/GetRecipe";
import { ListRecipeRuns } from "#queries/ListRecipeRuns";
import { ReadRecipeList } from "#queries/ReadRecipeList";
import { Api } from "#services/Api";
import { Command, Component, Head, Router, UiSchema } from "@effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "@effect/ui/html";
import { Effect, Layer, Option, Result, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { AppRoute, withStart } from "../../routes";
import { nextSelection } from "../RunListPage";

const RecipesRoute = AppRoute.subset(["Recipes"]);
const AppNavigation = Router.navigable(AppRoute);

/** A recipe's row, which the keys move the focus to. */
const RecipeRowRef = Html.ref("RecipeRow", "a");

const RecipeListPageMessage = UiSchema.TaggedEnum({
  ToggledPreview: {},
  ClickedRow: { recipe: RecipeId },
  FocusedRow: { recipe: RecipeId },
  PressedUp: {},
  PressedDown: {},
  PressedOpen: {},
  ClickedTheme: {},
  // "New recipe": its id and title, then the draft it starts as
  ClickedNewRecipe: {},
  ChangedNewId: { text: Schema.String },
  ChangedNewTitle: { text: Schema.String },
  ClickedCreate: {},
  ClickedCancelNew: {},
  SucceededCreateRecipe: { recipeId: RecipeId },
  FailedCreateRecipe: { refusal: ApiRefusal },
});

/** The form that starts a recipe, while it is open (M4 decision 12: the id is fixed from here on). */
const NewRecipe = UiSchema.TaggedEnum({
  Closed: {},
  /** `tried` once "Create" was pressed: each field then says what is wrong with it. */
  Open: { id: Schema.String, title: Schema.String, tried: Schema.Boolean },
  Creating: { id: Schema.String, title: Schema.String },
  Refused: { id: Schema.String, title: Schema.String, refusal: ApiRefusal },
});
type NewRecipe = typeof NewRecipe.Type;

const recipeIdOf = Schema.decodeOption(RecipeId);
const proseOf = Schema.decodeOption(Prose);

/** What is wrong with a new recipe's id, if anything. */
const idProblem = (text: string): string | undefined =>
  Option.isSome(recipeIdOf(text.trim()))
    ? undefined
    : "An id is small letters, digits and dashes, starting with a letter, as in restore-drill.";

/** What is wrong with a new recipe's title, if anything. */
const titleProblem = (text: string): string | undefined =>
  Option.isSome(proseOf(text.trim())) ? undefined : "A title cannot be empty.";

/** Starts a recipe as a draft with no steps. */
class CreateRecipe extends Command.Service<CreateRecipe>()("recipes/CreateRecipe", {
  args: { id: RecipeId, title: Prose },
  success: RecipeListPageMessage,
  invalidates: () => [RecipesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ id, title }) =>
        api.create(id, title).pipe(
          Effect.match({
            onSuccess: () => RecipeListPageMessage.SucceededCreateRecipe({ recipeId: id }),
            onFailure: (error) =>
              RecipeListPageMessage.FailedCreateRecipe({ refusal: error.refusal }),
          }),
        );
    }),
  );
}

const RecipeListPageEvents = UiSchema.TaggedEnum({
  /** The theme the switcher in the page's bar asks for; the app owns it. */
  RequestedTheme: { theme: Theme },
});

/**
 * The recipes in the order the list draws them: those that can run, those that cannot yet, then
 * those that are a draft and no more (M4 decision 14).
 */
const ordered = (recipes: ReadonlyArray<RecipeSummary>): ReadonlyArray<RecipeSummary> => {
  const published = recipes.filter(isPublished);
  return [
    ...published.filter((recipe) => recipe.runnable),
    ...published.filter((recipe) => !recipe.runnable),
    ...recipes.filter((recipe) => !isPublished(recipe)),
  ];
};

/** The recipe selected, as the list has it. */
const selectedOf = (
  list: AsyncResult.AsyncResult<{ readonly recipes: ReadonlyArray<RecipeSummary> }, unknown>,
  recipe: RecipeId | undefined,
): RecipeSummary | undefined =>
  AsyncResult.isSuccess(list) && recipe !== undefined
    ? list.value.recipes.find((each) => each.id === recipe)
    : undefined;

/**
 * A recipe's draft in its row: "draft", or with the version it was made from when that is not
 * the latest, since such a draft cannot be published (M4 decision 19).
 */
const draftBadge = (recipe: Extract<RecipeSummary, { readonly _tag: "PublishedWithDraft" }>) =>
  recipe.draft.basedOn === null || recipe.draft.basedOn === recipe.version
    ? "draft"
    : `draft, made from v${recipe.draft.basedOn}`;

/** Where a recipe opens: its page, or the editor for one that is only a draft. */
const hrefOf = (recipe: RecipeSummary): string =>
  isPublished(recipe)
    ? AppRoute.Recipe.href({ params: { recipeId: recipe.id } })
    : AppRoute.RecipeEdit.href({ params: { recipeId: recipe.id } });

const orderOf = (
  list: AsyncResult.AsyncResult<{ readonly recipes: ReadonlyArray<RecipeSummary> }, unknown>,
) => (AsyncResult.isSuccess(list) ? ordered(list.value.recipes).map((recipe) => recipe.id) : []);

/** Selects a recipe: the URL's, and the focus. */
const select = (route: typeof RecipesRoute.Type, recipe: RecipeId) => [
  Router.patchSearch(AppRoute, route, { recipe }).pipe(Command.asNoop),
  HtmlCommand.focus(RecipeRowRef.at(recipe), () => undefined).pipe(Command.asNoop),
];

/**
 * The recipe list (design decision 46): each recipe the engine is deployed with, with its version,
 * its last run, when it last succeeded and how many runs it has had, in two groups, those ready to
 * run and those whose blocks are not built. "Start" opens the start panel on it. Its preview
 * (design decision 62) answers whether to open it: its last six runs, its steps, what a run
 * touches, its checks and its inputs. The selected recipe is the URL's.
 */
const RecipeListPageNoDeps = Html.component({
  name: "RecipeListPage",
  props: Schema.Struct({
    route: RecipesRoute,
    timeZone: Schema.String,
    theme: Theme,
    /** Whether the preview starts open; read once. Closed unless said. */
    initialPreview: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Struct({ preview: Schema.Boolean, newRecipe: NewRecipe }),
  message: RecipeListPageMessage,
  events: RecipeListPageEvents,
  queries: {
    list: { query: ReadRecipeList, args: () => ({}) },
    // Each of the preview's queries runs only for a recipe that can answer it: a recipe that is
    // only a draft has no version and no runs, and one with no draft has no draft.
    recipe: {
      query: GetRecipe,
      dropPrevious: true,
      args: ({ model, props, queries }) => {
        const chosen = model.preview
          ? selectedOf(queries.list, props.route.search.recipe)
          : undefined;
        return chosen === undefined || !isPublished(chosen) ? undefined : { recipeId: chosen.id };
      },
    },
    runs: {
      query: ListRecipeRuns,
      dropPrevious: true,
      args: ({ model, props, queries }) => {
        const chosen = model.preview
          ? selectedOf(queries.list, props.route.search.recipe)
          : undefined;
        return chosen === undefined || !isPublished(chosen) ? undefined : { recipeId: chosen.id };
      },
    },
    // A draft's preview says whether its checks hold, validated here from the draft and the
    // catalog (M4 decision 14), at the revision the list says it has.
    draft: {
      query: PeekDraft,
      dropPrevious: true,
      args: ({ model, props, queries }) => {
        const chosen = model.preview
          ? selectedOf(queries.list, props.route.search.recipe)
          : undefined;
        return chosen === undefined || chosen._tag === "Published"
          ? undefined
          : { recipeId: chosen.id, revision: chosen.draft.revision };
      },
    },
    catalog: {
      query: GetBlocks,
      args: ({ model }) => (model.preview ? {} : undefined),
    },
  },
}).make({
  init: ($) => ({ preview: $.props.initialPreview ?? false, newRecipe: NewRecipe.Closed() }),
  update: {
    ToggledPreview: ($) => $.evolve({ preview: (open) => !open }),
    ClickedRow: ($, { recipe }) => $.run(...select($.props.route, recipe)),
    FocusedRow: ($, { recipe }) =>
      recipe === $.props.route.search.recipe
        ? $.model
        : $.run(Router.patchSearch(AppRoute, $.props.route, { recipe }).pipe(Command.asNoop)),
    PressedUp: ($) => {
      const next = nextSelection(orderOf($.queries.list), $.props.route.search.recipe, -1);
      return next === undefined ? $.model : $.run(...select($.props.route, next));
    },
    PressedDown: ($) => {
      const next = nextSelection(orderOf($.queries.list), $.props.route.search.recipe, 1);
      return next === undefined ? $.model : $.run(...select($.props.route, next));
    },
    PressedOpen: ($) => {
      const recipeId = $.props.route.search.recipe;
      const listed = AsyncResult.isSuccess($.queries.list)
        ? $.queries.list.value.recipes.find((recipe) => recipe.id === recipeId)
        : undefined;
      return recipeId === undefined
        ? $.model
        : listed !== undefined && !isPublished(listed)
          ? $.run(AppNavigation.RecipeEdit.push({ params: { recipeId } }).pipe(Command.asNoop))
          : $.run(AppNavigation.Recipe.push({ params: { recipeId } }).pipe(Command.asNoop));
    },
    ClickedNewRecipe: ($) =>
      $.evolve({ newRecipe: NewRecipe.Open({ id: "", title: "", tried: false }) }),
    ChangedNewId: ($, { text }) =>
      $.model.newRecipe._tag === "Open" || $.model.newRecipe._tag === "Refused"
        ? $.evolve({
            newRecipe: NewRecipe.Open({ ...$.model.newRecipe, id: text, tried: false }),
          })
        : $.model,
    ChangedNewTitle: ($, { text }) =>
      $.model.newRecipe._tag === "Open" || $.model.newRecipe._tag === "Refused"
        ? $.evolve({
            newRecipe: NewRecipe.Open({ ...$.model.newRecipe, title: text, tried: false }),
          })
        : $.model,
    ClickedCreate: ($) => {
      const form = $.model.newRecipe;
      if (form._tag !== "Open" && form._tag !== "Refused") {
        return $.model;
      }
      const id = recipeIdOf(form.id.trim());
      const title = proseOf(form.title.trim());
      return Option.isNone(id) || Option.isNone(title)
        ? $.evolve({ newRecipe: NewRecipe.Open({ id: form.id, title: form.title, tried: true }) })
        : $.evolve({ newRecipe: NewRecipe.Creating({ id: form.id, title: form.title }) }).run(
            CreateRecipe.make({ id: id.value, title: title.value }),
          );
    },
    ClickedCancelNew: ($) =>
      $.model.newRecipe._tag === "Creating" ? $.model : $.evolve({ newRecipe: NewRecipe.Closed() }),
    SucceededCreateRecipe: ($, { recipeId }) =>
      $.evolve({ newRecipe: NewRecipe.Closed() }).run(
        AppNavigation.RecipeEdit.push({ params: { recipeId } }).pipe(Command.asNoop),
      ),
    FailedCreateRecipe: ($, { refusal }) =>
      $.model.newRecipe._tag === "Creating"
        ? $.evolve({ newRecipe: NewRecipe.Refused({ ...$.model.newRecipe, refusal }) })
        : $.model,
    ClickedTheme: ($) =>
      $.emit(RecipeListPageEvents.RequestedTheme({ theme: nextTheme($.props.theme) })),
  },
  // While the start panel is open over the list, its keys are the panel's.
  subscriptions: ($) =>
    $.props.route.search.start !== undefined
      ? []
      : [
          // Up and down move the selection from anywhere on the page unless something took the key, as
          // on the run list; Enter and Space are then the focused row's own.
          HtmlSubscription.onDocument(
            "keydown",
            ({ key, defaultPrevented, editable, ctrl, meta, alt, shift }) =>
              defaultPrevented || editable || ctrl || meta || alt || shift
                ? undefined
                : key === "ArrowUp"
                  ? RecipeListPageMessage.PressedUp()
                  : key === "ArrowDown"
                    ? RecipeListPageMessage.PressedDown()
                    : undefined,
            { preventDefault: true },
          ),
        ],
  head: () => [Head.title("Recipes")],
  view: (h, model) => {
    const { route, timeZone: zone } = h.props;
    const selected = route.search.recipe;
    const peeking = model.preview;
    const list = h.queries.list;
    const answer = Option.getOrUndefined(AsyncResult.value(list));
    const recipes = answer === undefined ? [] : ordered(answer.recipes);
    const ready = recipes.filter((recipe) => isPublished(recipe) && recipe.runnable);
    const notYet = recipes.filter((recipe) => isPublished(recipe) && !recipe.runnable);
    const drafts = recipes.filter((recipe) => !isPublished(recipe));
    const withDraft = recipes.filter((recipe) => recipe._tag !== "Published").length;

    const row = (recipe: RecipeSummary) => {
      const href = hrefOf(recipe);
      const at = answer?.at ?? 0;
      return h.div
        .key(recipe.id)
        .class(`rrow${recipe.id === selected ? " sel" : ""}`)
        .children(
          h.a
            .class("rrow-link")
            .ref(RecipeRowRef.at(recipe.id))
            .attrs({ href, "aria-current": recipe.id === selected ? "true" : undefined })
            // While the preview is open a plain click selects; otherwise it opens the recipe.
            .on(
              "click",
              ({ ctrl, meta, shift, alt }) =>
                !peeking || ctrl || meta || shift || alt
                  ? undefined
                  : RecipeListPageMessage.ClickedRow({ recipe: recipe.id }),
              { preventDefault: peeking },
            )
            .on("focus", () => RecipeListPageMessage.FocusedRow({ recipe: recipe.id }))
            .on(
              "keydown",
              ({ key, ctrl, meta, alt, shift }) =>
                ctrl || meta || alt || shift
                  ? undefined
                  : key === " "
                    ? RecipeListPageMessage.ToggledPreview()
                    : key === "Enter"
                      ? RecipeListPageMessage.PressedOpen()
                      : undefined,
              { preventDefault: true },
            )
            .children(
              h.span
                .class("r-name")
                .children(
                  h.span.class("strong").children(recipe.title),
                  " ",
                  recipe._tag === "DraftOnly"
                    ? h.span.class("badge").children("not published")
                    : h.span.class("muted version").children(`v${recipe.version}`),
                  recipe._tag === "PublishedWithDraft"
                    ? [" ", h.span.key("draft").class("badge").children(draftBadge(recipe))]
                    : null,
                  " ",
                  h.span.class("id").children(recipe.id),
                ),
              h.span
                .class("r-last muted")
                .children(
                  recipe._tag === "DraftOnly"
                    ? `a draft, saved by ${recipe.draft.savedBy}`
                    : !recipe.runnable
                      ? "its blocks are not built"
                      : recipe.lastRun === null
                        ? "never run"
                        : [
                            StateChip(h, recipe.lastRun.state),
                            ` ${dayAndTime(recipe.lastRun.startedAt, at, zone)}`,
                          ],
                ),
              h.span
                .class("r-ok muted")
                .children(
                  recipe._tag === "DraftOnly" || recipe.lastSucceededAt === null
                    ? ""
                    : dayAndTime(recipe.lastSucceededAt, at, zone),
                ),
              h.span
                .class("r-runs muted num")
                .children(recipe._tag === "DraftOnly" ? "" : recipe.runs.toLocaleString("en-US")),
            ),
          isPublished(recipe) && recipe.runnable
            ? h.a
                .class("btn small r-start")
                .attrs({
                  href: AppRoute.print(withStart(route, recipe.id)),
                  "aria-label": `Start a run of ${recipe.title}`,
                })
                .children("Start")
            : h.span.class("r-start"),
        );
    };

    const group = (label: string, members: ReadonlyArray<RecipeSummary>) =>
      members.length === 0
        ? null
        : h.section
            .key(label)
            .attr("aria-label", label)
            .children(
              h.div
                .class("qgroup")
                .children(
                  h.span.children(label),
                  h.span.class("muted").children(String(members.length)),
                ),
              ...members.map(row),
            );

    const body =
      answer === undefined
        ? h.p
            .class("muted state-line")
            .attr("role", AsyncResult.isFailure(list) ? "alert" : "status")
            .children(
              AsyncResult.isFailure(list)
                ? wordsOf(refusalOf(list.cause)).says
                : "Reading the recipes…",
            )
        : recipes.length === 0
          ? h.p.class("muted state-line").children("The engine has no recipes.")
          : h.div
              .class("rrows")
              .attrs({ role: "group", "aria-label": "Recipes by whether they can run" })
              .children(
                h.div
                  .class("rrow rhead")
                  .attr("aria-hidden", "true")
                  .children(
                    h.span
                      .class("rrow-link")
                      .children(
                        h.span.class("r-name").children("Recipe"),
                        h.span.class("r-last").children("Last run"),
                        h.span.class("r-ok").children("Last succeeded"),
                        h.span.class("r-runs").children("Runs"),
                      ),
                    h.span.class("r-start"),
                  ),
                group("Ready to run", ready),
                group("Not built yet", notYet),
                group("Not published", drafts),
              );

    const chosen = recipes.find((recipe) => recipe.id === selected);
    return h.section.class("page").children(
      h.div.class("bar").children(
        h.h1
          .class("h1 small")
          .children("Recipes ", h.span.class("muted num regular").children(String(recipes.length))),
        h.button
          .class("btn small")
          .attr("type", "button")
          .on("click", RecipeListPageMessage.ClickedNewRecipe())
          .children("New recipe"),
        h.span.class("grow"),
        h.button
          .class("iconbtn")
          .attrs({
            type: "button",
            "aria-pressed": peeking ? "true" : "false",
            "aria-label": "Preview the selected recipe",
            title: "Preview the selected recipe",
          })
          .on("click", RecipeListPageMessage.ToggledPreview())
          .children(Icon(h, "preview")),
        ThemeButton(h, h.props.theme, RecipeListPageMessage.ClickedTheme()),
        NewRecipeDialog(h, model.newRecipe),
      ),
      h.div.class(peeking ? "ep" : "ep closed").children(
        h.section
          .class(peeking ? "list narrow" : "list")
          .attr("aria-label", "Recipes")
          .children(
            h.div.class("scroll pcol").children(body),
            h.div
              .class("foot")
              .children(
                h.span
                  .class("muted")
                  .children(
                    `${plural(recipes.length, "recipe", "recipes")}${withDraft === 0 ? "" : ` · ${withDraft} with a draft`}`,
                  ),
                h.span.class("grow"),
                h.span.class("muted small").children("↑ ↓ move · Space preview · Enter open"),
              ),
          ),
        !peeking
          ? null
          : chosen === undefined
            ? h.aside
                .class("peek")
                .attr("aria-label", "The selected recipe")
                .children(
                  h.p.class("muted").children("Select a recipe with ↑ and ↓, or by clicking it."),
                )
            : !isPublished(chosen)
              ? FirstDraftPreview(h, {
                  recipe: chosen,
                  draft: h.queries.draft,
                  catalog: h.queries.catalog,
                  zone,
                  at: answer?.at ?? 0,
                  close: RecipeListPageMessage.ToggledPreview(),
                })
              : RecipePreview(h, {
                  recipe: chosen,
                  file: h.queries.recipe,
                  runs: h.queries.runs,
                  draft: h.queries.draft,
                  catalog: h.queries.catalog,
                  zone,
                  start: AppRoute.print(withStart(route, chosen.id)),
                  close: RecipeListPageMessage.ToggledPreview(),
                }),
      ),
    );
  },
});

/** The selected recipe, in a few things: enough to say whether to open it (design decision 62). */
const RecipePreview = <M>(
  h: Html.H<M>,
  options: {
    readonly recipe: PublishedRecipeSummary;
    readonly file: AsyncResult.AsyncResult<RecipeResponse, ApiRefused>;
    readonly runs: AsyncResult.AsyncResult<ReadRunsPage, ApiRefused>;
    readonly draft: AsyncResult.AsyncResult<Draft, ApiRefused>;
    readonly catalog: AsyncResult.AsyncResult<BlockCatalog, ApiRefused>;
    readonly zone: string;
    readonly start: string;
    readonly close: M;
  },
) => {
  const { recipe, zone } = options;
  const file = Option.getOrUndefined(AsyncResult.value(options.file));
  const page = Option.getOrUndefined(AsyncResult.value(options.runs));
  const valid = file === undefined ? undefined : Result.getOrUndefined(validOf(file));
  const plan = valid === undefined ? undefined : allSucceed(valid);
  const checks = file === undefined ? [] : checksOf(file.recipe);
  const steps = valid === undefined ? [] : [...valid.resolved.main, ...valid.resolved.finally];
  return h.aside
    .class("peek")
    .attr("aria-label", "The selected recipe")
    .children(
      h.div.class("peek-head").children(
        h.span.class("h2").children("Selected recipe"),
        h.span.class("row gap6").children(
          h.a
            .class("btn btn-primary small")
            .attr("href", AppRoute.Recipe.href({ params: { recipeId: recipe.id } }))
            .children("Open"),
          recipe.runnable
            ? h.a.class("btn small").attr("href", options.start).children("Start a run")
            : null,
          h.button
            .class("iconbtn")
            .attrs({
              type: "button",
              "aria-label": "Close the preview",
              title: "Close the preview",
            })
            .on("click", options.close)
            .children(Icon(h, "close")),
        ),
      ),
      h.div
        .class("col gap6")
        .children(
          h.span
            .class("title")
            .children(
              recipe.title,
              " ",
              h.span.class("muted version").children(`v${recipe.version}`),
            ),
          h.span.class("id").children(recipe.id),
          h.span.class("prose").children(recipe.description),
        ),
      recipe._tag === "PublishedWithDraft"
        ? DraftSection(h, {
            recipeId: recipe.id,
            saved: recipe.draft,
            madeFrom: recipe.draft.basedOn,
            draft: options.draft,
            catalog: options.catalog,
            zone,
            at: page?.at ?? recipe.draft.savedAt,
          })
        : null,
      h.section
        .class("col gap6")
        .children(
          h.h3
            .class("h2")
            .children(
              page === undefined || page.runs.length === 0
                ? "Last runs"
                : `Last ${plural(page.runs.length, "run", "runs")}`,
            ),
          page === undefined
            ? h.span.class("muted small").children("Reading its runs…")
            : page.runs.length === 0
              ? h.span.class("muted small").children("No run of it has started yet.")
              : RunMarks(h, { runs: page.runs, at: page.at, zone }),
          h.span
            .class("muted small")
            .children(
              [
                recipe.lastSucceededAt === null || page === undefined
                  ? ""
                  : `Last succeeded ${dayAndTime(recipe.lastSucceededAt, page.at, zone)}`,
                page === undefined ? "" : tallyOf(page.runs),
                `${plural(recipe.runs, "run", "runs")} in all`,
              ]
                .filter((part) => part !== "")
                .join(" · "),
            ),
        ),
      file === undefined
        ? h.p
            .class("muted small")
            .children(
              AsyncResult.isFailure(options.file)
                ? wordsOf(refusalOf(options.file.cause)).says
                : "Reading the recipe…",
            )
        : h.div.class("col gap12").children(
            h.section
              .class("col gap4")
              .children(
                h.h3.class("h2").children("Steps"),
                h.ol
                  .class("startpanel-steplist")
                  .children(
                    ...steps.map(({ step, track }) =>
                      h.li
                        .key(step.id)
                        .children(
                          step.id,
                          track === "Finally" ? h.span.class("muted").children(" · finally") : null,
                        ),
                    ),
                  ),
              ),
            plan === undefined
              ? null
              : h.section.class("col gap4").children(
                  h.h3.class("h2").children("What a run touches"),
                  ...planOf(plan).map((line) =>
                    h.span
                      .key(line.key)
                      .class("small")
                      .children(
                        `${line.symbol} ${line.says}`,
                        h.span.class("muted").children(` · ${line.step}`),
                      ),
                  ),
                ),
            h.section
              .class("col gap4")
              .children(
                h.h3
                  .class("h3")
                  .children(
                    valid === undefined
                      ? "Checks · not passing here"
                      : `Checks · ${checks.length} hold on every path`,
                  ),
                h.span.class("small muted").children(checks.map((check) => check.rule).join(" · ")),
              ),
            h.section
              .class("col gap4")
              .children(
                h.h3.class("h2").children("Inputs"),
                Object.keys(file.recipe.inputs).length === 0
                  ? h.span.class("muted small").children("It takes none.")
                  : h.dl
                      .class("kv")
                      .children(
                        ...Object.entries(file.recipe.inputs).flatMap(([name, input]) => [
                          h.dt.key(`${name}/name`).children(name),
                          h.dd
                            .key(`${name}/type`)
                            .class("wrap-anywhere")
                            .children(kindOf(input.type)),
                        ]),
                      ),
              ),
          ),
    );
};

/** The page with its queries. */
/** What a draft's preview says: who saved it and when, and whether its checks hold (M4 decision 14). */
const DraftSection = <M>(
  h: Html.H<M>,
  options: {
    readonly recipeId: RecipeId;
    readonly saved: { readonly savedBy: string; readonly savedAt: number };
    /** The version it was made from, or null for a recipe never published. */
    readonly madeFrom: number | null;
    readonly draft: AsyncResult.AsyncResult<Draft, ApiRefused>;
    readonly catalog: AsyncResult.AsyncResult<BlockCatalog, ApiRefused>;
    readonly zone: string;
    readonly at: number;
  },
) => {
  const read = Option.getOrUndefined(AsyncResult.value(options.draft));
  const catalog = Option.getOrUndefined(AsyncResult.value(options.catalog));
  const checks =
    read === undefined || catalog === undefined
      ? undefined
      : (() => {
          const blocks = catalog.blocks.map((each) => each.spec);
          return checksWords(
            checkedOf(read.recipe, blocks),
            read.recipe,
            checksOf(read.recipe).length,
          );
        })();
  return h.section
    .class("col gap6")
    .attr("aria-label", "Its draft")
    .children(
      h.h3
        .class("h2")
        .children(options.madeFrom === null ? "Draft" : `Draft, made from v${options.madeFrom}`),
      h.span
        .class("small")
        .children(
          `Saved by ${options.saved.savedBy}, `,
          dayAndTime(options.saved.savedAt, options.at, options.zone),
        ),
      checks === undefined
        ? h.span
            .class("muted small")
            .children(
              AsyncResult.isFailure(options.draft) || AsyncResult.isFailure(options.catalog)
                ? "Its checks could not be run here."
                : "Running its checks…",
            )
        : h.span
            .class(`row gap6 small ${checks.holds ? "ink-succeeded" : "ink-failed"}`)
            .children(Icon(h, checks.holds ? "succeeded" : "failed"), checks.says),
      h.a
        .class("btn small")
        .attr("href", AppRoute.RecipeEdit.href({ params: { recipeId: options.recipeId } }))
        .children("Edit the draft"),
    );
};

/** A recipe that is only a draft: what it is, and its draft. It cannot be started. */
const FirstDraftPreview = <M>(
  h: Html.H<M>,
  options: {
    readonly recipe: Extract<RecipeSummary, { readonly _tag: "DraftOnly" }>;
    readonly draft: AsyncResult.AsyncResult<Draft, ApiRefused>;
    readonly catalog: AsyncResult.AsyncResult<BlockCatalog, ApiRefused>;
    readonly zone: string;
    readonly at: number;
    readonly close: M;
  },
) =>
  h.aside
    .class("peek")
    .attr("aria-label", "The selected recipe")
    .children(
      h.div.class("peek-head").children(
        h.span.class("h2").children("Selected recipe"),
        h.button
          .class("iconbtn")
          .attrs({
            type: "button",
            "aria-label": "Close the preview",
            title: "Close the preview",
          })
          .on("click", options.close)
          .children(Icon(h, "close")),
      ),
      h.div
        .class("col gap6")
        .children(
          h.span
            .class("title")
            .children(options.recipe.title, " ", h.span.class("badge").children("not published")),
          h.span.class("id").children(options.recipe.id),
          h.span.class("prose").children(options.recipe.description),
          h.span
            .class("muted small")
            .children("It has never been published, so it cannot be started yet."),
        ),
      DraftSection(h, {
        recipeId: options.recipe.id,
        saved: options.recipe.draft,
        madeFrom: null,
        draft: options.draft,
        catalog: options.catalog,
        zone: options.zone,
        at: options.at,
      }),
    );

/** "New recipe": its id, fixed from here on, and its title (M4 decision 12). */
const NewRecipeDialog = (h: Html.H<typeof RecipeListPageMessage.Type>, form: NewRecipe) => {
  const fields =
    form._tag === "Closed" ? { id: "", title: "", tried: false } : { tried: false, ...form };
  const idSays = fields.tried ? idProblem(fields.id) : undefined;
  const titleSays = fields.tried ? titleProblem(fields.title) : undefined;
  return ConfirmDialog(h, {
    open: form._tag !== "Closed",
    title: "New recipe",
    back: "Cancel",
    closed: RecipeListPageMessage.ClickedCancelNew(),
    body: [
      h.label
        .key("id")
        .class("col gap4")
        .children(
          h.span.class("strong").children("Id"),
          h.input
            .class("input mono")
            .attrs({
              "aria-invalid": idSays === undefined ? undefined : "true",
              placeholder: "nightly-export",
              autocomplete: "off",
            })
            .value(fields.id)
            .on("input", ({ value }) => RecipeListPageMessage.ChangedNewId({ text: value })),
          h.span
            .class(`small ${idSays === undefined ? "muted" : "ink-failed"}`)
            .children(idSays ?? "Fixed once the recipe is made: runs and links name it."),
        ),
      h.label
        .key("title")
        .class("col gap4")
        .children(
          h.span.class("strong").children("Title"),
          h.input
            .class("input")
            .attrs({ "aria-invalid": titleSays === undefined ? undefined : "true" })
            .value(fields.title)
            .on("input", ({ value }) => RecipeListPageMessage.ChangedNewTitle({ text: value })),
          titleSays === undefined ? null : h.span.class("small ink-failed").children(titleSays),
        ),
      form._tag === "Refused"
        ? h.p
            .key("refused")
            .class("prose")
            .attr("role", "alert")
            .children(`${wordsOf(form.refusal).says} ${wordsOf(form.refusal).next}`)
        : null,
      h.p
        .key("then")
        .class("muted small")
        .children("It starts as a draft with no steps, and opens in the editor."),
    ],
    action: [
      h.button
        .key("create")
        .class("btn btn-primary tall")
        .attr("type", "button")
        .disabled(form._tag === "Creating")
        .on("click", RecipeListPageMessage.ClickedCreate())
        .children(form._tag === "Creating" ? "Creating…" : "Create"),
    ],
  });
};

export const RecipeListPage = RecipeListPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ReadRecipeList.layer,
      GetRecipe.layer,
      ListRecipeRuns.layer,
      PeekDraft.layer,
      GetBlocks.layer,
      CreateRecipe.layer,
    ).pipe(Layer.provideMerge(Api.layer)),
  ),
);
