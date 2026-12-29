import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { OwnResource } from "@aemeth/core";
import { Effect, Layer, Schema } from "effect";
import { TestClock } from "effect/testing";
import { App } from "../App";
import { AppRoute } from "../routes";
import { fakeEngine } from "../testing/fakeEngine";
import type { EngineState } from "../testing/fakeEngine";
import { engineWithRecipes } from "../testing/recipePages";
import { now } from "../testing/runs";

// The start panel in the app as it ships, against the fake engine, on a history whose entries a
// test reads and moves through as the back button does.

const newRun = "01kb2000000000000000newrun";

/**
 * The app on a history that has been through `urls`, the last of them open. The test host
 * follows no link, as a browser would: a test checks a link's address and opens it so.
 */
const appAt = (urls: ReadonlyArray<string>, state: EngineState) => {
  const [first = "/", ...rest] = urls;
  const history = Router.memoryHistory(first);
  for (const url of rest) {
    history.push(url, undefined);
  }
  return {
    history,
    layer: Layer.mergeAll(Router.memory({ routes: AppRoute, history }), fakeEngine(state)).pipe(
      Layer.provideMerge(TestHost.layer()),
    ),
  };
};

const props = Effect.map(Router.props(AppRoute), ({ route }) => ({
  route,
  timeZone: "UTC",
  initialTheme: "System" as const,
}));

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });
const link = (name: string | RegExp) => HtmlLocator.role("link", { name });
const panel = (name: string | RegExp) => HtmlLocator.role("dialog", { name });
const field = (name: string) => HtmlLocator.role("textbox", { name });

/** Production's engine names its own resources and staging's (decision 0008). */
const own = Schema.decodeSync(Schema.Array(OwnResource))([
  { kind: "cloudflare.d1.database", id: "4e1a-production", stage: "production" },
  { kind: "cloudflare.r2.bucket", id: "aemeth-archive-production", stage: "production" },
  { kind: "cloudflare.d1.database", id: "9d2b-staging", stage: "staging" },
  { kind: "cloudflare.r2.bucket", id: "aemeth-archive-staging", stage: "staging" },
]);

