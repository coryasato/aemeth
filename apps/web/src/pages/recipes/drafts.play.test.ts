import { Router } from "@effect/ui";
import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import { App } from "../../App";
import { AppRoute } from "../../routes";
import { draftOf, drillWired, engineWithDrafts } from "../../testing/editorPages";
import { fakeEngine } from "../../testing/fakeEngine";
import type { EngineState } from "../../testing/fakeEngine";
import { now } from "../../testing/runs";

// Drafts on the recipe list and a recipe's page, "New recipe", "Edit", the versions, and the
// start panel sending its version (M4 Part F, F2), in the app against the fake engine.

const appAt = (url: string, state: EngineState) => {
  const history = Router.memoryHistory(url);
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
const region = (name: string) => HtmlLocator.role("region", { name });
const within = (text: string) => Locator.text(text, { exact: false });
const preview = HtmlLocator.role("complementary", { name: "The selected recipe" });
const where = (history: ReturnType<typeof Router.memoryHistory>) =>
  history.entries()[history.index()];

/** The version a start sent. */
const versionSent = Schema.decodeUnknownSync(Schema.Struct({ version: Schema.Number }));

/** The board's draft of the drill, which holds and changes four things of v3. */
const withWired = (): EngineState => {
  const state = engineWithDrafts(now);
  state.drafts.set("restore-drill", draftOf(drillWired(), now));
  return state;
};

/** Someone else publishes the drill's draft, through the engine's own route. */
const publishedElsewhere = (state: EngineState) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    yield* client.execute(
      HttpClientRequest.post("http://aemeth.invalid/api/recipes/restore-drill/publish").pipe(
        HttpClientRequest.bodyJsonUnsafe({ revision: 4 }),
      ),
    );
  }).pipe(Effect.provide(fakeEngine(state)));

describe("drafts on the recipe list", () => {
  it.effect("marks a recipe's draft, lists one never published, and previews each", () => {
    const app = appAt("/recipes?recipe=restore-drill", engineWithDrafts(now));
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(Locator.inside(link(/^Restore drill v3/u), within("draft"))).toExist();
      const drafts = region("Not published");
      yield* play.expect(Locator.inside(drafts, link(/Nightly export/u))).toExist();
      yield* play
        .expect(Locator.inside(drafts, link(/Nightly export/u)))
        .toHaveAttribute("href", "/recipes/nightly-export/edit");

      // The drill's draft has a wiring problem, so its checks have not run.
      yield* play.click(button("Preview the selected recipe"));
      const draft = HtmlLocator.role("region", { name: "Its draft" });
      yield* play.expect(Locator.inside(preview, draft)).toExist();
      yield* play.expect(Locator.inside(draft, within("Draft, made from v3"))).toExist();
      yield* play.expect(Locator.inside(draft, within("Saved by cory@example.com"))).toExist();
      yield* play.expect(Locator.inside(draft, within("the checks have not run"))).toExist();
      yield* play
        .expect(Locator.inside(draft, link("Edit the draft")))
        .toHaveAttribute("href", "/recipes/restore-drill/edit");

      // A recipe that is only a draft, whose checks hold: it cannot be started.
      yield* play.click(link(/drill-holding/u));
      yield* play.expect(Locator.inside(preview, within("never been published"))).toExist();
      yield* play.expect(Locator.inside(preview, within("checks hold"))).toExist();
      yield* play.expect(Locator.inside(preview, link("Start a run"))).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect(
    "asks only what a selected recipe can answer, and follows a newer save of its draft",
    () => {
      const state = engineWithDrafts(now);
      const app = appAt("/recipes?recipe=aemeth-restore-drill", state);
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.click(button("Preview the selected recipe"));
        yield* play.expect(Locator.inside(preview, within("Last runs"))).toExist();
        // A recipe with no draft is not asked for one.
        assert.isFalse(
          state.asked.some((path) => path.startsWith("/api/recipes/aemeth-restore-drill/draft")),
        );

        // One that is only a draft is asked for nothing but its draft.
        yield* play.click(link(/nightly-export/u));
        yield* play.expect(Locator.inside(preview, within("never been published"))).toExist();
        assert.isFalse(
          state.asked.some(
            (path) =>
              path === "/api/recipes/nightly-export" || path.includes("recipe=nightly-export"),
          ),
        );

        // The drill's draft fails; someone saves one that holds, and the preview follows the list.
        yield* play.click(link(/^Restore drill v3/u));
        const draft = HtmlLocator.role("region", { name: "Its draft" });
        yield* play.expect(Locator.inside(draft, within("the checks have not run"))).toExist();
        state.drafts.set("restore-drill", draftOf(drillWired(), now, { revision: 5 }));
        yield* TestClock.adjust("5 seconds");
        yield* play.expect(Locator.inside(draft, within("checks hold"))).toExist();
      }).pipe(Effect.scoped, Effect.provide(app.layer));
    },
  );

  it.effect("makes a new recipe as a draft with no steps, and opens it in the editor", () => {
    const state = engineWithDrafts(now);
    const app = appAt("/recipes", state);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(button("New recipe"));
      const dialog = HtmlLocator.role("alertdialog", { name: "New recipe" });
      yield* play.type(
        Locator.inside(dialog, HtmlLocator.role("textbox", { name: /^Id/u })),
        "Weekly Export",
      );
      yield* play.click(Locator.inside(dialog, button("Create")));
      yield* play
        .expect(Locator.inside(dialog, within("small letters, digits and dashes")))
        .toExist();
      yield* play.expect(Locator.inside(dialog, within("A title cannot be empty."))).toExist();
      assert.isFalse(state.posted.some((write) => write.path === "/api/recipes"));

      // An id a recipe has is refused by the engine, and said.
      yield* play.type(
        Locator.inside(dialog, HtmlLocator.role("textbox", { name: /^Id/u })),
        "restore-drill",
      );
      yield* play.type(
        Locator.inside(dialog, HtmlLocator.role("textbox", { name: /^Title/u })),
        "Weekly export",
      );
      yield* play.click(Locator.inside(dialog, button("Create")));
      yield* play.expect(Locator.inside(dialog, within("A recipe already has that id."))).toExist();
      yield* play.type(
        Locator.inside(dialog, HtmlLocator.role("textbox", { name: /^Id/u })),
        "weekly-export",
      );
      yield* play.click(Locator.inside(dialog, button("Create")));
      yield* play.expect(HtmlLocator.role("heading", { name: /^Weekly export/u })).toExist();
      assert.strictEqual(where(app.history), "/recipes/weekly-export/edit");
      yield* play.expect(within("This recipe has no steps yet.")).toExist();
      assert.strictEqual(state.drafts.get("weekly-export")?.recipe.nodes.length, 0);
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });
});

