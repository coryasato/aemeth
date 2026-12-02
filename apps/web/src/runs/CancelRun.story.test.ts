import { cancelWords } from "#domain/consequences";
import { timelineOf } from "#domain/timeline";
import { Story } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { validOf } from "../testing/logs";
import { runPages } from "../testing/runPages";
import { now } from "../testing/runs";
import {
  AcknowledgeRunEvents,
  AcknowledgeRunMessage,
  AcknowledgeRunNoDeps,
  WriteAcknowledgment,
} from "./AcknowledgeRun";
import { CancelRunEvents, CancelRunMessage, CancelRunNoDeps, RequestCancel } from "./CancelRun";

const run = runPages(now).running;
const props = {
  runId: run.runId,
  lines: cancelWords(
    Result.getOrThrow(timelineOf(validOf("restore-drill"), run.events, { _tag: "Cancel" })),
  ),
  atGate: false,
};
const recorded = run.events.at(-1);
const refused = CancelRunMessage.FailedRequestCancel({
  refusal: {
    error: "EventRejected",
    rejected: {
      _tag: "EventRejected",
      reason: "CancellationPending",
      state: "Running",
      event: "CancellationRequested",
      seq: 5,
    },
  },
});

describe("CancelRun", () => {
  it.effect(
    "asks before it sends, sends once, and tells the page when the cancel is recorded",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(CancelRunNoDeps, props);
        s.send(CancelRunMessage.ClickedConfirm());
        assert.lengthOf(s.pending, 0);
        s.send(CancelRunMessage.ClickedCancel())
          .send(CancelRunMessage.ClickedConfirm())
          .expectExact(RequestCancel);
        assert.deepStrictEqual(s.pending[0]?.command.args, { runId: run.runId });
        s.keepPending(RequestCancel).send(CancelRunMessage.ClickedConfirm());
        assert.lengthOf(s.pending, 1);
        if (recorded !== undefined) {
          s.resolve(
            RequestCancel,
            CancelRunMessage.SucceededRequestCancel({ event: recorded }),
          ).emitted(CancelRunEvents.Requested({ event: recorded }));
        }
        assert.strictEqual(s.model.stage._tag, "Idle");
      }),
  );

  it.effect("shows a refusal until it is closed", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(CancelRunNoDeps, props);
      s.send(CancelRunMessage.ClickedCancel())
        .send(CancelRunMessage.ClickedConfirm())
        .resolve(RequestCancel, refused);
      assert.strictEqual(s.model.stage._tag, "Refused");
      s.send(CancelRunMessage.RequestedCloseConfirm());
      assert.strictEqual(s.model.stage._tag, "Idle");
    }),
  );

  it("every order of its Messages and of both results: a cancel is in flight exactly while it says so", () => {
    const { closed, states } = Story.explore(CancelRunNoDeps, props, {
      messages: [
        CancelRunMessage.ClickedCancel(),
        CancelRunMessage.RequestedCloseConfirm(),
        CancelRunMessage.ClickedConfirm(),
      ],
      commands: [
        [
          RequestCancel,
          {
            success: () => [
              ...(recorded === undefined
                ? []
                : [CancelRunMessage.SucceededRequestCancel({ event: recorded })]),
              refused,
            ],
          },
        ],
      ],
      invariant: (story) =>
        story.pending.length === (story.model.stage._tag === "Submitting" ? 1 : 0),
      depth: 8,
    });
    assert.isTrue(closed);
    assert.strictEqual(states, 4);
  });
});

describe("AcknowledgeRun", () => {
  const acknowledged = { by: "cory@example.com", at: now, note: "Deleted the database by hand." };

  it.effect("does not send a blank note, and sends the note once it says something", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(AcknowledgeRunNoDeps, { runId: run.runId });
      s.send(AcknowledgeRunMessage.ClickedAcknowledge())
        .send(AcknowledgeRunMessage.UpdatedNote({ note: "   " }))
        .send(AcknowledgeRunMessage.ClickedConfirm());
      assert.lengthOf(s.pending, 0);
      assert.isTrue(s.model.tried);
      s.send(AcknowledgeRunMessage.UpdatedNote({ note: acknowledged.note }))
        .send(AcknowledgeRunMessage.ClickedConfirm())
        .expectExact(WriteAcknowledgment);
      assert.deepStrictEqual(s.pending[0]?.command.args, {
        runId: run.runId,
        note: acknowledged.note,
      });
      s.resolve(
        WriteAcknowledgment,
        AcknowledgeRunMessage.SucceededWriteAcknowledgment({ acknowledged }),
      ).emitted(AcknowledgeRunEvents.Acknowledged({ acknowledged }));
      assert.strictEqual(s.model.note, "");
    }),
  );

  it("every order of its Messages and of both results: one acknowledgment is in flight at most, and only while it says so", () => {
    const { closed } = Story.explore(
      AcknowledgeRunNoDeps,
      { runId: run.runId },
      {
        messages: [
          AcknowledgeRunMessage.ClickedAcknowledge(),
          AcknowledgeRunMessage.UpdatedNote({ note: acknowledged.note }),
          AcknowledgeRunMessage.RequestedCloseConfirm(),
          AcknowledgeRunMessage.ClickedConfirm(),
        ],
        commands: [
          [
            WriteAcknowledgment,
            {
              success: () => [
                AcknowledgeRunMessage.SucceededWriteAcknowledgment({ acknowledged }),
                AcknowledgeRunMessage.FailedWriteAcknowledgment({
                  refusal: { error: "AcknowledgmentRefused", reason: "NotNeedsAttention" },
                }),
              ],
            },
          ],
        ],
        invariant: (story) =>
          story.pending.length === (story.model.stage._tag === "Submitting" ? 1 : 0) &&
          story.pending.every((pending) => /\S/u.test(JSON.stringify(pending.command.args))),
        depth: 8,
      },
    );
    assert.isTrue(closed);
  });
});
