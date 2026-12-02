import type { RecipeResponse, RunSummary, ValidRecipe } from "@aemeth/core";
import { Icon } from "#components/icons";
import type { IconName } from "#components/icons";
import { Words } from "#components/Sentence";
import { Spine } from "#components/Spine";
import { StateChip } from "#components/StateChip";
import { ThemeButton } from "#components/ThemeButton";
import { plural } from "#domain/preview";
import { refusalOf } from "#domain/refusal";
import { kindOf } from "#domain/resources";
import { checksOf, choicesOf, endsOf, marksOf } from "#domain/spine";
import type { Choice } from "#domain/spine";
import { nextTheme, Theme } from "#domain/theme";
import { clock, dayLabel, dayOf } from "#domain/time";
import { validOf } from "#domain/valid";
import { stateLabel, wordsOf } from "#domain/wording";
import { GetRecipe } from "#queries/GetRecipe";
import { ListRecipeRuns } from "#queries/ListRecipeRuns";
import { GetRecipeSummary } from "#queries/GetRecipeSummary";
import { Api } from "#services/Api";
import { layoutOf } from "@aemeth/spine";
import { Component, Head, UiSchema } from "@effect/ui";
import { Html, HtmlSubscription } from "@effect/ui/html";
import { Layer, Option, Result, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { AppRoute } from "../../routes";

const RecipeRoute = AppRoute.subset(["Recipe"]);

const RecipePageMessage = UiSchema.TaggedEnum({
  ClickedChoice: { key: Schema.String },
  /** The step to stand at on the chosen path, asked for by a button or a key; none leaves it. */
  RequestedStep: { at: Schema.NullOr(Schema.Finite) },
  ClickedTheme: {},
});

const RecipePageEvents = UiSchema.TaggedEnum({
  /** The theme the switcher in the page's bar asks for; the app owns it. */
  RequestedTheme: { theme: Theme },
});

const RecipePageModel = Schema.Struct({
  /** The path chosen in the chooser, by its choice's key. */
  choice: Schema.NullOr(Schema.String),
  /** The step reached on it while it is stepped through, as a place in the path's entries. */
  at: Schema.NullOr(Schema.Finite),
});
type RecipePageModel = typeof RecipePageModel.Type;

/** The path being shown: the validated recipe, its choices, the one chosen and where on it. */
type Walk = {
  readonly valid: ValidRecipe;
  readonly choices: ReadonlyArray<Choice>;
  readonly choice: Choice | undefined;
  /** How many steps the chosen path has. */
  readonly steps: number;
  /** The step reached, held inside the path. */
  readonly at: number | null;
};

const walkOf = (answer: RecipeResponse | undefined, model: RecipePageModel): Walk | undefined => {
  const valid = answer === undefined ? undefined : Result.getOrUndefined(validOf(answer));
  if (valid === undefined) {
    return undefined;
  }
  const choices = choicesOf(valid);
  const choice = choices.find((each) => each.key === model.choice);
  const steps = choice === undefined ? 0 : (valid.paths[choice.shown]?.entries.length ?? 0);
  return {
    valid,
    choices,
    choice,
    steps,
    at: model.at === null || steps === 0 ? null : Math.max(0, Math.min(model.at, steps - 1)),
  };
};

const runIcon = {
  Running: ["running", "running"],
  WaitingForApproval: ["waiting", "waiting"],
  Succeeded: ["succeeded", "succeeded"],
  Failed: ["failed", "failed"],
  Cancelled: ["cancelled", "cancelled"],
  NeedsAttention: ["attention", "failed"],
} as const satisfies Record<RunSummary["state"], readonly [IconName, string]>;

/** "today at 11:30", "yesterday at 18:30", "Nov 26 at 19:41". */
const dayAndTime = (at: number, now: number, zone: string): string => {
  const day = dayLabel(dayOf(at, zone), now, zone);
  return `${day === "Today" || day === "Yesterday" ? day.toLowerCase() : day} at ${clock(at, zone)}`;
};

/**
 * A recipe's page (design decisions 45, 67, 72 and 82): the spine of its steps, read-only, with
 * the path chooser over it, and beside it a rail of its last runs, its inputs, its version and
 * its checks.
 *
 * The recipe is validated here by core's own `validate`, so the chooser's counts are the
 * validator's paths and a chosen path is one of them. Choosing one lights it on the spine;
 * "Step through" then stands on one step at a time and says what that step does on this path,
 * from its block's declaration. Nothing runs.
 */
const RecipePageNoDeps = Html.component({
  name: "RecipePage",
  props: Schema.Struct({
    route: RecipeRoute,
    timeZone: Schema.String,
    theme: Theme,
    /** A seed for the workbench's cases: the path chosen, and the step reached on it. */
    initialPath: Schema.optional(RecipePageModel),
  }),
  model: RecipePageModel,
  message: RecipePageMessage,
  events: RecipePageEvents,
  queries: {
    recipe: { query: GetRecipe, args: ({ props }) => ({ recipeId: props.route.params.recipeId }) },
    summary: {
      query: GetRecipeSummary,
      args: ({ props }) => ({ recipeId: props.route.params.recipeId }),
    },
    runs: {
      query: ListRecipeRuns,
      args: ({ props }) => ({ recipeId: props.route.params.recipeId }),
    },
  },
}).make({
  init: ($) => $.props.initialPath ?? { choice: null, at: null },
  update: {
    // Choosing the path that is shown puts it away. Another path is stepped from its start.
    ClickedChoice: ($, { key }) =>
      $.evolve({
        choice: (chosen) => (chosen === key ? null : key),
        at: (at) => (at === null || $.model.choice === key ? null : 0),
      }),
    RequestedStep: ($, { at }) => $.evolve({ at }),
    ClickedTheme: ($) =>
      $.emit(RecipePageEvents.RequestedTheme({ theme: nextTheme($.props.theme) })),
  },
  subscriptions: ($) => {
    // While a path is stepped through, the arrows step and Escape leaves, from anywhere on the
    // page unless a control already took the key (design decision 82).
    const walk = walkOf(Option.getOrUndefined(AsyncResult.value($.queries.recipe)), $.model);
    const at = walk?.at ?? null;
    return at === null || walk === undefined
      ? []
      : [
          HtmlSubscription.onDocument(
            "keydown",
            ({ key, defaultPrevented, editable, ctrl, meta, alt, shift }) =>
              defaultPrevented || editable || ctrl || meta || alt || shift
                ? undefined
                : key === "ArrowRight"
                  ? RecipePageMessage.RequestedStep({ at: Math.min(at + 1, walk.steps - 1) })
                  : key === "ArrowLeft"
                    ? RecipePageMessage.RequestedStep({ at: Math.max(at - 1, 0) })
                    : key === "Escape"
                      ? RecipePageMessage.RequestedStep({ at: null })
                      : undefined,
            { preventDefault: true },
          ),
        ];
  },
  head: ($) => [
    Head.title(
      AsyncResult.isSuccess($.queries.recipe)
        ? $.queries.recipe.value.recipe.title
        : $.props.route.params.recipeId,
    ),
  ],
  view: (h, model) => {
    const { route, timeZone: zone } = h.props;
    const { recipeId } = route.params;
    const bar = h.div
      .class("bar")
      .children(
        h.nav
          .class("crumbs muted")
          .attr("aria-label", "Breadcrumb")
          .children(
            h.a.attr("href", AppRoute.Recipes.href()).children("Recipes"),
            h.span.children("/"),
            h.span.class("id ellipsis").children(recipeId),
          ),
        h.span.class("grow"),
        ThemeButton(h, h.props.theme, RecipePageMessage.ClickedTheme()),
      );

    const read = h.queries.recipe;
    const answer = Option.getOrUndefined(AsyncResult.value(read));
    if (answer === undefined) {
      const refused = AsyncResult.isFailure(read) ? refusalOf(read.cause) : null;
      return h.section.class("page").children(
        bar,
        refused === null
          ? h.p.class("muted state-line").children("Reading the recipe…")
          : h.div
              .class("state-line")
              .attr("role", "alert")
              .children(
                h.p.children(
                  refused.error === "NotFound"
                    ? "The engine has no recipe by that name."
                    : wordsOf(refused).says,
                ),
                h.p
                  .class("muted")
                  .children(
                    h.a.attr("href", AppRoute.Recipes.href()).children("Back to the recipes"),
                  ),
              ),
      );
    }
    const { recipe, blocks, runnable } = answer;
    const validated = validOf(answer);
    const walk = walkOf(answer, model);
    const chosen =
      walk?.choice === undefined
        ? null
        : { choice: walk.choice, ends: endsOf(walk.valid, walk.choice) };
    const marks =
      walk === undefined || walk.choice === undefined
        ? null
        : marksOf(walk.valid, walk.choice.shown, walk.at);
    const layout = layoutOf(
      recipe,
      blocks,
      marks === null
        ? undefined
        : new Map([...marks.cards].map(([step, mark]) => [step, mark.note])),
    );
    const step = (at: number | null) => RecipePageMessage.RequestedStep({ at });

    const pathBar =
      walk === undefined
        ? h.div
            .class("bar pathbar")
            .attr("role", "alert")
            .children(
              h.span.children(
                `This recipe does not pass its checks here (${Result.isFailure(validated) ? validated.failure._tag : "unknown"}), so it has no paths to choose from.`,
              ),
            )
        : h.div.class("bar pathbar").children(
            h.span
              .class("muted")
              .attr(
                "title",
                "How many of the validator's paths each choice stands for. A choice is more than one path because an undo or a Finally step can fail, and a cancel can land before any step.",
              )
              .children(`Path · ${walk.valid.paths.length} in all`),
            h.div
              .class("segs")
              .attrs({ role: "group", "aria-label": "Path" })
              .children(
                walk.choices.map((choice) =>
                  h.button
                    .key(choice.key)
                    .class("seg")
                    .attrs({
                      type: "button",
                      "aria-pressed": choice.key === walk.choice?.key ? "true" : "false",
                    })
                    .on("click", RecipePageMessage.ClickedChoice({ key: choice.key }))
                    .children(
                      choice.label,
                      " ",
                      h.span.class("muted num regular").children(String(choice.paths.length)),
                    ),
                ),
              ),
            h.span.class("grow"),
            chosen === null
              ? h.span.class("muted small").children("Choose a path to see where it leads.")
              : walk.at === null
                ? h.span.class("row gap6 muted small pathends").children(
                    "ends as",
                    StateChip(h, chosen.ends.result),
                    chosen.ends.others.map((other) =>
                      h.span
                        .key(other.result)
                        .children(
                          `· or ${stateLabel[other.result].toLowerCase()}${other.when === "" ? "" : `, ${other.when}`}: ${other.count} of these ${plural(chosen.ends.total, "path", "paths")}`,
                        ),
                    ),
                    walk.steps === 0
                      ? null
                      : h.button
                          .class("mini")
                          .attr("type", "button")
                          .on("click", step(0))
                          .children("Step through ›"),
                  )
                : h.span.class("row gap6 muted small").children(
                    h.button
                      .class("mini")
                      .attrs({ type: "button", "aria-label": "Previous step" })
                      .disabled(walk.at === 0)
                      .on("click", step(Math.max(walk.at - 1, 0)))
                      .children("‹ Previous"),
                    h.span
                      .class("num strong")
                      .attr("role", "status")
                      .children(`${walk.at + 1} of ${walk.steps}`),
                    h.button
                      .class("mini")
                      .attrs({ type: "button", "aria-label": "Next step" })
                      .disabled(walk.at === walk.steps - 1)
                      .on("click", step(Math.min(walk.at + 1, walk.steps - 1)))
                      .children("Next ›"),
                    h.span.children("← → step · nothing runs"),
                    h.button
                      .class("mini")
                      .attr("type", "button")
                      .on("click", step(null))
                      .children("Done"),
                  ),
          );

    const summary = Option.getOrUndefined(AsyncResult.value(h.queries.summary)) ?? undefined;
    const page = Option.getOrUndefined(AsyncResult.value(h.queries.runs));
    // A run that has not ended has not failed: it is counted apart.
    const going =
      page?.runs.filter((run) => run.state === "Running" || run.state === "WaitingForApproval")
        .length ?? 0;
    const ended = (page?.runs.length ?? 0) - going;
    const succeeded = page?.runs.filter((run) => run.state === "Succeeded").length ?? 0;
    const tally = [
      ended === 0 ? "" : `${succeeded} of the last ${ended} succeeded`,
      going === 0 ? "" : `${going} still going`,
    ]
      .filter((part) => part !== "")
      .join(" · ");
    const checks = checksOf(recipe);
    const inputs = Object.entries(recipe.inputs);

    const rail = h.aside
      .class("rail")
      .attr("aria-label", "About this recipe")
      .children(
        h.section.children(
          h.h2
            .class("h2")
            .children(
              page === undefined || page.runs.length === 0
                ? "Last runs"
                : `Last ${plural(page.runs.length, "run", "runs")}`,
            ),
          page === undefined
            ? h.span
                .class("muted small")
                .children(
                  AsyncResult.isFailure(h.queries.runs)
                    ? wordsOf(refusalOf(h.queries.runs.cause)).says
                    : "Reading its runs…",
                )
            : page.runs.length === 0
              ? h.span.class("muted small").children("No run of it has started yet.")
              : [
                  h.div.class("marks").children(
                    page.runs.map((run) => {
                      const [icon, ink] = runIcon[run.state];
                      const label = `${stateLabel[run.state]}, ${dayAndTime(run.startedAt, page.at, zone)}`;
                      return h.a
                        .key(run.runId)
                        .class(`ink-${ink}`)
                        .attrs({
                          href: AppRoute.Run.href({ params: { runId: run.runId } }),
                          title: label,
                        })
                        .children(Icon(h, icon, label));
                    }),
                  ),
                  summary === undefined || summary.lastSucceededAt === null
                    ? null
                    : h.span.children(
                        "Last succeeded ",
                        h.span
                          .class("strong")
                          .children(dayAndTime(summary.lastSucceededAt, page.at, zone)),
                      ),
                  h.span
                    .class("muted small")
                    .children(
                      `${tally} · `,
                      h.a
                        .attr("href", AppRoute.Runs.href({ search: { recipe: recipeId } }))
                        .children(
                          summary === undefined
                            ? "all its runs"
                            : `all ${plural(summary.runs, "run", "runs")}`,
                        ),
                    ),
                ],
        ),
        h.section.children(
          h.h2.class("h2").children("Inputs"),
          inputs.length === 0
            ? h.span.class("muted small").children("It takes none.")
            : h.dl
                .class("kv")
                .children(
                  inputs.flatMap(([name, input]) => [
                    h.dt.key(`${name}/name`).children(name),
                    h.dd.key(`${name}/type`).class("wrap-anywhere").children(kindOf(input.type)),
                  ]),
                ),
        ),
        h.section.children(
          h.h2.class("h2").children("Version"),
          h.dl
            .class("kv")
            .children(
              h.dt.children(`v${recipe.version}`),
              h.dd.children(
                runnable
                  ? "the version new runs use"
                  : "cannot be run yet: a block it names has no code",
              ),
            ),
        ),
        h.section.class("checks-list").children(
          h.h2
            .class("h2")
            .children(
              Result.isSuccess(validated)
                ? `Checks · ${checks.length} hold on every path`
                : `Checks · not passing here (${validated.failure._tag})`,
            ),
          checks.map((check, index) =>
            h.div
              .key(`${index}/${check.rule}`)
              .class("col gap2")
              .children(
                h.div
                  .class("row gap6")
                  .children(
                    Result.isSuccess(validated)
                      ? h.span.class("ink-succeeded row").children(Icon(h, "succeeded", "Holds"))
                      : null,
                    h.span.class("strong").children(check.rule),
                    h.span.class("grow"),
                    h.span
                      .class("muted tiny")
                      .children(check.alwaysOn ? "always on" : "this recipe"),
                  ),
                h.span.class("prose").children(Words(h, check.says)),
              ),
          ),
        ),
      );

    return h.section
      .class("page recipepage")
      .children(
        bar,
        h.div
          .class("bar titlebar")
          .children(
            h.h1
              .class("h1")
              .children(
                recipe.title,
                " ",
                h.span.class("muted version").children(`v${recipe.version}`),
              ),
          ),
        h.div.class("props").children(h.span.class("prose").children(recipe.description)),
        h.div
          .class("split recipe")
          .children(
            h.section
              .attr("aria-label", "Steps")
              .children(
                pathBar,
                h.div
                  .class("scroll spine-scroll")
                  .children(
                    Spine(h, { layout, marks }),
                    layout.unplaced.length === 0
                      ? null
                      : h.p
                          .class("muted small")
                          .children(
                            `Not drawn, since nothing leads to them: ${layout.unplaced.join(", ")}.`,
                          ),
                  ),
              ),
            rail,
          ),
      );
  },
});

/** The page with its queries. */
export const RecipePage = RecipePageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetRecipe.layer, GetRecipeSummary.layer, ListRecipeRuns.layer).pipe(
      Layer.provideMerge(Api.layer),
    ),
  ),
);
