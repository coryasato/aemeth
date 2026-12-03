import { isPublished, PublishedRecipeSummary, RecipeId } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { RecipesTag, RunsTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Effect, Schema } from "effect";

/**
 * What the index knows of one recipe's runs: how many there are and when one last succeeded.
 * `null` if the engine lists no such recipe, or lists it with a draft and no published version. Read every 5 seconds, as the recipe's last runs
 * are, so that the two agree on a page that stays open.
 */
export class GetRecipeSummary extends Query.Service<GetRecipeSummary>()(
  "recipes/GetRecipeSummary",
  {
    args: { recipeId: RecipeId },
    success: Schema.NullOr(PublishedRecipeSummary),
    error: ApiRefused,
    staleTime: "5 seconds",
    refetchInterval: "5 seconds",
    tags: [RunsTag, RecipesTag],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ recipeId }) =>
        Effect.map(
          api.recipes,
          ({ recipes }) => recipes.filter(isPublished).find((each) => each.id === recipeId) ?? null,
        );
    }),
  );
}
