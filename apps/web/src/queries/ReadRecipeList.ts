import { ReadRecipes } from "#domain/lists";
import { ApiRefused } from "#domain/refusal";
import { RecipesTag, RunsTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Clock, Effect } from "effect";

/**
 * Every recipe, with its last run and when it last succeeded, and the moment that was read: the
 * recipe list and the start panel's chooser. Read every 5 seconds, as the run list is, since a
 * recipe's last run is a run.
 */
export class ReadRecipeList extends Query.Service<ReadRecipeList>()("recipes/ReadRecipeList", {
  success: ReadRecipes,
  error: ApiRefused,
  staleTime: "5 seconds",
  refetchInterval: "5 seconds",
  tags: [RunsTag, RecipesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return () =>
        Effect.zipWith(api.recipes, Clock.currentTimeMillis, (answer, at) => ({ ...answer, at }));
    }),
  );
}
