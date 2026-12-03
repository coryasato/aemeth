import { IndexedState, RecipeId, RunId, StepId, Version } from "@aemeth/core";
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

/** The editor's two tabs. */
const EditorTab = Schema.Literals(["steps", "details"]);

/**
 * What the editor's drawer shows. With a step selected and none named, the step. The publish
 * drawer is the editor's Model and not the address's, so that no link opens it over a draft
 * that does not hold (M4 decision 59).
 */
const EditorDrawer = Schema.Literals(["step", "checks"]);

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
  /** The recipe list, with the recipe selected for the preview (design decisions 46 and 62). */
  Recipes: Route.make("/recipes", { search: { recipe: Schema.optional(RecipeId), start } }),
  /** A recipe's page: its latest version, or with `version` an earlier one, read-only. */
  Recipe: Route.make("/recipes/:recipeId", {
    params: { recipeId: RecipeId },
    search: {
      version: Schema.optional(Schema.FiniteFromString.pipe(Schema.decodeTo(Version))),
      start,
    },
  }),
  /**
   * A recipe's draft in the editor (M4, "The web app"): its tab, the step selected, and what the
   * drawer beside the spine shows, so that a link opens the same state.
   */
  RecipeEdit: Route.make("/recipes/:recipeId/edit", {
    params: { recipeId: RecipeId },
    search: {
      tab: EditorTab.pipe(Schema.withDecodingDefaultKey(Effect.succeed("steps" as const))),
      step: Schema.optional(StepId),
      drawer: Schema.optional(EditorDrawer),
      /** What the lane beside the steps shows: failure paths, or with "values" the values (design decision 70). */
      lane: Schema.optional(Schema.Literal("values")),
      /** With "changes", what changed since the version the draft is based on is marked on the cards. */
      marks: Schema.optional(Schema.Literal("changes")),
      start,
    },
  }),
  NotFound: Route.make("/*"),
});
export type AppRoute = typeof AppRoute.Type;

/**
 * The route with the start panel opened over it, on the chooser or on one recipe. Opened from a
 * recipe's page it starts on that recipe (design decision 64); the not-found page opens it over
 * the runs.
 */
export const withStart = (route: AppRoute, recipe?: string): AppRoute =>
  AppRoute.match(route, {
    Runs: (r) => ({ ...r, search: { ...r.search, start: recipe ?? "" } }),
    Run: (r) => ({ ...r, search: { ...r.search, start: recipe ?? "" } }),
    Recipes: (r) => ({ ...r, search: { ...r.search, start: recipe ?? "" } }),
    Recipe: (r) => ({ ...r, search: { ...r.search, start: recipe ?? r.params.recipeId } }),
    // A draft is not what a run starts on: from the editor the panel opens on the chooser.
    RecipeEdit: (r) => ({ ...r, search: { ...r.search, start: recipe ?? "" } }),
    NotFound: () => AppRoute.Runs({ search: { start: recipe ?? "" } }),
  });

/** The route with the start panel closed. */
export const withoutStart = (route: AppRoute): AppRoute =>
  AppRoute.match(route, {
    Runs: (r) => ({ ...r, search: { ...r.search, start: undefined } }),
    Run: (r) => ({ ...r, search: { ...r.search, start: undefined } }),
    Recipes: (r) => ({ ...r, search: { ...r.search, start: undefined } }),
    Recipe: (r) => ({ ...r, search: { ...r.search, start: undefined } }),
    RecipeEdit: (r) => ({ ...r, search: { ...r.search, start: undefined } }),
    NotFound: (r) => r,
  });
