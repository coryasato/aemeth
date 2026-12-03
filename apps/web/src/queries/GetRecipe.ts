import { RecipeId, RecipeResponse } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { RecipesTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { mayAnswerLater } from "./GetRunEvents";
import { Effect } from "effect";

/**
 * One recipe file: its document, the declaration of every block it names, and whether the
 * engine can run it. A file changes only with a deploy, so it is kept a minute, as the list of
 * recipes is; a read the engine did not answer is asked again every 2 seconds.
 */
export class GetRecipe extends Query.Service<GetRecipe>()("recipes/GetRecipe", {
  args: { recipeId: RecipeId },
  success: RecipeResponse,
  error: ApiRefused,
  staleTime: "1 minute",
  tags: [RecipesTag],
  refetchInterval: (result) =>
    result._tag === "Failure" && mayAnswerLater(result.cause) ? "2 seconds" : undefined,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ recipeId }) => api.recipe(recipeId);
    }),
  );
}
