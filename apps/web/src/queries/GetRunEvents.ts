import { replay, RunEvent, RunId } from "@aemeth/core";
import { ApiRefused, refusalOf } from "#domain/refusal";
import { RunsTag } from "#domain/tags";
import { Api } from "#services/Api";
import { Query } from "@effect/ui";
import { Effect, Result, Schema } from "effect";
import type { Cause } from "effect";
import type { AsyncResult } from "effect/reactivity";

/** The refusals a later read may not repeat: no answer, or the index away for a moment. */
const retried = new Set(["Unreachable", "IndexUnavailable"]);

/** Whether a failed read is worth asking again: the engine may answer next time. */
export const mayAnswerLater = (cause: Cause.Cause<ApiRefused>): boolean =>
  retried.has(refusalOf(cause).error);

const final = new Set(["Succeeded", "Failed", "Cancelled", "NeedsAttention"]);

/** Whether a log is over: final, or one that does not replay, which no poll will mend. */
const isOver = (events: ReadonlyArray<RunEvent>): boolean =>
  Result.match(replay(events), {
    onFailure: () => true,
    onSuccess: (state) => final.has(state._tag),
  });

/**
 * Whether a run's log is read again: while the run goes on, or while the engine may answer next
 * time. A log that is over, or a refusal no second read changes (no such run, a request it cannot
 * read), is final.
 */
export const pollsAgain = (
  result: AsyncResult.AsyncResult<ReadonlyArray<RunEvent>, ApiRefused>,
): boolean =>
  result._tag === "Success"
    ? !isOver(result.value)
    : result._tag === "Failure"
      ? mayAnswerLater(result.cause)
      : true;

/** A run's log. Read every 2 seconds until it is over, then once (decision 0013). */
export class GetRunEvents extends Query.Service<GetRunEvents>()("runs/GetRunEvents", {
  args: { runId: RunId },
  success: Schema.Array(RunEvent),
  error: ApiRefused,
  staleTime: 0,
  refetchInterval: (result) => (pollsAgain(result) ? "2 seconds" : undefined),
  tags: [RunsTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api;
      return ({ runId }) => api.events(runId);
    }),
  );
}
