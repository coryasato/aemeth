import { Refusal } from "@aemeth/core";
import { describe, expect, it } from "@effect/vitest";
import { Schema } from "effect";
import {
  acknowledgmentRefused,
  afterBadge,
  approvalRefused,
  filterLabel,
  refusal,
  rejection,
  runRefused,
  stateLabel,
  trackBadge,
  wordsOf,
} from "./wording";

// That every literal has words is the type check's (decision 0013). This holds the words
// themselves to what a person reads: a sentence and a next move, never blank.
describe("wording", () => {
  const sentences = [
    ...Object.values(rejection).flatMap(({ says, next }) => [says, next]),
    ...Object.values(refusal).flatMap(({ says, next }) => [says, next]),
    ...Object.values(approvalRefused),
    ...Object.values(runRefused),
    ...Object.values(acknowledgmentRefused),
  ];

  it("says every refusal and rejection as a sentence", () => {
    for (const sentence of sentences) {
      expect(sentence).toMatch(/^[A-Z].*[.]$/u);
    }
  });

  it("labels every state and filter, and badges every track but the normal one", () => {
    for (const label of [
      ...Object.values(stateLabel),
      ...Object.values(filterLabel),
      ...Object.values(afterBadge),
    ]) {
      expect(label.trim()).not.toBe("");
    }
    expect(Object.entries(trackBadge).filter(([, badge]) => badge === null)).toEqual([
      ["Normal", null],
    ]);
  });

  it("words a refusal by its reason where it has one", () => {
    expect(wordsOf({ error: "Unreachable" })).toEqual(refusal.Unreachable);
    expect(
      wordsOf(
        Schema.decodeSync(Refusal)({
          error: "EventRejected",
          rejected: {
            _tag: "EventRejected",
            reason: "GateWaiting",
            state: "WaitingForApproval",
            event: "StepStarted",
            seq: 4,
          },
        }),
      ).says,
    ).toBe(rejection.GateWaiting.says);
    expect(
      wordsOf({ error: "ApprovalRefused", reason: "NotAmongShown", step: "approve" }).says,
    ).toBe(approvalRefused.NotAmongShown);
    expect(wordsOf({ error: "RunRefused", reason: "InputsInvalid", detail: "{}" }).says).toBe(
      `${refusal.RunRefused.says} ${runRefused.InputsInvalid}`,
    );
  });
});
