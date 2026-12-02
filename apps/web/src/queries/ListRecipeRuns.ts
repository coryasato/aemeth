import { RecipeId } from "@aemeth/core";
import { ReadRunsPage } from "#domain/lists";
import { ApiRefused } from "#domain/refusal";
import { RunsTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Clock, Effect } from "effect";

/** How many of a recipe's runs its page marks in its rail. */
const lastRuns = 6;

/** A recipe's newest runs, for the rail of its page, with the moment they were read. */
export class ListRecipeRuns extends Query.Service<ListRecipeRuns>()("recipes/ListRecipeRuns", {
  args: { recipeId: RecipeId },
  success: ReadRunsPage,
  error: ApiRefused,
  staleTime: "5 seconds",
  refetchInterval: "5 seconds",
  tags: [RunsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ recipeId }) =>
        Effect.zipWith(
          api.runs({ recipe: recipeId, limit: lastRuns }),
          Clock.currentTimeMillis,
          (page, at) => ({ ...page, at }),
        );
    }),
  );
}
