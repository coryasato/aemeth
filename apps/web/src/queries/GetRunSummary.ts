import { RunId, RunSummary } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { RunsTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { mayAnswerLater } from "./GetRunEvents";
import { Effect, Schema } from "effect";

/**
 * A run's row in the index: what its log does not hold, which is whether a run that needs
 * attention was acknowledged, by whom and with what note (design decision 22). `null` if the
 * index has no such run. Read again when a Command changes a run, and every 5 seconds until the
 * row says the run needs attention: the index is written after the log, and may be away.
 */
export class GetRunSummary extends Query.Service<GetRunSummary>()("runs/GetRunSummary", {
  args: { runId: RunId },
  success: Schema.NullOr(RunSummary),
  error: ApiRefused,
  staleTime: 0,
  refetchInterval: (result) =>
    result._tag === "Success"
      ? result.value?.state === "NeedsAttention"
        ? undefined
        : "5 seconds"
      : result._tag === "Failure" && !mayAnswerLater(result.cause)
        ? undefined
        : "5 seconds",
  tags: [RunsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ runId }) => api.run(runId);
    }),
  );
}
