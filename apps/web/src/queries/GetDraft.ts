import { Draft, Recipe, RecipeId } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { DraftTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { mayAnswerLater } from "./GetRunEvents";
import { Effect, Schema } from "effect";

/**
 * A draft, and the published version it was made from: what the publish drawer and the change
 * marks compare it with. `null` for a draft of a recipe never published.
 */
const DraftToEdit = Schema.Struct({ draft: Draft, published: Schema.NullOr(Recipe) });
type DraftToEdit = typeof DraftToEdit.Type;

/**
 * A recipe's draft, as the editor opens it, with the version it is based on. It is read once: from then on the draft is the
 * editor's own work, saved against its revision, and reading it again under the editor would
 * start the editor over. It is read again only when asked, by `DraftTag`.
 */
export class GetDraft extends Query.Service<GetDraft>()("recipes/GetDraft", {
  args: { recipeId: RecipeId },
  success: DraftToEdit,
  error: ApiRefused,
  staleTime: "Infinity",
  // Not kept once the editor is left: the next visit reads the draft as the engine holds it.
  idleTimeToLive: 0,
  // A read the engine did not answer is asked again every 2 seconds, as the catalog's is.
  refetchInterval: (result) =>
    result._tag === "Failure" && mayAnswerLater(result.cause) ? "2 seconds" : undefined,
  tags: [DraftTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ recipeId }) =>
        Effect.flatMap(api.draft(recipeId), (draft): Effect.Effect<DraftToEdit, ApiRefused> =>
          draft.basedOn === null
            ? Effect.succeed({ draft, published: null })
            : Effect.map(api.version(recipeId, draft.basedOn), ({ recipe }) => ({
                draft,
                published: recipe,
              })),
        );
    }),
  );
}
