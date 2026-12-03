import { RecipeId } from "@aemeth/core";
import type { PublishedRecipeSummary, RecipeResponse, RecipeSummary } from "@aemeth/core";
import { isPublished } from "@aemeth/core";
import type { ReadRunsPage } from "#domain/lists";
import { Icon } from "#components/icons";
import { dayAndTime, RunMarks, tallyOf } from "#components/RunMarks";
import { StateChip } from "#components/StateChip";
import { ThemeButton } from "#components/ThemeButton";
import { allSucceed, planOf } from "#domain/plan";
import { plural } from "#domain/preview";
import { refusalOf } from "#domain/refusal";
import type { ApiRefused } from "#domain/refusal";
import { kindOf } from "#domain/resources";
import { checksOf } from "#domain/spine";
import { nextTheme, Theme } from "#domain/theme";
import { validOf } from "#domain/valid";
import { wordsOf } from "#domain/wording";
import { GetRecipe } from "#queries/GetRecipe";
import { ListRecipeRuns } from "#queries/ListRecipeRuns";
import { ReadRecipeList } from "#queries/ReadRecipeList";
import { Api } from "#services/Api";
import { Command, Component, Head, Router, UiSchema } from "@effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "@effect/ui/html";
import { Layer, Option, Result, Schema } from "effect";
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
});

const RecipeListPageEvents = UiSchema.TaggedEnum({
  /** The theme the switcher in the page's bar asks for; the app owns it. */
  RequestedTheme: { theme: Theme },
});

/**
 * The recipes in the order the list draws them: those that can run, then those that cannot yet.
 * Only those with a published version: a recipe that is a draft and no more is listed from M4
 * Part F, and the engine lists none before Part C.
 */
const ordered = (recipes: ReadonlyArray<RecipeSummary>): ReadonlyArray<PublishedRecipeSummary> => {
  const published = recipes.filter(isPublished);
  return [
    ...published.filter((recipe) => recipe.runnable),
    ...published.filter((recipe) => !recipe.runnable),
  ];
};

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
  model: Schema.Struct({ preview: Schema.Boolean }),
  message: RecipeListPageMessage,
  events: RecipeListPageEvents,
  queries: {
    list: { query: ReadRecipeList, args: () => ({}) },
    recipe: {
      query: GetRecipe,
      dropPrevious: true,
      args: ({ model, props }) =>
        model.preview && props.route.search.recipe !== undefined
          ? { recipeId: props.route.search.recipe }
          : undefined,
    },
    runs: {
      query: ListRecipeRuns,
      dropPrevious: true,
      args: ({ model, props }) =>
        model.preview && props.route.search.recipe !== undefined
          ? { recipeId: props.route.search.recipe }
          : undefined,
    },
  },
}).make({
  init: ($) => ({ preview: $.props.initialPreview ?? false }),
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
      return recipeId === undefined
        ? $.model
        : $.run(AppNavigation.Recipe.push({ params: { recipeId } }).pipe(Command.asNoop));
    },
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
    const ready = recipes.filter((recipe) => recipe.runnable);
    const notYet = recipes.filter((recipe) => !recipe.runnable);

    const row = (recipe: PublishedRecipeSummary) => {
      const href = AppRoute.Recipe.href({ params: { recipeId: recipe.id } });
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
                  h.span.class("muted version").children(`v${recipe.version}`),
                  " ",
                  h.span.class("id").children(recipe.id),
                ),
              h.span
                .class("r-last muted")
                .children(
                  !recipe.runnable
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
                  recipe.lastSucceededAt === null
                    ? ""
                    : dayAndTime(recipe.lastSucceededAt, at, zone),
                ),
              h.span.class("r-runs muted num").children(recipe.runs.toLocaleString("en-US")),
            ),
          recipe.runnable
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

    const group = (label: string, members: ReadonlyArray<PublishedRecipeSummary>) =>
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
              );

    const chosen = recipes.find((recipe) => recipe.id === selected);
    return h.section.class("page").children(
      h.div.class("bar").children(
        h.h1
          .class("h1 small")
          .children("Recipes ", h.span.class("muted num regular").children(String(recipes.length))),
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
                    `${plural(recipes.length, "recipe", "recipes")}, as deployed with the engine`,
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
            : RecipePreview(h, {
                recipe: chosen,
                file: h.queries.recipe,
                runs: h.queries.runs,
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
export const RecipeListPage = RecipeListPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(ReadRecipeList.layer, GetRecipe.layer, ListRecipeRuns.layer).pipe(
      Layer.provideMerge(Api.layer),
    ),
  ),
);