describe("the start panel", () => {
  it.effect(
    "marks a typed id that is one of Aemeth's own with its stage, under the input and in the plan",
    () => {
      const state = engineWithRecipes(now, {
        me: { actor: "cory@example.com", kind: "Person", own },
      });
      const app = appAt(["/recipes/aemeth-restore-drill?start=aemeth-restore-drill"], state);
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        const form = panel("Start a run of Restore drill of Aemeth's own index");
        yield* play.expect(form).toExist();
        const inForm = (text: string) => Locator.inside(form, Locator.text(text, { exact: false }));
        yield* play.expect(inForm("Aemeth · staging")).toBeAbsent();

        // The drill of staging's index, started on production: the board's "Aemeth's own
        // resources carry the mark, with their stage".
        yield* play.type(field("production"), "9d2b-staging");
        yield* play.expect(inForm("staging's index of runs")).toExist();
        yield* play.expect(inForm("Aemeth · staging")).toExist();
        yield* play.expect(inForm("production's index of runs")).toBeAbsent();
        // The plan's line that reads it carries the mark too.
        const planMark = (stage: string) =>
          Locator.inside(
            form,
            Locator.inside(
              Locator.className("planline"),
              Locator.text(`Aemeth · ${stage}`, { exact: false }),
            ),
          );
        yield* play.expect(planMark("staging")).toExist();

        // An id pasted in capitals is still staging's index.
        yield* play.type(field("production"), "9D2B-STAGING");
        yield* play.expect(inForm("staging's index of runs")).toExist();
        yield* play.type(field("archive"), "aemeth-archive-staging");
        yield* play.expect(inForm("staging's archive of runs")).toExist();

        // Production's own index is marked as production's; another id, and an id of the wrong
        // kind, are not marked.
        yield* play.type(field("production"), "4e1a-production");
        yield* play.expect(inForm("production's index of runs")).toExist();
        yield* play.expect(inForm("staging's index of runs")).toBeAbsent();
        yield* play.expect(planMark("production")).toExist();
        yield* play.type(field("production"), "aemeth-archive-staging");
        yield* play.expect(inForm("production's index of runs")).toBeAbsent();
        yield* play.expect(inForm("staging's archive of runs")).toExist();
        yield* play.type(field("production"), "6b1f-42");
        yield* play.expect(inForm("Aemeth · production")).toBeAbsent();
        yield* play.expect(planMark("production")).toBeAbsent();
      }).pipe(Effect.scoped, Effect.provide(app.layer));
    },
  );

  it.effect("starts a run from a recipe's page, on that recipe, and lands on the run", () => {
    const state = engineWithRecipes(now, { nextRunId: newRun, now });
    const app = appAt(["/recipes/restore-drill?start=restore-drill"], state);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      const form = panel("Start a run of Restore drill");
      yield* play.expect(form).toExist();
      yield* play
        .expect(Locator.inside(form, Locator.text("create createTemp.database (temporary)")))
        .toExist();
      yield* play
        .expect(
          Locator.inside(
            form,
            Locator.text("production is never written, on any of the 27 paths."),
          ),
        )
        .toExist();

      // Every input is required, and is checked before anything is sent.
      yield* play.click(button("Start the run"));
      yield* play.expect(Locator.text("Write it: every input is required.")).toExist();
      yield* play.type(field("production"), "6b1f 42");
      yield* play.expect(Locator.text("An id has no spaces in it.")).toExist();
      assert.lengthOf(state.posted, 0);

      yield* play.type(field("production"), "6b1f-42");
      yield* play.expect(Locator.text("An id has no spaces in it.", { exact: false })).toBeAbsent();
      yield* play.click(button("Start the run"));
      // It lands on the new run, under "Runs", with the panel closed (design decision 83).
      yield* play.expect(form).toBeAbsent();
      assert.strictEqual(app.history.current().url, `/runs/${newRun}`);
      yield* play.expect(HtmlLocator.role("heading", { name: /^Restore drill/u })).toExist();
      assert.deepStrictEqual(state.posted, [
        {
          path: "/api/runs",
          body: {
            recipe: "restore-drill",
            // The version the form was drawn from (M4 decision 6).
            version: 3,
            inputs: { production: { kind: "cloudflare.d1.database", id: "6b1f-42" } },
          },
        },
      ]);
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect(
    "is in the URL: the chooser, then a recipe, and Back closes it a step at a time",
    () => {
      const state = engineWithRecipes(now);
      const app = appAt(["/", "/?start="], state);
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        const chooser = panel("Start a run: choose the recipe");
        yield* play.expect(chooser).toExist();
        yield* play.expect(Locator.inside(chooser, Locator.text("Ready to run"))).toExist();

        // Down and Enter choose, from the search, as the board's keys say.
        const search = HtmlLocator.role("searchbox", { name: "Find a recipe" });
        yield* play.keydown(search, "ArrowDown");
        yield* play.keydown(search, "Enter");
        yield* play.expect(panel("Start a run of Environment cleanup")).toExist();
        yield* play.expect(field("olderThan")).toExist();

        app.history.go(-1);
        yield* play.expect(chooser).toExist();
        app.history.go(-1);
        yield* play.expect(chooser).toBeAbsent();
        assert.strictEqual(app.history.current().url, "/");

        // The navigation's "Start a run" opens it over the page that is open.
        yield* play.expect(link("Start a run")).toHaveAttribute("href", "/?start=");
        app.history.go(1);
        yield* play.expect(chooser).toExist();
        // A search narrows the list, and Escape closes it.
        yield* play.type(search, "drill");
        yield* play.expect(Locator.inside(chooser, link(/^Restore drill of Aemeth/u))).toExist();
        yield* play.expect(Locator.inside(chooser, link(/^Environment cleanup/u))).toBeAbsent();
        yield* play
          .expect(Locator.inside(chooser, link(/^Restore drill environment/u)))
          .toBeAbsent();
        yield* play.focus(search);
        yield* play.press("Escape");
        yield* play.expect(chooser).toBeAbsent();
      }).pipe(Effect.scoped, Effect.provide(app.layer));
    },
  );

  it.effect(
    "keeps its keys from the page under it: a list's arrows, and a stepped path's Escape",
    () => {
      const state = engineWithRecipes(now);
      const list = appAt(["/recipes", "/recipes?start="], state);
      const walk = appAt(
        ["/recipes/restore-drill", "/recipes/restore-drill?start=restore-drill"],
        state,
      );
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        {
          const play = yield* HtmlPlay.make(App, props);
          yield* play.expect(panel("Start a run: choose the recipe")).toExist();
          // The list under the panel no longer hears the arrows: nothing takes the key.
          yield* play.press("ArrowDown");
          yield* play.expectIgnored();
          assert.strictEqual(list.history.current().url, "/recipes?start=");
        }
      }).pipe(
        Effect.scoped,
        Effect.provide(list.layer),
        Effect.andThen(
          Effect.gen(function* () {
            yield* TestClock.setTime(now);
            const play = yield* HtmlPlay.make(App, props);
            // The walk under the panel: step through a path, then open the panel over it.
            walk.history.go(-1);
            yield* play.expect(panel("Start a run of Restore drill")).toBeAbsent();
            yield* play.click(button("restore fails 3"));
            yield* play.click(button("Step through ›"));
            yield* play.press("ArrowRight");
            yield* play.expect(Locator.text("2 of 5")).toExist();
            walk.history.go(1);
            yield* play.expect(panel("Start a run of Restore drill")).toExist();
            yield* play.press("ArrowRight");
            yield* play.expectIgnored();
            yield* play.press("Escape");
            yield* play.expect(panel("Start a run of Restore drill")).toBeAbsent();
            // The path is still stepped where it was.
            yield* play.expect(Locator.text("2 of 5")).toExist();
          }).pipe(Effect.scoped, Effect.provide(walk.layer)),
        ),
      );
    },
  );

  it.effect("says beside each input what is wrong with it, its own words and the engine's", () => {
    const state = engineWithRecipes(now);
    const app = appAt(["/?start=environment-cleanup"], state);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(panel("Start a run of Environment cleanup")).toExist();
      yield* play
        .expect(Locator.text("approve waits for a person to approve before the run goes on."))
        .toExist();
      yield* play.type(field("olderThan"), "3");
      yield* play.expect(Locator.text("Say which unit: 90 s, 15 min or 3 days.")).toExist();
      yield* play.type(field("olderThan"), "3 days");
      yield* play.type(field("app"), "aemeth");

      // The engine's refusal of one input is said beside that input, and goes once it changes.
      state.refuseWrites = {
        status: 400,
        body: {
          error: "RunRefused",
          reason: "InputsInvalid",
          detail: JSON.stringify([
            {
              _tag: "InputDoesNotFit",
              name: "app",
              expected: { _tag: "Resource", kind: "alchemy.app" },
            },
          ]),
        },
      };
      yield* play.click(button("Start the run"));
      yield* play.expect(Locator.text("The engine takes alchemy.app here.")).toExist();
      yield* play.type(field("app"), "aemeth-2");
      yield* play
        .expect(Locator.text("The engine takes alchemy.app here.", { exact: false }))
        .toBeAbsent();

      // Any other refusal is said under the form, and the form stays as it was.
      state.refuseWrites = {
        status: 422,
        body: { error: "RunRefused", reason: "RecipeInvalid", detail: "{}" },
      };
      yield* play.click(button("Start the run"));
      yield* play
        .expect(
          Locator.text(
            "The run was not started. The recipe does not pass its checks, so it cannot run.",
          ),
        )
        .toExist();
      yield* play.expect(field("app")).toHaveValue("aemeth-2");
      assert.lengthOf(state.posted, 2);
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });
});
