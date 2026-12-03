import { Schema } from "effect";
import { BlockSpec } from "../BlockSpec";
import { Name, Prose, RecipeId, Version } from "../ids";
import { Recipe, RecipeInput } from "../Recipe";
import { EpochMillis } from "../run/RunEvent";
import { DraftSummary, FirstDraftSummary } from "./builder";
import { RunSummary } from "./runs";

const Count = Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 1e9 })));

/** What a recipe in the list has whether it is published or not: of its latest version, or of its draft if it has none. */
const listed = {
  id: RecipeId,
  title: Prose,
  description: Prose,
  inputs: Schema.Record(Name, RecipeInput),
};

/**
 * What only a recipe with a published version has. `runnable` says every block its latest
 * version names has code: a recipe can be read before it can be run. `fileConflict` says a
 * bundled recipe file has that version's number and another document (M4 decision 1). The last
 * three come from the index.
 */
const published = {
  version: Version,
  fileConflict: Schema.Boolean,
  runnable: Schema.Boolean,
  /** How many runs of it the index holds. */
  runs: Count,
  lastRun: Schema.NullOr(RunSummary),
  lastSucceededAt: Schema.NullOr(EpochMillis),
};

/**
 * One recipe in `GET /api/recipes` (M4 decision 20). A recipe has a published version, a draft
 * or both, and only one with a version has a version's number, can be started and has runs.
 */
export const RecipeSummary = Schema.TaggedUnion({
  Published: { ...listed, ...published },
  PublishedWithDraft: { ...listed, ...published, draft: DraftSummary },
  DraftOnly: { ...listed, draft: FirstDraftSummary },
});
export type RecipeSummary = typeof RecipeSummary.Type;

/** A recipe in the list that has a published version: what a run can be started on. */
export const PublishedRecipeSummary = Schema.Union([
  RecipeSummary.cases.Published,
  RecipeSummary.cases.PublishedWithDraft,
]);
export type PublishedRecipeSummary = typeof PublishedRecipeSummary.Type;

/** Whether a recipe in the list has a published version. */
export const isPublished = (summary: RecipeSummary): summary is PublishedRecipeSummary =>
  summary._tag !== "DraftOnly";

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

/**
 * `GET /api/recipes/:id` and `GET /api/recipes/:id/versions/:version`: the same of a published
 * version, and whether it can be run.
 */
export const RecipeResponse = Schema.Struct({
  recipe: Recipe,
  blocks: Schema.Array(BlockSpec),
  runnable: Schema.Boolean,
});
export type RecipeResponse = typeof RecipeResponse.Type;
