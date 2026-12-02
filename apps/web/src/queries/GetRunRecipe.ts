import { RecipeWithBlocks, RunId } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { mayAnswerLater } from "./GetRunEvents";
import { Effect } from "effect";

/**
 * The recipe document a run started with, and the declarations of its blocks. A run's recipe
 * never changes, so once read it is never read again; a read the engine did not answer is asked
 * again every 2 seconds, as the run's log is.
 */
export class GetRunRecipe extends Query.Service<GetRunRecipe>()("runs/GetRunRecipe", {
  args: { runId: RunId },
  success: RecipeWithBlocks,
  error: ApiRefused,
  staleTime: "Infinity",
  refetchInterval: (result) =>
    result._tag === "Failure" && mayAnswerLater(result.cause) ? "2 seconds" : undefined,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ runId }) => api.runRecipe(runId);
    }),
  );
}
