import { RecipeId, RecipeResponse, Version } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { mayAnswerLater } from "./GetRunEvents";
import { Effect } from "effect";

/**
 * One published version of a recipe, with the declaration of every block it names. A version is
 * never changed once published (M4 decision 5), so it is kept for as long as it is read.
 */
export class GetRecipeVersion extends Query.Service<GetRecipeVersion>()(
  "recipes/GetRecipeVersion",
  {
    args: { recipeId: RecipeId, version: Version },
    success: RecipeResponse,
    error: ApiRefused,
    staleTime: "Infinity",
    refetchInterval: (result) =>
      result._tag === "Failure" && mayAnswerLater(result.cause) ? "2 seconds" : undefined,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ recipeId, version }) => api.version(recipeId, version);
    }),
  );
}
