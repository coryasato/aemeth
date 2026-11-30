import { Schema } from "effect";
import { BlockSpec } from "../BlockSpec";
import { Name, Prose, RecipeId, Version } from "../ids";
import { Recipe, RecipeInput } from "../Recipe";
import { EpochMillis } from "../run/RunEvent";
import { RunSummary } from "./runs";

/**
 * One recipe in `GET /api/recipes`. `runnable` says every block it names has code: a recipe can
 * be read before it can be run. The last three come from the index.
 */
export const RecipeSummary = Schema.Struct({
  id: RecipeId,
  version: Version,
  title: Prose,
  description: Prose,
  inputs: Schema.Record(Name, RecipeInput),
  runnable: Schema.Boolean,
  /** How many runs of it the index holds. */
  runs: Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 1e9 }))),
  lastRun: Schema.NullOr(RunSummary),
  lastSucceededAt: Schema.NullOr(EpochMillis),
});
export type RecipeSummary = typeof RecipeSummary.Type;

export const RecipesResponse = Schema.Struct({ recipes: Schema.Array(RecipeSummary) });

/**
 * `GET /api/runs/:id/recipe`: the document the run started with, and the declaration of every
 * block it names, undo blocks among them. Enough to validate it again in the browser.
 */
export const RecipeWithBlocks = Schema.Struct({
  recipe: Recipe,
  blocks: Schema.Array(BlockSpec),
});
export type RecipeWithBlocks = typeof RecipeWithBlocks.Type;

/** `GET /api/recipes/:id`: the same of a recipe file, and whether it can be run. */
export const RecipeResponse = Schema.Struct({
  recipe: Recipe,
  blocks: Schema.Array(BlockSpec),
  runnable: Schema.Boolean,
});
export type RecipeResponse = typeof RecipeResponse.Type;
