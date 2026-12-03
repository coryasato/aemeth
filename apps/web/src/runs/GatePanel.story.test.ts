import { approvalWords, denialWords } from "#domain/consequences";
import { checkKey, gateListsOf } from "#domain/gate";
import { timelineOf } from "#domain/timeline";
import { Story } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { stepId, validOf } from "../testing/logs";
import { runPages } from "../testing/runPages";
import { now } from "../testing/runs";
import {
  ApproveGate,
  DenyGate,
  GatePanelEvents,
  GatePanelMessage,
  GatePanelNoDeps,
} from "./GatePanel";

// The gate of an Environment cleanup run that waits, as the page gives it to the panel: the
// lists from the run's log, and what each answer would do from the timeline that previews it.
const run = runPages(now).waiting;
const valid = validOf("environment-cleanup");
const step = stepId("approve");
const lists = gateListsOf(valid, run.events, step);
const preview = (answer: "Approved" | "Denied") =>
  Result.getOrThrow(timelineOf(valid, run.events, { _tag: "Answer", gate: step, answer }));
const propsWith = (checked: ReadonlyArray<string>) => ({
  runId: run.runId,
  step,
  title: "Approve exactly what will be destroyed",
  waited: "3 min 38 s",
  lists,
  checked,
  ifApproved: approvalWords(valid, preview("Approved"), step, lists, checked),
  ifDenied: denialWords(preview("Denied")),
  plan: [],
  marks: "Shown" as const,
  me: "cory@example.com",
  layout: "Whole" as const,
});
const first = lists[0];
const stacks = first === undefined ? [] : first.items.map((item) => checkKey(first, item));
const granted = run.events.at(-1);
const answer =
  granted === undefined ? [] : [GatePanelMessage.SucceededAnswerGate({ event: granted })];
const refused = GatePanelMessage.FailedAnswerGate({
  refusal: { error: "ApprovalRefused", reason: "AlreadyAnswered", step },
});

describe("GatePanel", () => {
  it.effect(
    "asks before it sends, and sends exactly the values checked, drawn from what was shown",
    () =>
      Effect.gen(function* () {
        const checked = [stacks[0] ?? "", stacks[2] ?? ""];
        const s = yield* Story.make(GatePanelNoDeps, propsWith(checked));
        s.send(GatePanelMessage.ClickedApprove());
        assert.deepStrictEqual(s.model.stage, { _tag: "Confirming", decision: "Approve" });
        assert.lengthOf(s.pending, 0);
        s.send(GatePanelMessage.ClickedConfirm()).expectExact(ApproveGate);
        assert.deepStrictEqual(s.pending[0]?.command.args, {
          runId: run.runId,
          step,
          outputs: {
            approvedStacks: [first?.items[0]?.value, first?.items[2]?.value],
            approvedOrphans: [],
          },
        });
        assert.strictEqual(s.model.stage._tag, "Submitting");
        // A second press while the answer is in flight sends nothing.
        s.keepPending(ApproveGate).send(GatePanelMessage.ClickedConfirm());
        assert.lengthOf(s.pending, 1);
        if (granted !== undefined) {
          s.resolve(ApproveGate, GatePanelMessage.SucceededAnswerGate({ event: granted })).emitted(
            GatePanelEvents.Answered({ event: granted }),
          );
        }
        assert.strictEqual(s.model.stage._tag, "Choosing");
      }),
  );

  it.effect(
    "will not approve while nothing is checked, and a denial is still asked for (design decision 84)",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(GatePanelNoDeps, propsWith([]));
        s.send(GatePanelMessage.ClickedApprove()).send(GatePanelMessage.ClickedConfirm());
        assert.deepStrictEqual(s.model.stage, { _tag: "Choosing" });
        assert.lengthOf(s.pending, 0);
        s.send(GatePanelMessage.ClickedDeny());
        assert.deepStrictEqual(s.model.stage, { _tag: "Confirming", decision: "Deny" });
        s.send(GatePanelMessage.ClickedConfirm()).expectExact(DenyGate);
        s.resolve(DenyGate, refused);
        assert.deepStrictEqual(s.model.stage, {
          _tag: "Refused",
          refusal: { error: "ApprovalRefused", reason: "AlreadyAnswered", step },
        });
        s.send(GatePanelMessage.RequestedCloseConfirm());
        assert.strictEqual(s.model.stage._tag, "Choosing");
      }),
  );

  it.effect("asks the page to check and uncheck, and holds no copy of what is checked", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(GatePanelNoDeps, propsWith([]));
      s.send(GatePanelMessage.ToggledItem({ key: stacks[1] ?? "", checked: true })).emitted(
        GatePanelEvents.RequestedCheck({ keys: [stacks[1] ?? ""] }),
      );
      s.send(GatePanelMessage.ClickedCheckAll({ output: "approvedStacks" })).emitted(
        GatePanelEvents.RequestedCheck({ keys: stacks }),
      );
      s.send(GatePanelMessage.ClickedCheckNone({ output: "approvedStacks" })).emitted(
        GatePanelEvents.RequestedUncheck({ keys: stacks }),
      );
      s.send(GatePanelMessage.ConsideredDeny()).emitted(
        GatePanelEvents.Considered({ decision: "Deny" }),
      );
      s.send(GatePanelMessage.LeftAnswers()).emitted(
        GatePanelEvents.Considered({ decision: null }),
      );
      // While a decision is being confirmed, what is checked does not move under it.
      s.send(GatePanelMessage.ClickedDeny()).send(
        GatePanelMessage.ToggledItem({ key: stacks[0] ?? "", checked: true }),
      );
      s.send(GatePanelMessage.ClickedConfirm()).expectExact(DenyGate);
      s.resolve(DenyGate, refused);
    }),
  );

  it("every order of its Messages and of both results of each Command: a decision is in flight exactly while the panel says so", () => {
    for (const checked of [[], stacks.slice(0, 2)]) {
      const { closed, states } = Story.explore(GatePanelNoDeps, propsWith(checked), {
        messages: [
          GatePanelMessage.ClickedApprove(),
          GatePanelMessage.ClickedDeny(),
          GatePanelMessage.RequestedCloseConfirm(),
          GatePanelMessage.ClickedConfirm(),
          GatePanelMessage.ToggledItem({ key: stacks[0] ?? "", checked: true }),
          GatePanelMessage.ClickedCheckAll({ output: "approvedStacks" }),
          GatePanelMessage.ConsideredApprove(),
        ],
        commands: [
          [ApproveGate, { success: () => [...answer, refused] }],
          [DenyGate, { success: () => [...answer, refused] }],
        ],
        // Never two at once, and never one the panel does not show as being sent.
        invariant: (story) =>
          story.pending.length === (story.model.stage._tag === "Submitting" ? 1 : 0),
        depth: 8,
      });
      // The search closed: the rule holds for a story of any length.
      assert.isTrue(closed);
      // Choosing, refused, and confirming and sending each answer; with nothing checked, only a
      // denial can be asked for.
      assert.strictEqual(states, checked.length === 0 ? 4 : 6);
    }
  });
});