describe("a recipe's page, its draft and its versions", () => {
  it.effect("offers the draft a recipe has", () => {
    const app = appAt("/recipes/restore-drill", engineWithDrafts(now));
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play
        .expect(link("Edit the draft"))
        .toHaveAttribute("href", "/recipes/restore-drill/edit");
      yield* play.expect(button("Edit")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("makes a draft from the latest version of a recipe that has none", () => {
    const state = engineWithDrafts(now);
    const app = appAt("/recipes/artifacts-pipeline", state);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      assert.isFalse(state.drafts.has("artifacts-pipeline"));
      yield* play.click(button("Edit"));
      yield* play.expect(HtmlLocator.role("heading", { name: /^Artifacts pipeline/u })).toExist();
      assert.strictEqual(where(app.history), "/recipes/artifacts-pipeline/edit");
      assert.strictEqual(state.drafts.get("artifacts-pipeline")?.basedOn, 1);
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("lists the versions, newest first", () => {
    const state = withWired();
    const app = appAt("/recipes/restore-drill", state);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      yield* publishedElsewhere(state);
      const play = yield* HtmlPlay.make(App, props);
      const versions = HtmlLocator.role("complementary", { name: "About this recipe" });
      yield* play.expect(HtmlLocator.role("heading", { name: "Restore drill v4" })).toExist();
      yield* play.expect(Locator.inside(versions, within("the version new runs use"))).toExist();
      yield* play
        .expect(Locator.inside(versions, link("v3")))
        .toHaveAttribute("href", "/recipes/restore-drill?version=3");
      yield* play.expect(within("an earlier version")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("reads an earlier version, read-only, and links to the latest", () => {
    const state = withWired();
    const app = appAt("/recipes/restore-drill?version=3", state);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      yield* publishedElsewhere(state);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(HtmlLocator.role("heading", { name: "Restore drill v3" })).toExist();
      yield* play.expect(within("This is v3, an earlier version, read-only.")).toExist();
      yield* play.expect(link("See v4")).toHaveAttribute("href", "/recipes/restore-drill");
      // Its steps are v3's: the step v4 added is not among them.
      yield* play.expect(within("checkArchive")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });
});

describe("the start panel and a version published meanwhile", () => {
  it.effect("is refused with VersionChanged, and shows the version a run now starts on", () => {
    const state = withWired();
    const app = appAt("/recipes/restore-drill?start=restore-drill", state);
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      const form = HtmlLocator.role("dialog", { name: "Start a run of Restore drill" });
      yield* play.expect(Locator.inside(form, within("Runs v3"))).toExist();
      yield* play.type(
        Locator.inside(form, HtmlLocator.role("textbox", { name: /^production/u })),
        "6b1f-42",
      );
      yield* publishedElsewhere(state);
      yield* play.click(Locator.inside(form, button("Start the run")));
      yield* play
        .expect(
          Locator.inside(form, within("The recipe was published again since you were shown it.")),
        )
        .toExist();
      yield* play.expect(Locator.inside(form, within("Runs v4"))).toExist();
      const starts = state.posted.filter((write) => write.path === "/api/runs");
      assert.deepStrictEqual(
        starts.map((write) => versionSent(write.body).version),
        [3],
      );
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });
});
