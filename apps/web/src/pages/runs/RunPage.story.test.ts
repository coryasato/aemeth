import { CopyText } from "#components/Copy";
import { Component, Router } from "@effect/ui";
import { Story } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { AppRoute } from "../../routes";
import { stepId } from "../../testing/logs";
import { runPages } from "../../testing/runPages";
import { now } from "../../testing/runs";
import { RunPageMessage, RunPageNoDeps } from "./RunPage";

const run = runPages(now).waiting;
const route = AppRoute.Run({ params: { runId: run.runId }, search: { view: "timeline" } });
const props = { route, timeZone: "UTC", theme: "System" as const };
const me = { actor: "cory@example.com", kind: "Person" as const, own: [] };

/** The page with its queries answered: a run that waits at its gate. */
const loaded = Effect.gen(function* () {
  const s = yield* Story.make(RunPageNoDeps, props);
  s.loaded("events", run.events).loaded("recipe", run.recipe).loaded("me", me);
  return s;
});

/** What the pending `patchSearch` writes to the URL's search. */
const patchOf = (s: {
  readonly pending: ReadonlyArray<{ readonly command: { readonly args: unknown } }>;
}) => {
  const args = s.pending[0]?.command.args;
  return typeof args === "object" && args !== null && "patch" in args ? args.patch : undefined;
};

