import { CountsResponse, RecipeId } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { RunsTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Effect, Schema } from "effect";

/** How many runs are in each state the index holds, for the list's filters (design decision 59). */
export class CountRuns extends Query.Service<CountRuns>()("runs/CountRuns", {
  args: { recipe: Schema.optional(RecipeId) },
  success: CountsResponse,
  error: ApiRefused,
  staleTime: 0,
  refetchInterval: "5 seconds",
  tags: [RunsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return (args) => api.counts(args);
    }),
  );
}
