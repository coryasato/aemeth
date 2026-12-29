import type { RunId } from "@aemeth/core";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { App } from "../../App";
import { AppRoute } from "../../routes";
import { fakeEngine } from "../../testing/fakeEngine";
import type { EngineState } from "../../testing/fakeEngine";
import { asRun, pathWhere, playPath, recipeWithBlocks, runIdOf, validOf } from "../../testing/logs";
import { engineWith, runPages } from "../../testing/runPages";
import { now } from "../../testing/runs";

// The app as it ships, at a run's address, against the fake engine: what crosses Components.
// A run's page, its gate, its cancel and its acknowledgment each keep their own Layers.

const runs = runPages(now - 4 * 60_000);

const appAt = (runId: RunId, state: EngineState, search = "") =>
  Layer.mergeAll(
    Router.memory({ routes: AppRoute, url: `/runs/${runId}${search}` }),
    fakeEngine(state),
  ).pipe(Layer.provideMerge(TestHost.layer()));

const props = Effect.map(Router.props(AppRoute), ({ route }) => ({
  route,
  timeZone: "UTC",
  initialTheme: "System" as const,
}));

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });
const gate = HtmlLocator.role("region", { name: "Approval" });
const header = Locator.tag("header");

describe("a run's page, in the app", () => {
  it.effect(
    "opens the inspector's sheet on a phone for what it shows: a step, an event, a resource",
    () => {
      const run = runs.waiting;
      const sheet = Locator.className("inspwrap");
      return Effect.gen(function* () {
        for (const [search, open] of [
          ["", false],
          ["?view=log&event=1", true],
          ["?step=list", true],
          // A resource selected and left behind on another tab is not what the inspector shows.
          ["?view=timeline&resource=input:app", false],
        ] as const) {
          const play = yield* HtmlPlay.make(App, props).pipe(
            Effect.provide(appAt(run.runId, engineWith(run), search)),
          );
          yield* play.expect(sheet).toHaveAttribute("class", open ? "inspwrap open" : "inspwrap");
        }
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer()));
    },
  );

  it.effect("shows beside an open gate the plan of what an approval would start", () => {
    const run = runs.waiting;
    const state = engineWith(run);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      const plan = HtmlLocator.role("list", { name: "What an approval starts" });
      yield* play.expect(plan).toBeAbsent();
      yield* play.click(button("Show plan"));
      yield* play.expect(button("Hide plan")).toHaveAttribute("aria-expanded", "true");
      // Only what comes after the gate, in the order the path does it.
      yield* play.expect(Locator.inside(plan, HtmlLocator.role("listitem"))).toHaveCount(3);
      yield* play
        .expect(Locator.inside(plan, Locator.text("destroy each of approve.approvedStacks")))
        .toExist();
      yield* play.expect(Locator.inside(plan, Locator.text("record the run, in Aemeth"))).toExist();
      yield* play
        .expect(Locator.inside(plan, Locator.text("read app", { exact: false })))
        .toBeAbsent();
      yield* play.click(button("Hide plan"));
      yield* play.expect(plan).toBeAbsent();
      assert.lengthOf(state.posted, 0);
    }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
  });

  it.effect(
    "approves a gate: the answer shows at once, with who approved, and only what was checked is sent",
    () => {
      const run = runs.waiting;
      const state = engineWith(run);
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(gate).toExist();
        // Nothing is checked until the person checks it, and until then Approve is unavailable.
        yield* play.expect(button("Approve")).toBeDisabled();
        yield* play.click(HtmlLocator.role("checkbox", { name: /^stack-14/u }));
        yield* play.click(HtmlLocator.role("checkbox", { name: /^stack-16/u }));
        yield* play.expect(Locator.text("stacks · 2 of 5 checked")).toExist();
        // The timeline counts what is checked, and marks what the answer in focus would start.
        yield* play.expect(Locator.text("2 of 10 checked", { exact: false })).toExist();
        yield* play.focus(button("Approve"));
        yield* play.expect(Locator.text("marked: what approving would start")).toExist();
        yield* play.expect(Locator.text("2 of 5 stacks · would run")).toExist();
        yield* play.expect(Locator.text("0 of 5 orphans, nothing to do · would run")).toExist();
        yield* play.focus(button("Deny"));
        yield* play.expect(Locator.text("marked: what denying would do")).toExist();
        yield* play.expect(Locator.text("would not run")).toExist();
        // The button opens a dialog and commits nothing; the way back has the focus.
        yield* play.click(button("Approve"));
        const dialog = HtmlLocator.role("alertdialog", { name: "Approve 2 items?" });
        yield* play.expect(dialog).toExist();
        yield* play
          .expect(Locator.inside(dialog, Locator.text("You are approving, as cory@example.com:")))
          .toExist();
        assert.lengthOf(state.posted, 0);
        yield* play.click(button("Approve, it cannot be undone"));
        // No clock moved: the Command read the run's log again.
        yield* play.expect(gate).toBeAbsent();
        yield* play.expect(Locator.inside(header, Locator.text("Approved by"))).toExist();
        yield* play.expect(Locator.inside(header, Locator.text("cory@example.com"))).toExist();
        assert.deepStrictEqual(state.posted, [
          {
            path: `/api/runs/${run.runId}/gates/approve/approve`,
            body: {
              outputs: {
                approvedStacks: [
                  { kind: "alchemy.stack", id: "stack-14" },
                  { kind: "alchemy.stack", id: "stack-16" },
                ],
                approvedOrphans: [],
              },
            },
          },
        ]);
        const granted = state.events.get(run.runId)?.at(-1);
        assert.strictEqual(granted?._tag, "ApprovalGranted");
        assert.strictEqual(
          granted?._tag === "ApprovalGranted" ? granted.by : "",
          "cory@example.com",
        );
      }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
    },
  );

  it.effect(
    "pulls the run's panel up over the gate, and keeps Deny and Approve in view when it is raised",
    () => {
      const run = runs.waiting;
      const state = engineWith(run);
      const grip = HtmlLocator.role("separator", { name: "Resize the run's panel" });
      const checkbox = HtmlLocator.role("checkbox", { name: /^stack-14/u });
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(grip).toHaveAttribute("aria-valuenow", "0");
        yield* play.expect(button("Expand")).toHaveAttribute("aria-expanded", "false");
        yield* play.click(checkbox);
        yield* play.click(HtmlLocator.role("checkbox", { name: /^stack-16/u }));
        // The grip moves a stop for each arrow, as a window splitter does.
        yield* play.keydown(grip, "ArrowUp");
        yield* play.expect(grip).toHaveAttribute("aria-valuenow", "50");
        yield* play.expect(Locator.className("pull-half")).toExist();
        // At half the gate is whole: its lists scroll under the panel's edge.
        yield* play.expect(checkbox).toExist();
        yield* play.keydown(grip, "ArrowUp");
        yield* play.expect(grip).toHaveAttribute("aria-valuenow", "100");
        // Raised, the gate is one line: how much is checked, and the two buttons.
        yield* play.expect(checkbox).toBeAbsent();
        yield* play.expect(Locator.inside(gate, Locator.text("2 of 10 checked"))).toExist();
        yield* play.expect(button("Deny")).toExist();
        yield* play.click(button("Collapse"));
        yield* play.expect(grip).toHaveAttribute("aria-valuenow", "0");
        yield* play.expect(checkbox).toExist();
        yield* play.click(button("Expand"));
        yield* play.expect(button("Collapse")).toHaveAttribute("aria-expanded", "true");
        yield* play.keydown(grip, "Home");
        yield* play.expect(grip).toHaveAttribute("aria-valuenow", "0");
        yield* play.keydown(grip, "End");
        yield* play.expect(grip).toHaveAttribute("aria-valuenow", "100");
        // What was checked before the panel was raised is what is approved from the line.
        yield* play.click(button("Approve"));
        yield* play.expect(HtmlLocator.role("alertdialog", { name: "Approve 2 items?" })).toExist();
        yield* play.click(button("Approve, it cannot be undone"));
        yield* play.expect(gate).toBeAbsent();
        assert.lengthOf(state.posted, 1);
        // With no gate open there is nothing to pull over, and the panel is back at rest.
        yield* play.expect(grip).toBeAbsent();
        yield* play.expect(button("Expand")).toBeAbsent();
        yield* play.expect(Locator.className("pull-full")).toBeAbsent();
      }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
    },
  );

  it.effect("denies a gate after asking, and says what the engine refused when it refuses", () => {
    const run = runs.waiting;
    const state = engineWith(run);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      // The panel's button and the dialog's share a name: the one that confirms is the dialog's.
      const asked = HtmlLocator.role("alertdialog", { name: "Deny this approval?" });
      const confirm = Locator.inside(asked, button("Deny"));
      yield* play.click(button("Deny"));
      yield* play.expect(asked).toExist();
      state.refuseWrites = {
        status: 409,
        body: { error: "ApprovalRefused", reason: "AlreadyAnswered", step: "approve" },
      };
      yield* play.click(confirm);
      yield* play
        .expect(
          Locator.text("This gate was already answered, by someone else or with other values."),
        )
        .toExist();
      state.refuseWrites = null;
      yield* play.click(button("Close"));
      yield* play.click(button("Deny"));
      yield* play.click(confirm);
      yield* play.expect(gate).toBeAbsent();
      yield* play.expect(Locator.inside(header, Locator.text("Denied by"))).toExist();
    }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
  });

  it.effect("cancels a run after saying what a cancel does: the request shows at once", () => {
    const run = runs.running;
    const state = engineWith(run);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(button("Cancel run"));
      const dialog = HtmlLocator.role("alertdialog", { name: "Cancel this run?" });
      yield* play
        .expect(Locator.inside(dialog, Locator.text("In Finally, ", { exact: false })))
        .toHaveText("In Finally, destroyTemp and record still run.");
      // The way back is the one the dialog focuses when it opens.
      yield* play.expect(button("Keep running")).toHaveAttribute("autofocus");
      yield* play.click(button("Cancel the run"));
      yield* play.expect(Locator.inside(header, Locator.text("cancel requested"))).toExist();
      // A cancel is asked once: the corner offers no second one.
      yield* play.expect(button("Cancel run")).toBeAbsent();
      assert.deepStrictEqual(state.posted, [
        { path: `/api/runs/${run.runId}/cancel`, body: undefined },
      ]);
    }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
  });

  it.effect(
    'acknowledges a run that needs attention with a note, and the run leaves "Needs you"',
    () => {
      const run = runs.needsAttention;
      const state = engineWith(run);
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(HtmlLocator.role("alert")).toExist();
        yield* play.expect(Locator.text("database-", { exact: false })).toBeAbsent();
        assert.strictEqual(play.root.head().title, "(1) Restore drill · run a77ent · Aemeth");
        yield* play.click(button("Acknowledge"));
        // The run's button and the dialog's share a name: the one that confirms is the dialog's.
        const confirm = Locator.inside(HtmlLocator.role("alertdialog"), button("Acknowledge"));
        // A note is required.
        yield* play.click(confirm);
        yield* play
          .expect(Locator.text("Say what was done: the note is the record of it."))
          .toExist();
        assert.lengthOf(state.posted, 0);
        yield* play.type(
          HtmlLocator.role("textbox", { name: /What was done/u }),
          "Deleted it by hand.",
        );
        yield* play.click(confirm);
        yield* play.expect(button("Acknowledge")).toBeAbsent();
        yield* play.expect(Locator.text('"Deleted it by hand."', { exact: false })).toExist();
        assert.deepStrictEqual(state.posted, [
          { path: `/api/runs/${run.runId}/acknowledge`, body: { note: "Deleted it by hand." } },
        ]);
        assert.strictEqual(play.root.head().title, "Restore drill · run a77ent · Aemeth");
      }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
    },
  );

  it.effect(
    "reads a run that goes on every 2 seconds, asking only for the events it lacks, and stops when it is over",
    () => {
      const valid = validOf("restore-drill");
      const runId = runIdOf("01kb2000000000000000p0ll1n");
      const whole = asRun(
        playPath(
          valid,
          pathWhere(valid, (path) => path.result === "Succeeded"),
        ),
        { runId, startedAt: now - 60_000 },
      );
      const state = engineWith({
        runId,
        events: whole.slice(0, 4),
        recipe: recipeWithBlocks("restore-drill"),
        summary: null,
      });
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(HtmlLocator.role("status")).toHaveText("Running");
        yield* play.expect(Locator.text("step 2 of 6", { exact: false })).toExist();
        state.events.set(runId, whole.slice(0, 6));
        yield* TestClock.adjust("2 seconds");
        yield* play.expect(Locator.text("step 3 of 6", { exact: false })).toExist();
        assert.include(state.asked, `/api/runs/${runId}/events?after=3`);
        state.events.set(runId, whole);
        yield* TestClock.adjust("2 seconds");
        yield* play.expect(HtmlLocator.role("status")).toHaveText("Succeeded");
        const reads = state.asked.filter((path) => path.includes("/events")).length;
        yield* TestClock.adjust("10 seconds");
        // A run that is over is not read again.
        assert.strictEqual(state.asked.filter((path) => path.includes("/events")).length, reads);
      }).pipe(Effect.scoped, Effect.provide(appAt(runId, state)));
    },
  );

  it.effect(
    "selects a step, a tab, an event and a resource in the URL, and the inspector follows",
    () => {
      const run = runs.needsAttention;
      const state = engineWith(run);
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        // With nothing selected the inspector shows the run's last step.
        yield* play.expect(HtmlLocator.role("complementary", { name: "Step record" })).toExist();
        yield* play.click(button(/verify/u));
        const inspector = HtmlLocator.role("complementary", { name: "Step verify" });
        yield* play.expect(Locator.inside(inspector, Locator.text("It broke."))).toExist();
        yield* play.click(HtmlLocator.role("tab", { name: "Events" }));
        yield* play.expect(Locator.inside(inspector, Locator.text("StepFailed"))).toExist();
        yield* play.click(HtmlLocator.role("tab", { name: "Resources" }));
        yield* play.click(button(/^database/u));
        const resource = HtmlLocator.role("complementary", { name: "Resource database" });
        yield* play.expect(Locator.inside(resource, Locator.text("Left open"))).toExist();
        yield* play.click(HtmlLocator.role("tab", { name: "Event log" }));
        yield* play.click(button(/^2/u));
        yield* play.expect(HtmlLocator.role("complementary", { name: "Step export" })).toExist();
      }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
    },
  );

  it.effect("says so when the engine has no such run", () => {
    const state = engineWith(runs.running);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText("There is no run with that id.Go back to the runs.");
    }).pipe(Effect.scoped, Effect.provide(appAt(runIdOf("01kb2000000000000000n0such"), state)));
  });

  it.effect(
    "inspects a step's undo as a row of its own, from the timeline and from the log",
    () => {
      const run = runs.undoing;
      const state = engineWith(run);
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        // The run is at the undo of shift50: that is the row shown with nothing selected.
        yield* play
          .expect(HtmlLocator.role("complementary", { name: "Step undo shift50" }))
          .toExist();
        yield* play.click(button(/^Succeeded\s*shift50/u));
        yield* play.expect(HtmlLocator.role("complementary", { name: "Step shift50" })).toExist();
        yield* play.click(button(/undo shift50/u));
        const undo = HtmlLocator.role("complementary", { name: "Step undo shift50" });
        yield* play
          .expect(Locator.inside(undo, Locator.text("workers.rollBack", { exact: false })))
          .toExist();
        // An undo's event in the log selects the undo, not the step it undoes.
        yield* play.click(HtmlLocator.role("tab", { name: "Event log" }));
        yield* play.click(button(/UndoStarted/u));
        yield* play.expect(undo).toExist();
      }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
    },
  );

  it.effect(
    "keeps the page, and a decision half made, through a read the engine does not answer",
    () => {
      const run = runs.waiting;
      const state = engineWith(run);
      const unavailable = { status: 503, body: { error: "IndexUnavailable" as const } };
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.click(HtmlLocator.role("checkbox", { name: /^stack-14/u }));
        yield* play.click(button("Deny"));
        const dialog = HtmlLocator.role("alertdialog", { name: "Deny this approval?" });
        yield* play.expect(dialog).toExist();
        state.refuse = unavailable;
        yield* TestClock.adjust("2 seconds");
        // The gate, what was checked and the open dialog are all still there.
        yield* play.expect(dialog).toExist();
        yield* play.expect(Locator.text("stacks · 1 of 5 checked")).toExist();
        yield* play
          .expect(Locator.text("What is shown is the run as it was last read.", { exact: false }))
          .toExist();
        state.refuse = null;
        yield* TestClock.adjust("2 seconds");
        yield* play
          .expect(Locator.text("What is shown is the run as it was last read.", { exact: false }))
          .toBeAbsent();
        yield* play.expect(dialog).toExist();
      }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
    },
  );

  it.effect(
    "asks again for a run the engine did not answer for at first, its recipe included",
    () => {
      const run = runs.running;
      const state = engineWith(run, {
        refuse: { status: 503, body: { error: "IndexUnavailable" } },
      });
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(HtmlLocator.role("status")).toBeAbsent();
        state.refuse = null;
        yield* TestClock.adjust("2 seconds");
        yield* play.expect(HtmlLocator.role("status")).toHaveText("Running");
        assert.isAtLeast(state.asked.filter((path) => path.endsWith("/recipe")).length, 2);
      }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
    },
  );

  it.effect("offers the acknowledgment once the index has caught up with the run's log", () => {
    const run = runs.needsAttention;
    const row = run.summary;
    const state = engineWith(run, {
      // The log is final; the index still lists the run as running.
      runs:
        row === null
          ? []
          : [
              {
                runId: row.runId,
                recipe: row.recipe,
                startedAt: row.startedAt,
                startedBy: row.startedBy,
                state: "Running",
              },
            ],
      attention: [],
    });
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play
        .expect(
          Locator.text("Cannot acknowledge yet: the list of runs has not caught up with this run."),
        )
        .toExist();
      yield* play.expect(button("Acknowledge")).toBeAbsent();
      state.runs = row === null ? [] : [row];
      yield* TestClock.adjust("5 seconds");
      yield* play.expect(button("Acknowledge")).toExist();
    }).pipe(Effect.scoped, Effect.provide(appAt(run.runId, state)));
  });
});