describe("RunPage", () => {
  it.effect(
    "writes the tab, the step, the event and the resource to the URL, one selection at a time",
    () =>
      Effect.gen(function* () {
        const s = yield* loaded;
        s.send(RunPageMessage.ClickedView({ view: "log" })).expectExact(Router.PatchSearch);
        assert.deepStrictEqual(patchOf(s), { view: "log" });
        s.resolve(Router.PatchSearch, "navigated");
        s.send(RunPageMessage.ClickedStep({ step: stepId("list"), undo: false })).expectExact(
          Router.PatchSearch,
        );
        assert.deepStrictEqual(patchOf(s), {
          step: "list",
          undo: undefined,
          event: undefined,
          resource: undefined,
        });
        s.resolve(Router.PatchSearch, "navigated");
        // A step's undo is a row of its own, and the URL says which of the two is selected.
        s.send(RunPageMessage.ClickedStep({ step: stepId("list"), undo: true })).expectExact(
          Router.PatchSearch,
        );
        assert.deepStrictEqual(patchOf(s), {
          step: "list",
          undo: "1",
          event: undefined,
          resource: undefined,
        });
        s.resolve(Router.PatchSearch, "navigated");
        s.send(RunPageMessage.PickedLogEvent({ seq: 2 })).expectExact(Router.PatchSearch);
        assert.deepStrictEqual(patchOf(s), {
          event: 2,
          step: undefined,
          undo: undefined,
          resource: undefined,
        });
        s.resolve(Router.PatchSearch, "navigated");
        s.send(RunPageMessage.ClickedResource({ key: "input:app" })).expectExact(
          Router.PatchSearch,
        );
        assert.deepStrictEqual(patchOf(s), {
          resource: "input:app",
          step: undefined,
          undo: undefined,
          event: undefined,
        });
        s.resolve(Router.PatchSearch, "navigated");
      }),
  );

  it.effect("holds what is checked on the gate, and lets go of it once the gate is answered", () =>
    Effect.gen(function* () {
      const s = yield* loaded;
      const gate = stepId("approve");
      assert.deepStrictEqual(s.model.checked, { gate: null, keys: [] });
      s.send(
        RunPageMessage.RequestedCheckGate({ gate, keys: ["approvedStacks/0", "approvedStacks/1"] }),
      )
        // Checking what is checked already keeps one of it.
        .send(
          RunPageMessage.RequestedCheckGate({
            gate,
            keys: ["approvedStacks/1", "approvedOrphans/0"],
          }),
        )
        .send(RunPageMessage.RequestedUncheckGate({ gate, keys: ["approvedStacks/0"] }));
      assert.deepStrictEqual(s.model.checked, {
        gate,
        keys: ["approvedStacks/1", "approvedOrphans/0"],
      });
      s.send(RunPageMessage.ConsideredGate({ gate, decision: "Approve" }));
      assert.deepStrictEqual(s.model.considering, { gate, decision: "Approve" });
      // What was checked on one gate is not checked on another.
      const other = stepId("other");
      s.send(RunPageMessage.RequestedCheckGate({ gate: other, keys: ["approvedStacks/4"] }));
      assert.deepStrictEqual(s.model.checked, { gate: other, keys: ["approvedStacks/4"] });
      const answer = run.events.at(-1);
      assert.isDefined(answer);
      if (answer !== undefined) {
        s.send(RunPageMessage.AnsweredGate({ event: answer }));
      }
      assert.deepStrictEqual(s.model.checked, { gate: null, keys: [] });
      assert.isNull(s.model.considering);
    }),
  );

  it.effect(
    "keeps the page's own choices: the inspector's tab until another step is picked, the waits, the clock",
    () =>
      Effect.gen(function* () {
        const s = yield* loaded;
        // A run that goes on reads the clock; one that is over does not.
        assert.deepStrictEqual(s.subscriptions, ["clock"]);
        s.send(RunPageMessage.Ticked({ now })).send(
          RunPageMessage.ClickedInspectorTab({ tab: "Events" }),
        );
        assert.strictEqual(s.model.now, now);
        assert.strictEqual(s.model.tab, "Events");
        s.send(RunPageMessage.UpdatedWaits({ waits: "ToScale" })).send(
          RunPageMessage.ToggledAllItems(),
        );
        assert.strictEqual(s.model.waits, "ToScale");
        assert.isTrue(s.model.allItems);
        s.send(RunPageMessage.ClickedStep({ step: stepId("approve"), undo: true })).resolve(
          Router.PatchSearch,
          "navigated",
        );
        assert.isNull(s.model.tab);
        assert.isFalse(s.model.allItems);
        s.send(RunPageMessage.ClickedCopy({ text: run.runId })).expectExact(CopyText);
        assert.deepStrictEqual(s.pending[0]?.command.args, { text: run.runId });
        s.resolve(CopyText, Component.noop);
      }),
  );

  it.effect(
    "pulls the run's panel over a gate by its grip, one press at a time, and opens another gate at rest",
    () =>
      Effect.gen(function* () {
        const s = yield* loaded;
        const gate = stepId("approve");
        const other = stepId("approveAgain");
        const height = () => (s.model.panel.gate === gate ? s.model.panel.height : "Resting");
        assert.strictEqual(height(), "Resting");
        // A drag follows the pointer that pressed, and snaps when that pointer lets go.
        s.send(RunPageMessage.PressedGrip({ gate, pointerId: 1, y: 600 }));
        s.send(RunPageMessage.MovedGrip({ pointerId: 1, y: 520 }));
        s.send(RunPageMessage.MovedGrip({ pointerId: 2, y: 100 }));
        assert.deepStrictEqual(s.model.grip, {
          _tag: "Held",
          gate,
          pointerId: 1,
          y: 600,
          at: 520,
          from: null,
        });
        // Another pointer's release is not this press's.
        s.send(RunPageMessage.ReleasedGrip({ pointerId: 2, y: 100 }));
        assert.strictEqual(height(), "Resting");
        s.send(RunPageMessage.ReleasedGrip({ pointerId: 1, y: 520 }));
        assert.strictEqual(height(), "Half");
        assert.deepStrictEqual(s.model.grip, { _tag: "Free" });
        // A release with nothing held moves nothing.
        s.send(RunPageMessage.ReleasedGrip({ pointerId: 1, y: 0 }));
        assert.strictEqual(height(), "Half");
        // A press that hardly moves is no drag.
        s.send(RunPageMessage.PressedGrip({ gate, pointerId: 1, y: 300 }));
        s.send(RunPageMessage.ReleasedGrip({ pointerId: 1, y: 310 }));
        assert.strictEqual(height(), "Half");
        // A press the browser cancels moves nothing, wherever it says the pointer was.
        s.send(RunPageMessage.PressedGrip({ gate, pointerId: 1, y: 600 }));
        s.send(RunPageMessage.CancelledGrip({ pointerId: 1 }));
        assert.deepStrictEqual(s.model.grip, { _tag: "Free" });
        assert.strictEqual(height(), "Half");
        s.send(RunPageMessage.PressedGripKey({ gate, key: "ArrowUp" }));
        assert.strictEqual(height(), "Full");
        s.send(RunPageMessage.ClickedPanelToggle({ gate }));
        assert.strictEqual(height(), "Resting");
        s.send(RunPageMessage.ClickedPanelToggle({ gate }));
        assert.strictEqual(height(), "Full");
        // However this gate closes, another one is pulled from rest.
        s.send(RunPageMessage.PressedGripKey({ gate: other, key: "ArrowUp" }));
        assert.deepStrictEqual(s.model.panel, { gate: other, height: "Half" });
        // An answer lowers the panel and lets go of a press the gate's close cut short.
        s.send(RunPageMessage.PressedGrip({ gate: other, pointerId: 3, y: 400 }));
        const answer = run.events.at(-1);
        assert.isDefined(answer);
        s.send(RunPageMessage.AnsweredGate({ event: answer }));
        assert.deepStrictEqual(s.model.panel, { gate: null, height: "Resting" });
        assert.deepStrictEqual(s.model.grip, { _tag: "Free" });
      }),
  );

  it.effect(
    "once the page is measured, follows the pointer between the stops and snaps to the nearest",
    () =>
      Effect.gen(function* () {
        const s = yield* loaded;
        const gate = stepId("approve");
        const measure = (panelTop: number) =>
          s.send(
            RunPageMessage.MeasuredPanel({
              gate,
              pageTop: 0,
              pageWidth: 1440,
              pageBottom: 900,
              gateTop: 150,
              panelTop,
            }),
          );
        const height = () => (s.model.panel.gate === gate ? s.model.panel.height : "Resting");
        measure(600);
        // Pressed on the grip at rest: the panel's top is where it was measured.
        s.send(RunPageMessage.PressedGrip({ gate, pointerId: 1, y: 610 }));
        assert.deepInclude(s.model.grip, { from: 600 });
        // While held, what the browser measures is the drag's, not a stop's.
        measure(420);
        assert.strictEqual(s.model.measured?.geometry.tops.Resting, 600);
        // Let go 310 pixels up, the top is at 290: nearer raised (216) than half (405).
        s.send(RunPageMessage.ReleasedGrip({ pointerId: 1, y: 300 }));
        assert.strictEqual(height(), "Full");
        // It slides to the stop, and what is measured on the way is no stop's.
        assert.deepStrictEqual(s.model.grip, { _tag: "Settling", gate, top: 216 });
        assert.deepStrictEqual(s.subscriptions.includes("settle"), true);
        measure(260);
        assert.strictEqual(s.model.measured?.geometry.tops.Full, null);
        s.send(RunPageMessage.SettledGrip());
        assert.deepStrictEqual(s.model.grip, { _tag: "Free" });
        measure(214);
        assert.strictEqual(s.model.measured?.geometry.tops.Full, 214);
        // Dragged far below the bottom, it goes no lower than at rest.
        s.send(RunPageMessage.PressedGrip({ gate, pointerId: 1, y: 220 }));
        s.send(RunPageMessage.ReleasedGrip({ pointerId: 1, y: 2000 }));
        assert.strictEqual(height(), "Resting");
        s.send(RunPageMessage.SettledGrip());
        // A window of another size has its stops measured again.
        s.send(
          RunPageMessage.MeasuredPanel({
            gate,
            pageTop: 0,
            pageWidth: 1440,
            pageBottom: 700,
            gateTop: 150,
            panelTop: 450,
          }),
        );
        assert.deepStrictEqual(s.model.measured?.geometry.tops, {
          Resting: 450,
          Half: null,
          Full: null,
        });
      }),
  );

  it.effect("stops reading the clock once the run is over", () =>
    Effect.gen(function* () {
      const over = runPages(now).succeeded;
      const s = yield* Story.make(RunPageNoDeps, {
        ...props,
        route: AppRoute.Run({ params: { runId: over.runId }, search: { view: "timeline" } }),
      });
      s.loaded("events", over.events).loaded("recipe", over.recipe).loaded("me", me);
      // Once, for "Today" and "Yesterday": no clock runs for a run that is over.
      assert.deepStrictEqual(s.subscriptions, ["moment"]);
    }),
  );
});
