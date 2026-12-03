import { RecipeId, VersionsResponse } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { RecipesTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Effect } from "effect";

/** A recipe's published versions, newest first: read again when one is published. */
export class ListVersions extends Query.Service<ListVersions>()("recipes/ListVersions", {
  args: { recipeId: RecipeId },
  success: VersionsResponse,
  error: ApiRefused,
  staleTime: "1 minute",
  tags: [RecipesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ recipeId }) => api.versions(recipeId);
    }),
  );
}
