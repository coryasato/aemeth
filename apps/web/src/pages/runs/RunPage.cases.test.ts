import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { now } from "../../testing/runs";
import { runPageCases } from "./RunPage.cases";

const cases = runPageCases(now, "UTC");

const need = <A>(found: A | undefined): A => {
  if (found === undefined) {
    throw new Error("No such case");
  }
  return found;
};

const status = HtmlLocator.role("status");
const says = (text: string) => Locator.inside(Locator.tag("header"), Locator.text(text));

// A run's page in each of the nine states of a run (M3 check E1): each case mounts against the
// fake engine, computes its timeline with core's functions, and says its state.
describe("a run's page, in each state", () => {
  const each: ReadonlyArray<
    readonly [keyof typeof cases, state: string, line: RegExp, corner: string | null]
  > = [
    ["notStarted", "Not started", /^The run has not started\.$/u, null],
    ["running", "Running", /^Running restore, step 3 of 6\. Nothing to do\.$/u, "Cancel run"],
    ["waitingForApproval", "Waiting for approval", /^Waiting at approve for /u, "Cancel run"],
    ["undoing", "Undoing", /Undoing what succeeded, in reverse order: 0 of 2 done\.$/u, null],
    [
      "finishing",
      "Finishing",
      /^The main path succeeded\. Running the steps that always run/u,
      null,
    ],
    ["succeeded", "Succeeded", /^Done in /u, null],
    ["failed", "Failed", /^verify failed: Broke\./u, null],
    ["canceled", "Canceled", /^Canceled by cory@example\.com\./u, null],
    ["needsAttention", "Needs attention", /cleanup failed: destroyTemp/u, "Acknowledge"],
  ];
  for (const [name, state, line, corner] of each) {
    it.effect(`${String(name)}: says "${state}", its line, and what the corner offers`, () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.fromCase(need(cases[name]));
        yield* play.expect(status).toHaveText(state);
        yield* play
          .expect(Locator.inside(Locator.tag("header"), Locator.tag("p")))
          .toHaveText(line);
        for (const button of ["Cancel run", "Acknowledge"]) {
          const found = play.expect(HtmlLocator.role("button", { name: button }));
          yield* button === corner ? found.toExist() : found.toBeAbsent();
        }
        // Every state has the three tabs and an inspector.
        yield* play
          .expect(HtmlLocator.role("tab", { name: "Timeline" }))
          .toHaveAttribute("aria-selected", "true");
        yield* play.expect(HtmlLocator.role("complementary")).toExist();
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
    );
  }

  it.effect("the other cases mount and show what they are named for", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const taken = yield* HtmlPlay.fromCase(need(cases.acknowledged));
      yield* taken.expect(says("acknowledged")).toExist();
      yield* taken
        .expect(Locator.text("Deleted the database by hand.", { exact: false }))
        .toExist();
      yield* taken.expect(HtmlLocator.role("button", { name: "Acknowledge" })).toBeAbsent();
      const items = yield* HtmlPlay.fromCase(need(cases.overManyItems));
      yield* items.expect(Locator.text("1 of 5")).toExist();
      yield* items.expect(Locator.text("1 not started", { exact: false })).toExist();
      const handling = yield* HtmlPlay.fromCase(need(cases.handlingAFailure));
      yield* handling.expect(says("handling a failure")).toExist();
      yield* handling.expect(HtmlLocator.role("button", { name: "Cancel run" })).toBeAbsent();
      const skipped = yield* HtmlPlay.fromCase(need(cases.failedUndoSkipped));
      yield* skipped.expect(says("undo skipped by the recipe")).toExist();
      const log = yield* HtmlPlay.fromCase(need(cases.asItsEventLog));
      yield* log.expect(Locator.text("RunSucceeded")).toExist();
      const resources = yield* HtmlPlay.fromCase(need(cases.byItsResources));
      yield* resources.expect(Locator.text("may still exist")).toExist();
      yield* resources.expect(Locator.text("Aemeth · staging", { exact: false })).toBeAbsent();
      // The drill of staging's index, run by production: its inputs carry the mark.
      const own = yield* HtmlPlay.fromCase(need(cases.ofAemethsOwn));
      yield* own
        .expect(Locator.inside(Locator.className("reshead"), Locator.text("Aemeth · staging")))
        .toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
  );
});
