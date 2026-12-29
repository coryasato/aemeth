import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { refusal } from "#domain/wording";
import { App } from "./App";
import { AppRoute } from "./routes";
import { engineState, fakeEngine } from "./testing/fakeEngine";
import type { EngineState } from "./testing/fakeEngine";
import { attention, now, page, recipes, run, bot } from "./testing/runs";

// The app as it ships: its components keep their own Layers, and the test provides what the
// entry module provides, the Router and the HTTP client, here a fake of the engine.

const appAt = (url: string, state: EngineState) =>
  Layer.mergeAll(Router.memory({ routes: AppRoute, url }), fakeEngine(state)).pipe(
    Layer.provideMerge(TestHost.layer()),
  );

const props = Effect.map(Router.props(AppRoute), ({ route }) => ({
  route,
  timeZone: "UTC",
  initialTheme: "System" as const,
}));

const busy = () => engineState({ runs: [...page], attention: [...attention], recipes });

describe("App", () => {
  it.effect(
    "draws the frame: who is signed in, how many runs need them, and the current page",
    () => {
      const state = busy();
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(Locator.text("cory@example.com")).toExist();
        yield* play
          .expect(HtmlLocator.role("link", { name: "Runs" }))
          .toHaveAttribute("aria-current", "page");
        yield* play.expect(Locator.text("2")).toExist();
        yield* play
          .expect(HtmlLocator.role("link", { name: /^Needs you/u }))
          .toHaveAttribute("href", "/#needs-you");
        assert.strictEqual(play.root.head().title, "(2) Runs · Aemeth");
        yield* play.click(HtmlLocator.role("button", { name: "Collapse the navigation" }));
        yield* play.expect(HtmlLocator.role("button", { name: "Expand the navigation" })).toExist();
      }).pipe(Effect.scoped, Effect.provide(appAt("/", state)));
    },
  );

  it.effect("reads the list again every 5 seconds, and shows a run that started meanwhile", () => {
    const state = busy();
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(Locator.text("…ne9run", { exact: false })).toBeAbsent();
      state.runs.unshift(run("restore-drill", now + 1000, bot, { state: "Running" }, "ne9run"));
      yield* TestClock.adjust("5 seconds");
      yield* play.expect(Locator.text("…ne9run")).toExist();
      const reads = state.asked.filter((path) => path.startsWith("/api/runs?"));
      assert.isAtLeast(reads.length, 2);
    }).pipe(Effect.scoped, Effect.provide(appAt("/", state)));
  });

  it.effect(
    "puts the whole app in its signed-out state when the engine says the session ended",
    () => {
      const state = busy();
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(Locator.text("cory@example.com")).toExist();
        state.refuse = { status: 403, body: { error: "NoIdentity" } };
        yield* TestClock.adjust("5 seconds");
        yield* play
          .expect(HtmlLocator.role("heading", { name: refusal.NoIdentity.says }))
          .toExist();
        yield* play.expect(HtmlLocator.role("button", { name: "Reload to sign in" })).toExist();
      }).pipe(Effect.scoped, Effect.provide(appAt("/", state)));
    },
  );

  it.effect("answers an address that is no route with the not-found page", () => {
    const state = busy();
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(HtmlLocator.role("heading", { name: "Page not found" })).toExist();
      yield* play
        .expect(HtmlLocator.role("link", { name: refusal.NotFound.next }))
        .toHaveAttribute("href", "/");
    }).pipe(Effect.scoped, Effect.provide(appAt("/no/such/page", state)));
  });

  it.effect(
    "moves through the runs with the arrows, opens the preview with Space, and a run with Enter",
    () => {
      const state = busy();
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        // The newest run is folded away: the first row drawn is the one waiting.
        yield* play.press("ArrowDown");
        yield* play.expect(HtmlLocator.role("link", { name: /wa1t01/u })).toBeFocused();
        yield* play.press("ArrowDown");
        yield* play.expect(HtmlLocator.role("link", { name: /run001/u })).toBeFocused();
        yield* play.press(" ");
        yield* play
          .expect(HtmlLocator.role("complementary", { name: "The selected run" }))
          .toExist();
        yield* play.press("Enter");
        // The run's own page, which says the fake engine has no log for it.
        yield* play.expect(Locator.text("01kb2000000000000000run001")).toExist();
        yield* play.expect(Locator.text(refusal.RunNotFound.says)).toExist();
      }).pipe(Effect.scoped, Effect.provide(appAt("/", state)));
    },
  );

  it.effect("switches the theme from the bar: the system's, then light, then dark", () => {
    const state = busy();
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(HtmlLocator.role("button", { name: /^Theme: as the system/u }));
      yield* play.expect(HtmlLocator.role("button", { name: /^Theme: light/u })).toExist();
      yield* play.click(HtmlLocator.role("button", { name: /^Theme: light/u }));
      yield* play.expect(HtmlLocator.role("button", { name: /^Theme: dark/u })).toExist();
    }).pipe(Effect.scoped, Effect.provide(appAt("/", state)));
  });
});
