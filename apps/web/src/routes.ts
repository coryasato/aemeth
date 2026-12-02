import { IndexedState, RecipeId, RunId, StepId } from "@aemeth/core";
import { Route } from "@effect/ui";
import { Effect, Schema } from "effect";

/**
 * "Start a run" is a panel over whatever page is open, kept in the search (design decision 83):
 * `?start` opens it on the recipe chooser, `?start=<recipe>` on that recipe. Every route but the
 * not-found one has it (M3 decision 6). A bare `?start` decodes as the empty string.
 */
const start = Schema.optional(Schema.String);

/** Which of a run's three views its left pane shows. */
export const RunView = Schema.Literals(["timeline", "log", "resources"]);

/** The app's routes. Pages build links from these; only `App` navigates with them. */
export const AppRoute = Route.union({
  /** The run list, with its filters and the run selected for the preview (design decisions 58 to 62). */
  Runs: Route.make("/", {
    search: {
      state: Schema.optional(IndexedState),
      recipe: Schema.optional(RecipeId),
      /** Any part of a run's id, as typed (M3 decision 14). */
      id: Schema.optional(Schema.String),
      /** The run selected in the list, which the preview shows. */
      run: Schema.optional(RunId),
      start,
    },
  }),
  /** A run's page: which tab the left column shows, and the step or event selected. */
  Run: Route.make("/runs/:runId", {
    params: { runId: RunId },
    search: {
      view: RunView.pipe(Schema.withDecodingDefaultKey(Effect.succeed("timeline" as const))),
      step: Schema.optional(StepId),
      /** Set when the row selected is the step's undo, which is a row of its own. */
      undo: Schema.optional(Schema.Literal("1")),
      event: Schema.optional(Schema.FiniteFromString),
      /** The resource selected in the Resources tab, by its column's key. */
      resource: Schema.optional(Schema.String),
      start,
    },
  }),
  Recipes: Route.make("/recipes", { search: { start } }),
  Recipe: Route.make("/recipes/:recipeId", { params: { recipeId: RecipeId }, search: { start } }),
  NotFound: Route.make("/*"),
});
export type AppRoute = typeof AppRoute.Type;
