import { Draft, RecipeId } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { DraftTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { mayAnswerLater } from "./GetRunEvents";
import { Effect } from "effect";

/**
 * A recipe's draft, as the editor opens it. It is read once: from then on the draft is the
 * editor's own work, saved against its revision, and reading it again under the editor would
 * start the editor over. It is read again only when asked, by `DraftTag`.
 */
export class GetDraft extends Query.Service<GetDraft>()("recipes/GetDraft", {
  args: { recipeId: RecipeId },
  success: Draft,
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
      return ({ recipeId }) => api.draft(recipeId);
    }),
  );
}
