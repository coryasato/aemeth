import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { App } from "../../App";
import { AppRoute } from "../../routes";
import { fakeEngine } from "../../testing/fakeEngine";
import { recipeIdOf } from "../../testing/logs";
import { engineWithRecipes } from "../../testing/recipePages";
import { now, recipes } from "../../testing/runs";

// The recipe list in the app as it ships, against the fake engine.

const notBuilt = {
  ...recipes[0]!,
  id: recipeIdOf("artifacts-pipeline"),
  title: "Artifacts pipeline",
  runnable: false,
  runs: 0,
};

const props = Effect.map(Router.props(AppRoute), ({ route }) => ({
  route,
  timeZone: "UTC",
  initialTheme: "System" as const,
}));

const link = (name: string | RegExp) => HtmlLocator.role("link", { name });
const group = (name: string) => HtmlLocator.role("region", { name });
const preview = HtmlLocator.role("complementary", { name: "The selected recipe" });

describe("the recipe list, in the app", () => {
  it.effect(
    "groups the recipes by whether they can run, and offers to start those that can",
    () => {
      const history = Router.memoryHistory("/recipes");
      const state = engineWithRecipes(now);
      state.recipes = [notBuilt, ...state.recipes];
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        const ready = group("Ready to run");
        yield* play.expect(Locator.inside(ready, link(/^Start a run of/u))).toHaveCount(3);
        yield* play
          .expect(Locator.inside(ready, link("Start a run of Restore drill")))
          .toHaveAttribute("href", "/recipes?start=restore-drill");
        const notYet = group("Not built yet");
        yield* play
          .expect(Locator.inside(notYet, Locator.text("its blocks are not built")))
          .toExist();
        yield* play.expect(Locator.inside(notYet, link(/^Start a run of/u))).toBeAbsent();
        yield* play.expect(Locator.text("4 recipes")).toExist();
        // Its last success, from the engine's figures.
        yield* play.expect(Locator.inside(ready, Locator.text("today at 11:36"))).toExist();

        // Down moves the selection, Space opens the preview, Enter opens the recipe.
        for (const _ of [1, 2, 3]) {
          yield* play.press("ArrowDown");
        }
        assert.strictEqual(history.current().url, "/recipes?recipe=restore-drill");
        yield* play.press(" ");
        yield* play
          .expect(Locator.inside(preview, Locator.text("Restore drill", { exact: false })))
          .toExist();
        yield* play.expect(Locator.inside(preview, Locator.text("Last 3 runs"))).toExist();
        yield* play
          .expect(Locator.inside(preview, Locator.text("destroyTemp", { exact: false })))
          .toExist();
        yield* play
          .expect(Locator.inside(preview, Locator.text("○ read production", { exact: false })))
          .toExist();
        yield* play
          .expect(Locator.inside(preview, Locator.text("Checks · 5 hold on every path")))
          .toExist();
        yield* play
          .expect(Locator.inside(preview, link("Start a run")))
          .toHaveAttribute("href", "/recipes?recipe=restore-drill&start=restore-drill");
        // Past the last row the selection stays; the one not built is reached from below.
        yield* play.press("ArrowDown");
        assert.strictEqual(history.current().url, "/recipes?recipe=artifacts-pipeline");
        yield* play.expect(Locator.inside(preview, link("Start a run"))).toBeAbsent();
        yield* play.press("ArrowUp");
        yield* play.press("Enter");
        assert.strictEqual(history.current().url, "/recipes/restore-drill");
        yield* play.expect(HtmlLocator.role("heading", { name: /^Restore drill/u })).toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(Router.memory({ routes: AppRoute, history }), fakeEngine(state)).pipe(
            Layer.provideMerge(TestHost.layer()),
          ),
        ),
      );
    },
  );
});
