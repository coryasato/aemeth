import { Router } from "@effect/ui";
import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { App } from "./App";
import { AppRoute } from "./routes";
import { fakeAppState } from "./testing/fakeApp";
import { fakeEngine } from "./testing/fakeEngine";
import type { EngineState } from "./testing/fakeEngine";
import { now } from "./testing/runs";

// The whole app in the fake mode (`bun run dev:fake`, M3 Part G0): the engine the entry module
// takes in that mode, holding every run and recipe the workbench draws, at three addresses.

const appAt = (url: string, state: EngineState) =>
  Layer.mergeAll(Router.memory({ routes: AppRoute, url }), fakeEngine(state)).pipe(
    Layer.provideMerge(TestHost.layer()),
  );

const props = Effect.map(Router.props(AppRoute), ({ route }) => ({
  route,
  timeZone: "UTC",
  initialTheme: "System" as const,
}));

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });
const link = (name: string | RegExp) => HtmlLocator.role("link", { name });
const waiting = "01kb2000000000000000wa1t01";

describe("the app against the fake engine", () => {
  it("holds a log and a recipe for every run it lists, in every state, over more than a page", () => {
    const state = fakeAppState(now);
    assert.isAbove(state.runs.length, 50);
    for (const run of state.runs) {
      assert.isTrue(state.events.has(run.runId), run.runId);
      assert.isTrue(state.runRecipes.has(run.runId), run.runId);
    }
    assert.sameMembers(
      [...new Set(state.runs.map((run) => run.state))],
      ["Running", "WaitingForApproval", "Succeeded", "Failed", "Cancelled", "NeedsAttention"],
    );
    assert.deepStrictEqual(
      state.attention.map((run) => run.runId.slice(-6)),
      ["wa1t01", "a77ent"],
    );
    assert.lengthOf(state.recipes, 7);
  });

  it.effect("mounts at `/`: the run list, with the runs that need someone counted", () => {
    const state = fakeAppState(now);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(link(/wa1t01/u)).toExist();
      yield* play.expect(link(/^Needs you/u)).toExist();
      assert.strictEqual(play.root.head().title, "(2) Runs · Aemeth");
    }).pipe(Effect.scoped, Effect.provide(appAt("/", state)));
  });

  it.effect(
    "mounts at a waiting run's page, and an approval changes only the fake engine's memory",
    () => {
      const state = fakeAppState(now);
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        const gate = HtmlLocator.role("region", { name: "Approval" });
        yield* play.expect(gate).toExist();
        yield* play.click(HtmlLocator.role("checkbox", { name: /^stack-14/u }));
        yield* play.click(button("Approve"));
        yield* play.click(button("Approve, it cannot be undone"));
        yield* play.expect(gate).toBeAbsent();
        assert.strictEqual(state.events.get(waiting)?.at(-1)?._tag, "ApprovalGranted");
      }).pipe(Effect.scoped, Effect.provide(appAt(`/runs/${waiting}`, state)));
    },
  );

  it.effect("mounts at the recipes: the seven files and six drafts, three ready to run", () => {
    const state = fakeAppState(now);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      // The seven files, four of them with a draft, and six recipes that are only a draft.
      yield* play.expect(Locator.text("13 recipes · 10 with a draft")).toExist();
      const ready = HtmlLocator.role("region", { name: "Ready to run" });
      yield* play.expect(Locator.inside(ready, link(/^Start a run of/u))).toHaveCount(3);
    }).pipe(Effect.scoped, Effect.provide(appAt("/recipes", state)));
  });

  it.effect(
    "marks the drill of staging's index as Aemeth's own, as production's engine would",
    () => {
      const state = fakeAppState(now);
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(Locator.text("Aemeth · staging")).toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(appAt("/runs/01kb2000000000000000own0st?view=resources", state)),
      );
    },
  );
});
