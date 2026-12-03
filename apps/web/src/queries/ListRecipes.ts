import { RecipesResponse } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { RecipesTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Effect } from "effect";

/** Every recipe file the engine has: a row's title, and the recipe picker. */
export class ListRecipes extends Query.Service<ListRecipes>()("recipes/ListRecipes", {
  success: RecipesResponse,
  error: ApiRefused,
  staleTime: "1 minute",
  tags: [RecipesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return () => api.recipes;
    }),
  );
}
