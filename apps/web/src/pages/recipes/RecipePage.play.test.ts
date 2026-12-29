import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { App } from "../../App";
import { AppRoute } from "../../routes";
import { fakeEngine } from "../../testing/fakeEngine";
import { engineWithRecipes } from "../../testing/recipePages";
import { now, summary } from "../../testing/runs";

// The app as it ships, at a recipe's address, against the fake engine.

const appAt = (url: string) =>
  Layer.mergeAll(Router.memory({ routes: AppRoute, url }), fakeEngine(engineWithRecipes(now))).pipe(
    Layer.provideMerge(TestHost.layer()),
  );

const props = Effect.map(Router.props(AppRoute), ({ route }) => ({
  route,
  timeZone: "UTC",
  initialTheme: "System" as const,
}));

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });
const steps = HtmlLocator.role("list", { name: "Steps" });
const rail = HtmlLocator.role("complementary", { name: "About this recipe" });
const within = (text: string) => Locator.text(text, { exact: false });

describe("a recipe's page, in the app", () => {
  it.effect("draws the drill's spine, its chooser with the validator's counts, and its rail", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(HtmlLocator.role("heading", { name: /^Restore drill/u })).toExist();
      yield* play.expect(Locator.text("Path · 27 in all")).toExist();
      for (const name of [
        "All succeed 3",
        "export fails 3",
        "createTemp fails 3",
        "restore fails 3",
        "verify fails 3",
        "Canceled 12",
      ]) {
        yield* play.expect(button(name)).toHaveAttribute("aria-pressed", "false");
      }
      // The six steps, in order, each with its ways out in words under the picture.
      yield* play.expect(Locator.inside(steps, HtmlLocator.role("listitem"))).toHaveCount(6);
      yield* play
        .expect(Locator.inside(steps, within("If it fails: ends, failed, then Undo · Finally.")))
        .toHaveCount(4);
      yield* play
        .expect(Locator.inside(steps, within("If it succeeds: ends, succeeded.")))
        .toExist();
      yield* play.expect(Locator.inside(steps, Locator.text("○ read production"))).toExist();
      // The rail: its last runs, its inputs and its checks.
      yield* play.expect(Locator.inside(rail, Locator.text("Last 3 runs"))).toExist();
      yield* play.expect(Locator.inside(rail, within("1 of the last 3 succeeded"))).toExist();
      yield* play.expect(Locator.inside(rail, Locator.text("today at 11:36"))).toExist();
      yield* play
        .expect(Locator.inside(rail, HtmlLocator.role("link", { name: "all 412 runs" })))
        .toHaveAttribute("href", "/?recipe=restore-drill");
      yield* play.expect(Locator.inside(rail, Locator.text("cloudflare.d1.database"))).toExist();
      yield* play
        .expect(Locator.inside(rail, Locator.text("Checks · 5 hold on every path")))
        .toExist();
    }).pipe(Effect.scoped, Effect.provide(appAt("/recipes/restore-drill"))),
  );

  it.effect("shows a chosen path, then steps through it with the buttons and the keys", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(button("restore fails 3"));
      yield* play.expect(button("restore fails 3")).toHaveAttribute("aria-pressed", "true");
      yield* play.expect(Locator.inside(steps, Locator.text("fails here"))).toExist();
      yield* play.expect(Locator.inside(steps, Locator.text("not reached"))).toExist();
      yield* play
        .expect(within("· or needs attention, if a Finally step fails: 2 of these 3 paths"))
        .toExist();

      yield* play.click(button("Step through ›"));
      yield* play.expect(Locator.text("1 of 5")).toExist();
      yield* play.expect(button("Previous step")).toBeDisabled();
      yield* play.expect(Locator.inside(steps, within("Step 1 of 5."))).toExist();
      // The arrows step, as the buttons do.
      yield* play.press("ArrowRight");
      yield* play.expect(Locator.text("2 of 5")).toExist();
      yield* play.expect(Locator.inside(steps, Locator.text("1 · done"))).toExist();
      yield* play.expect(Locator.inside(steps, within("Step 2 of 5. Creates database"))).toExist();
      yield* play
        .expect(Locator.inside(steps, Locator.text("next · fails on this path")))
        .toExist();
      yield* play.press("ArrowLeft");
      yield* play.expect(Locator.text("1 of 5")).toExist();
      yield* play.press("ArrowLeft");
      yield* play.expect(Locator.text("1 of 5")).toExist();
      for (const _ of [2, 3, 4, 5]) {
        yield* play.click(button("Next step"));
      }
      yield* play.expect(Locator.text("5 of 5")).toExist();
      yield* play.expect(button("Next step")).toBeDisabled();
      yield* play.press("ArrowRight");
      yield* play.expect(Locator.text("5 of 5")).toExist();
      yield* play
        .expect(Locator.inside(steps, within("Step 5 of 5. Runs after any ending.")))
        .toExist();

      // Another path is stepped from its start; Escape leaves the stepping and keeps the path.
      yield* play.click(button("verify fails 3"));
      yield* play.expect(Locator.text("1 of 6")).toExist();
      yield* play.press("Escape");
      yield* play.expect(button("Step through ›")).toExist();
      yield* play.expect(button("verify fails 3")).toHaveAttribute("aria-pressed", "true");
      // Choosing the path that is shown puts it away.
      yield* play.click(button("verify fails 3"));
      yield* play.expect(Locator.text("Choose a path to see where it leads.")).toExist();
      yield* play
        .expect(Locator.inside(steps, Locator.text("not reached", { exact: false })))
        .toHaveCount(0);
    }).pipe(Effect.scoped, Effect.provide(appAt("/recipes/restore-drill"))),
  );

  it.effect(
    "keeps the rail's figures with its marks as runs come in, and counts a run that goes on apart",
    () => {
      const state = engineWithRecipes(now);
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(Locator.inside(rail, within("1 of the last 3 succeeded"))).toExist();
        const first = state.runs[0];
        if (first !== undefined) {
          state.runs.unshift(
            summary({
              runId: first.runId.replace("rec003", "rec004"),
              recipe: first.recipe,
              startedBy: first.startedBy,
              startedAt: now,
              state: "Running",
            }),
          );
        }
        state.recipes = state.recipes.map((each) =>
          each.id === "restore-drill"
            ? { ...each, runs: 413, lastSucceededAt: now - 60_000 }
            : each,
        );
        yield* TestClock.adjust("5 seconds");
        yield* play.expect(Locator.inside(rail, Locator.text("Last 4 runs"))).toExist();
        yield* play
          .expect(Locator.inside(rail, within("1 of the last 3 succeeded · 1 still going")))
          .toExist();
        yield* play.expect(Locator.inside(rail, Locator.text("today at 14:05"))).toExist();
        yield* play
          .expect(Locator.inside(rail, HtmlLocator.role("link", { name: "all 413 runs" })))
          .toExist();
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Router.memory({ routes: AppRoute, url: "/recipes/restore-drill" }),
            fakeEngine(state),
          ).pipe(Layer.provideMerge(TestHost.layer())),
        ),
      );
    },
  );

  it.effect("says so when the engine has no recipe by that name", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(Locator.text("The engine has no recipe by that name.")).toExist();
      yield* play.expect(HtmlLocator.role("link", { name: "Back to the recipes" })).toExist();
    }).pipe(Effect.scoped, Effect.provide(appAt("/recipes/no-such-recipe"))),
  );
});
