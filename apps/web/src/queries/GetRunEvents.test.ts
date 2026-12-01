import type { RunEvent } from "@aemeth/core";
import { ApiRefused } from "#domain/refusal";
import { assert, describe, it } from "@effect/vitest";
import { Cause } from "effect";
import { AsyncResult } from "effect/reactivity";
import { failedLog } from "../testing/runs";
import { pollsAgain } from "./GetRunEvents";

const refused = (error: "RunNotFound" | "BadRequest" | "IndexUnavailable" | "Unreachable") =>
  AsyncResult.failure<ReadonlyArray<RunEvent>, ApiRefused>(
    Cause.fail(
      new ApiRefused({ refusal: error === "RunNotFound" ? { error, runId: "x" } : { error } }),
    ),
  );

describe("pollsAgain", () => {
  it("reads a run's log again until it is over", () => {
    assert.isTrue(pollsAgain(AsyncResult.success(failedLog.slice(0, 4))));
    assert.isFalse(pollsAgain(AsyncResult.success(failedLog)));
  });

  it("stops on a refusal no second read changes, and goes on while the engine may answer", () => {
    assert.isFalse(pollsAgain(refused("RunNotFound")));
    assert.isFalse(pollsAgain(refused("BadRequest")));
    assert.isTrue(pollsAgain(refused("IndexUnavailable")));
    assert.isTrue(pollsAgain(refused("Unreachable")));
  });
});
