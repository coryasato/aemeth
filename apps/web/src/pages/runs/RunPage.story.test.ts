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
