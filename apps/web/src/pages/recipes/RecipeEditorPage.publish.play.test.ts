import { Router } from "@effect/ui";
import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { App } from "../../App";
import { AppRoute } from "../../routes";
import { draftOf, drillWired, engineWithDrafts } from "../../testing/editorPages";
import { fakeEngine } from "../../testing/fakeEngine";
import type { EngineState } from "../../testing/fakeEngine";
import { now } from "../../testing/runs";

// Publishing and discarding, in the app as it ships, against the fake engine (M4 Part F, F1).

/** The engine with the board's draft of the drill: it holds, and changes four things of v3. */
const withWired = (): EngineState => {
  const state = engineWithDrafts(now);
  state.drafts.set("restore-drill", draftOf(drillWired(), now));
  return state;
};

const appAt = (url: string, state: EngineState) => {
  const history = Router.memoryHistory(url);
  return {
    state,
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
const within = (text: string) => Locator.text(text, { exact: false });
const publishDrawer = HtmlLocator.role("complementary", { name: "Publish version 4?" });

describe("publishing, in the app", () => {
  it.effect(
    "shows the changes, publishes the draft, and lands on the recipe at the new version",
    () => {
      const app = appAt("/recipes/restore-drill/edit", withWired());
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(HtmlLocator.role("heading", { name: /^Restore drill/u })).toExist();

        // The changes since v3, marked on the cards and listed under the tabs.
        yield* play.click(button("4 changes since v3"));
        const since = HtmlLocator.role("region", { name: "Since v3" });
        yield* play.expect(Locator.inside(since, within("step checkArchive"))).toExist();
        yield* play.expect(Locator.inside(since, within("check RequiredForSuccess"))).toExist();
        yield* play.expect(Locator.inside(since, within("also reads archive"))).toExist();
        yield* play.click(button("Stop showing"));
        yield* play.expect(since).toBeAbsent();

        // The drawer says what will be published, and nothing is sent until it is confirmed.
        yield* play.click(button("Publish v4"));
        yield* play.expect(publishDrawer).toExist();
        yield* play.expect(Locator.inside(publishDrawer, within("checks hold on all"))).toExist();
        yield* play
          .expect(
            Locator.inside(publishDrawer, within("No check that v3 declared has been removed.")),
          )
          .toExist();
        assert.isFalse(app.state.posted.some((write) => write.path.endsWith("/publish")));
        yield* play.click(Locator.inside(publishDrawer, button("Go back")));
        yield* play.expect(publishDrawer).toBeAbsent();

        yield* play.click(button("Publish v4"));
        yield* play.click(Locator.inside(publishDrawer, button("Publish v4")));
        // The recipe's page, at the version just published, its latest; the draft is gone.
        yield* play.expect(HtmlLocator.role("heading", { name: /^Restore drill/u })).toExist();
        assert.strictEqual(app.history.entries()[app.history.index()], "/recipes/restore-drill");
        assert.deepStrictEqual(
          app.state.versions.get("restore-drill")?.map((each) => each.summary.version),
          [3, 4],
        );
        assert.isFalse(app.state.drafts.has("restore-drill"));
      }).pipe(Effect.scoped, Effect.provide(app.layer));
    },
  );

  it.effect("discards a draft after asking, and shows the version it was made from", () => {
    const app = appAt("/recipes/restore-drill/edit", withWired());
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(button("Discard draft"));
      const dialog = HtmlLocator.role("alertdialog", { name: "Discard this draft?" });
      yield* play.expect(Locator.inside(dialog, within("v3 stays the version"))).toExist();
      yield* play.click(button("Keep the draft"));
      assert.isTrue(app.state.drafts.has("restore-drill"));

      yield* play.click(button("Discard draft"));
      yield* play.click(Locator.inside(dialog, button("Discard")));
      yield* play.expect(HtmlLocator.role("heading", { name: /^Restore drill/u })).toExist();
      assert.strictEqual(app.history.entries()[app.history.index()], "/recipes/restore-drill");
      assert.isFalse(app.state.drafts.has("restore-drill"));
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("opens the publish drawer over Details too", () => {
    const app = appAt("/recipes/restore-drill/edit?tab=details", withWired());
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(button("Publish v4"));
      yield* play.expect(publishDrawer).toExist();
      yield* play.click(Locator.inside(publishDrawer, button("Go back")));
      yield* play.expect(publishDrawer).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("keeps Publish unavailable while the draft's checks do not hold", () => {
    const app = appAt("/recipes/drill-leaving-temp/edit", engineWithDrafts(now));
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(button("Publish v1")).toBeDisabled();
      yield* play
        .expect(button("Publish v1"))
        .toHaveAttribute("title", "Its checks must hold before it is published.");
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });
});
