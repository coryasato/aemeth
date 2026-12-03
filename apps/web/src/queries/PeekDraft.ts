import { Draft, RecipeId, Revision } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { RecipesTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Effect } from "effect";

/**
 * A draft as a preview shows it, at the revision the list of recipes says it has. It is not the
 * editor's `GetDraft`, which is read once and kept: a revision saved since is another key here,
 * so the preview's verdict follows the list, and the editor always reads the draft afresh.
 */
export class PeekDraft extends Query.Service<PeekDraft>()("recipes/PeekDraft", {
  args: { recipeId: RecipeId, revision: Revision },
  success: Draft,
  error: ApiRefused,
  staleTime: "5 seconds",
  tags: [RecipesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ recipeId }) => api.draft(recipeId);
    }),
  );
}
