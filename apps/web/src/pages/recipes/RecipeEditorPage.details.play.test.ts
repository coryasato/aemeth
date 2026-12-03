import { Router } from "@effect/ui";
import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Name, own } from "@aemeth/core";
import { Effect, Layer, Schema } from "effect";
import { TestClock } from "effect/testing";
import { App } from "../../App";
import { AppRoute } from "../../routes";
import { engineWithDrafts } from "../../testing/editorPages";
import { fakeEngine } from "../../testing/fakeEngine";
import type { EngineState } from "../../testing/fakeEngine";
import { now } from "../../testing/runs";

// The checks, the lane and Details in the app as it ships, against the fake engine (M4 Part E).

const appAt = (url: string, state: EngineState = engineWithDrafts(now)) => {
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
const tab = (name: string) => HtmlLocator.role("tab", { name });
const checks = HtmlLocator.role("complementary", { name: "Checks" });
const details = HtmlLocator.role("region", { name: "Details" });
const within = (text: string) => Locator.text(text, { exact: false });
const status = HtmlLocator.role("status", { name: "Draft" });

/** The draft the engine holds of the drill. */
const heldDrill = (state: EngineState) => state.drafts.get("restore-drill")?.recipe;

const nameOf = Schema.decodeUnknownSync(Name);

describe("the editor's checks, lane and Details, in the app", () => {
  it.effect("opens the checks from the bar, and goes to the input at fault", () => {
    const app = appAt("/recipes/restore-drill/edit");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(button(/^1 wiring problem · the checks have not run/u));
      yield* play.expect(checks).toExist();
      assert.include(app.history.current().url, "drawer=checks");
      yield* play.click(Locator.inside(checks, button("Go to input")));
      // The step at fault is selected, its editor open, and the input's picker with it.
      const editor = HtmlLocator.role("complementary", { name: "Step checkArchive" });
      yield* play.expect(editor).toExist();
      yield* play.expect(HtmlLocator.role("group", { name: "Where archive comes from" })).toExist();
      yield* play.expect(checks).toBeAbsent();
      // The button closes the drawer it opened; with a step selected, its editor is back.
      yield* play.click(button(/^1 wiring problem/u));
      yield* play.expect(checks).toExist();
      yield* play.click(button(/^1 wiring problem/u));
      yield* play.expect(editor).toExist();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("switches the lane to values and back, in the address", () => {
    const app = appAt("/recipes/restore-drill/edit");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(button("Values"));
      yield* play.expect(button("Values")).toHaveAttribute("aria-pressed", "true");
      assert.include(app.history.current().url, "lane=values");
      yield* play
        .expect(HtmlLocator.role("group", { name: "Input archive: taken by no step" }))
        .toExist();
      yield* play.click(button("Failure paths"));
      yield* play.expect(button("Failure paths")).toHaveAttribute("aria-pressed", "true");
      assert.notInclude(app.history.current().url, "lane=");
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("renames an input in Details, and its bindings and checks with it", () => {
    const app = appAt("/recipes/restore-drill/edit");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(tab("Details"));
      yield* play.expect(tab("Details")).toHaveAttribute("aria-selected", "true");
      assert.include(app.history.current().url, "tab=details");
      const name = Locator.inside(
        details,
        HtmlLocator.role("textbox", { name: "Name of production" }),
      );
      yield* play.expect(name).toHaveValue("production");

      // A name another input has stays the field's, with what is wrong, and changes nothing.
      yield* play.change(name, "archive");
      yield* play.expect(within("Another input is named archive.")).toExist();
      yield* play.expect(status).toHaveText(/Saved/u);

      yield* play.change(name, "primary");
      yield* play
        .expect(Locator.inside(details, HtmlLocator.role("textbox", { name: "Name of primary" })))
        .toHaveValue("primary");
      yield* play.expect(within("Another input is named archive.")).toBeAbsent();
      // The declared check that named it says the new name.
      yield* play
        .expect(Locator.inside(details, within("primary is never written or destroyed.")))
        .toExist();
      yield* TestClock.adjust("2 seconds");
      yield* play.expect(status).toHaveText(/Saved/u);

      const draft = heldDrill(app.state);
      assert.deepStrictEqual(Object.keys(draft?.inputs ?? {}), ["primary", "archive"]);
      assert.deepStrictEqual(
        own(draft?.nodes.find((node) => node.id === "export")?.inputs ?? {}, nameOf("database")),
        { _tag: "RecipeInput", name: nameOf("primary") },
      );
      assert.deepStrictEqual(draft?.invariants[0], {
        rule: "NeverWritten",
        input: nameOf("primary"),
      });
      assert.notInclude(JSON.stringify(draft), '"production"');
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("adds an input, retypes it, declares a check about it and takes the check away", () => {
    const app = appAt("/recipes/restore-drill/edit?tab=details");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(Locator.inside(details, button("+ Add an input")));
      const type = Locator.inside(
        details,
        HtmlLocator.role("combobox", { name: "Type of input1" }),
      );
      yield* play.expect(type).toExist();
      yield* play.change(type, JSON.stringify({ _tag: "Text" }));
      yield* play.click(Locator.inside(details, button("+ Add a check")));
      // Nothing is added until every field of the rule is filled in.
      const add = Locator.inside(details, button("Add the check"));
      yield* play.expect(add).toBeDisabled();
      yield* play.change(
        Locator.inside(details, HtmlLocator.role("combobox", { name: "Rule" })),
        "NoWriteBeforeApproval",
      );
      yield* play.change(
        Locator.inside(details, HtmlLocator.role("combobox", { name: "Input" })),
        "input1",
      );
      yield* play.click(add);
      yield* play
        .expect(
          Locator.inside(
            details,
            within("input1 is not written or destroyed before a gate is approved."),
          ),
        )
        .toExist();
      yield* TestClock.adjust("2 seconds");
      yield* play.expect(status).toHaveText(/Saved/u);
      const draft = heldDrill(app.state);
      assert.deepStrictEqual(own(draft?.inputs ?? {}, nameOf("input1")), {
        type: { _tag: "Text" },
      });
      assert.deepStrictEqual(draft?.invariants.at(-1), {
        rule: "NoWriteBeforeApproval",
        input: nameOf("input1"),
      });

      yield* play.click(Locator.inside(details, button("Remove the check NoWriteBeforeApproval")));
      yield* play.click(Locator.inside(details, button("Remove input1")));
      yield* TestClock.adjust("2 seconds");
      yield* play.expect(status).toHaveText(/Saved/u);
      const after = heldDrill(app.state);
      assert.notProperty(after?.inputs ?? {}, "input1");
      assert.isFalse(after?.invariants.some((check) => check.rule === "NoWriteBeforeApproval"));
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("goes from the checks on Details to the step at fault, on the Steps tab", () => {
    const app = appAt("/recipes/restore-drill/edit?tab=details&drawer=checks");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(details).toExist();
      yield* play.click(Locator.inside(checks, button("Go to input")));
      yield* play.expect(tab("Steps")).toHaveAttribute("aria-selected", "true");
      yield* play
        .expect(HtmlLocator.role("complementary", { name: "Step checkArchive" }))
        .toExist();
      yield* play.expect(HtmlLocator.role("group", { name: "Where archive comes from" })).toExist();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("shows a failing path from Details on the Steps tab", () => {
    const app = appAt("/recipes/drill-leaving-temp/edit?tab=details&drawer=checks");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(Locator.inside(checks, button("Show the path of TemporaryCleanedUp")));
      yield* play.expect(tab("Steps")).toHaveAttribute("aria-selected", "true");
      yield* play
        .expect(HtmlLocator.role("status", { name: "Path shown" }))
        .toHaveText(/Showing a failing path/u);
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("keeps each field's text that is not yet a value, whatever is edited elsewhere", () => {
    const app = appAt("/recipes/restore-drill/edit?tab=details");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      const input = Locator.inside(
        details,
        HtmlLocator.role("textbox", { name: "Name of production" }),
      );
      const description = Locator.inside(
        details,
        HtmlLocator.role("textbox", { name: "Description" }),
      );
      yield* play.change(input, "Bad Name");
      yield* play.change(description, "  ");
      yield* play.expect(within("A description cannot be empty.")).toExist();
      yield* play.change(
        Locator.inside(details, HtmlLocator.role("textbox", { name: "Title" })),
        "Restore drill, weekly",
      );
      // The title is taken, and the other two fields keep their text and what is wrong with it.
      yield* play.expect(input).toHaveValue("Bad Name");
      yield* play.expect(within("An input's name is one word")).toExist();
      yield* play.expect(within("A description cannot be empty.")).toExist();
      yield* play.change(description, "Proves a backup restores.");
      yield* play.expect(within("A description cannot be empty.")).toBeAbsent();
      yield* play.expect(input).toHaveValue("Bad Name");
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("does not add a check the recipe declares already, and says so", () => {
    const app = appAt("/recipes/restore-drill/edit?tab=details");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(Locator.inside(details, button("+ Add a check")));
      yield* play.change(
        Locator.inside(details, HtmlLocator.role("combobox", { name: "Rule" })),
        "NeverWritten",
      );
      yield* play.change(
        Locator.inside(details, HtmlLocator.role("combobox", { name: "Input" })),
        "production",
      );
      yield* play.expect(Locator.inside(details, button("Add the check"))).toBeDisabled();
      yield* play.expect(within("This recipe declares that check already.")).toExist();
      yield* play.change(
        Locator.inside(details, HtmlLocator.role("combobox", { name: "Input" })),
        "archive",
      );
      yield* play.expect(Locator.inside(details, button("Add the check"))).toBeDisabled(false);
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });
});
