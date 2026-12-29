import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { App } from "../../App";
import { AppRoute } from "../../routes";
import { engineWithDrafts } from "../../testing/editorPages";
import { fakeEngine } from "../../testing/fakeEngine";
import type { EngineState } from "../../testing/fakeEngine";
import { now } from "../../testing/runs";

// The app as it ships, at a draft's address, against the fake engine.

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

/**
 * Puts a second entry on the history as the router writes one, with its place in it, so that
 * going back from it is a move the router can tell from staying. The first entry is given its
 * place too, as the router gives it in a browser: an entry with none is one the router takes for
 * a new push.
 */
const arrive = (history: ReturnType<typeof Router.memoryHistory>, url: string) => {
  history.replace(history.current().url, { "effect/ui": { index: 0 } });
  history.push(url, { "effect/ui": { index: 1 } });
};

const props = Effect.map(Router.props(AppRoute), ({ route }) => ({
  route,
  timeZone: "UTC",
  initialTheme: "System" as const,
}));

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });
const steps = HtmlLocator.role("list", { name: "Steps" });
const drawer = (step: string) => HtmlLocator.role("complementary", { name: `Step ${step}` });
const within = (text: string) => Locator.text(text, { exact: false });
const status = HtmlLocator.role("status", { name: "Draft" });

/** The saves the engine was sent, as the steps each draft had in order. */
const saves = (state: EngineState) =>
  state.posted.filter((write) => write.path === "/api/recipes/restore-drill/draft");

/** The main path and Finally of the draft the engine holds, as ids. */
const held = (state: EngineState) => {
  const recipe = state.drafts.get("restore-drill")?.recipe;
  return recipe?.nodes.map((node) => node.id).join(" ") ?? "";
};

describe("the editor, in the app", () => {
  it.effect("opens the draft, and saves two seconds after an edit", () => {
    const app = appAt("/recipes/restore-drill/edit?step=restore");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(HtmlLocator.role("heading", { name: /^Restore drill/u })).toExist();
      yield* play.expect(Locator.inside(steps, HtmlLocator.role("listitem"))).toHaveCount(7);
      yield* play.expect(within("1 wiring problem · the checks have not run")).toExist();
      yield* play.expect(status).toHaveText(/based on v3/u);
      yield* play.expect(status).toHaveText(/Saved/u);

      // The selected step's editor is open beside the spine, and its card says what it takes.
      yield* play.expect(drawer("restore")).toExist();
      yield* play.expect(Locator.inside(steps, within("Takes export ← export.export"))).toExist();
      yield* play.click(Locator.inside(drawer("restore"), button("Clear export")));
      yield* play.expect(status).toHaveText(/Unsaved changes/u);
      assert.lengthOf(saves(app.state), 0);

      // Nothing is sent before the two seconds are up, and the draft is sent once they are.
      yield* TestClock.adjust("1900 millis");
      assert.lengthOf(saves(app.state), 0);
      yield* TestClock.adjust("100 millis");
      yield* play.expect(status).toHaveText(/Saved/u);
      assert.lengthOf(saves(app.state), 1);
      assert.strictEqual(app.state.drafts.get("restore-drill")?.revision, 5);
      assert.notProperty(
        app.state.drafts.get("restore-drill")?.recipe.nodes.find((node) => node.id === "restore")
          ?.inputs,
        "export",
      );
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("moves a card by the keyboard, across the divider into Finally", () => {
    const app = appAt("/recipes/restore-drill/edit");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      const grip = button("Move export");
      assert.strictEqual(
        held(app.state),
        "export createTemp restore verify checkArchive destroyTemp record",
      );
      // Enter picks the card up, the arrow moves its landing place, Enter drops it.
      yield* play.click(grip);
      yield* play.expect(grip).toHaveAttribute("aria-pressed", "true");
      yield* play.expect(within("export picked up, at 1 of 7.")).toExist();
      yield* play.keydown(grip, "ArrowDown");
      yield* play.expect(within("export would be 2 of 7.")).toExist();
      yield* play.click(grip);
      yield* play.expect(within("export is now 2 of 7.")).toExist();
      // Escape puts a card back where it was.
      yield* play.click(grip);
      yield* play.keydown(grip, "End");
      yield* play.keydown(grip, "Escape");
      yield* play.expect(within("export was put back.")).toExist();
      // The last step of the main path, moved down one, is in Finally.
      yield* play.click(button("Move checkArchive"));
      yield* play.keydown(button("Move checkArchive"), "ArrowDown");
      yield* play.click(button("Move checkArchive"));

      yield* TestClock.adjust("2 seconds");
      yield* play.expect(status).toHaveText(/Saved/u);
      const recipe = app.state.drafts.get("restore-drill")?.recipe;
      assert.strictEqual(recipe?.start, "createTemp");
      assert.strictEqual(recipe?.finally.join(" "), "destroyTemp checkArchive record");
      assert.deepStrictEqual(
        recipe?.edges.map((edge) => `${edge.from}>${edge.to._tag === "Step" ? edge.to.id : "end"}`),
        ["createTemp>export", "export>restore", "restore>verify"],
      );
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("adds a failure path from a step, and points another step at it", () => {
    const app = appAt("/recipes/restore-drill/edit");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(Locator.inside(steps, button("restore")));
      yield* play.expect(drawer("restore")).toExist();
      yield* play.click(
        Locator.inside(drawer("restore"), button("+ A new failure path from this step")),
      );
      const picker = HtmlLocator.role("dialog", {
        name: "Add a step as a failure path from restore",
      });
      yield* play.expect(picker).toExist();
      // What fits comes first; a block that needs what the recipe lacks says what.
      yield* play.type(Locator.inside(picker, HtmlLocator.role("searchbox")), "destroy");
      yield* play.click(Locator.inside(picker, button(/^d1\.destroyDatabase v2/u)));
      // The new step is selected, named `step1`, on a failure path of its own.
      yield* play.expect(drawer("step1")).toExist();
      yield* play.expect(HtmlLocator.role("list", { name: "Failure path at step1" })).toExist();
      yield* play.expect(Locator.inside(drawer("step1"), within("restore leads here."))).toExist();
      yield* play.change(
        Locator.inside(drawer("step1"), HtmlLocator.role("textbox", { name: "Step id" })),
        "dropTemp",
      );
      yield* play.expect(drawer("dropTemp")).toExist();
      assert.include(app.history.current().url, "step=dropTemp");

      // `verify` is pointed at the same path, from its own editor.
      yield* play.click(Locator.inside(steps, button("verify")));
      yield* play.expect(drawer("verify")).toExist();
      yield* play.change(
        Locator.inside(drawer("verify"), HtmlLocator.role("combobox", { name: "If it fails" })),
        "path:dropTemp",
      );
      yield* play.click(
        Locator.inside(
          HtmlLocator.role("list", { name: "Failure path at dropTemp" }),
          button("dropTemp"),
        ),
      );
      yield* play.expect(drawer("dropTemp")).toExist();
      yield* play
        .expect(Locator.inside(drawer("dropTemp"), within("restore, verify lead here.")))
        .toExist();
      yield* play.change(
        Locator.inside(
          drawer("dropTemp"),
          HtmlLocator.role("combobox", { name: "After this failure path" }),
        ),
        "Skip",
      );

      yield* TestClock.adjust("2 seconds");
      const recipe = app.state.drafts.get("restore-drill")?.recipe;
      const ways = (recipe?.edges ?? []).map(
        (edge) =>
          `${edge.from} ${edge.on} ${edge.to._tag === "Step" ? edge.to.id : `${edge.to.result} ${edge.to.result === "Failed" ? edge.to.undo : ""}`}`,
      );
      assert.include(ways, "restore Failed dropTemp");
      assert.include(ways, "verify Failed dropTemp");
      assert.include(ways, "dropTemp Succeeded Failed Skip");
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("wires an input from its picker, and the checks then run", () => {
    const app = appAt("/recipes/restore-drill/edit?step=checkArchive");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      const editor = drawer("checkArchive");
      yield* play.click(Locator.inside(editor, button(/^archive: choose where it comes from/u)));
      const picker = HtmlLocator.role("group", { name: "Where archive comes from" });
      yield* play
        .expect(Locator.inside(picker, button(/^archive · cloudflare\.r2\.bucket.*fits$/u)))
        .toExist();
      yield* play
        .expect(Locator.inside(picker, button(/^production .*not a cloudflare\.r2\.bucket$/u)))
        .toBeDisabled();
      yield* play
        .expect(
          Locator.inside(
            picker,
            button(/^A value written here.*a resource cannot be written in$/u),
          ),
        )
        .toBeDisabled();
      yield* play.click(Locator.inside(picker, button(/^archive · cloudflare\.r2\.bucket/u)));
      yield* play.expect(picker).toBeAbsent();
      yield* play.expect(Locator.inside(editor, button("archive: archive"))).toExist();
      yield* play.expect(Locator.text("5 checks hold", { exact: false })).toExist();

      // A step's id that another step has stays the field's, with what is wrong.
      const id = Locator.inside(editor, HtmlLocator.role("textbox", { name: "Step id" }));
      yield* play.change(id, "verify");
      yield* play
        .expect(Locator.inside(editor, Locator.text("Another step is named verify.")))
        .toExist();
      yield* play.change(id, "check archive");
      yield* play.expect(Locator.inside(editor, within("A step's id is one word"))).toExist();
      yield* play.expect(drawer("checkArchive")).toExist();

      yield* play.click(Locator.inside(editor, button("Remove step")));
      yield* play.expect(editor).toBeAbsent();
      yield* play.expect(Locator.inside(steps, HtmlLocator.role("listitem"))).toHaveCount(6);
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect(
    "says so when someone else saved the draft, and saves over theirs only when told to",
    () => {
      const app = appAt("/recipes/restore-drill/edit?step=restore");
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(drawer("restore")).toExist();
        // Someone else saves the draft while this copy is open.
        const theirs = app.state.drafts.get("restore-drill");
        if (theirs !== undefined) {
          app.state.drafts.set("restore-drill", {
            ...theirs,
            revision: 9,
            savedBy: "dana@example.com",
          });
        }
        yield* play.click(Locator.inside(drawer("restore"), button("Clear export")));
        yield* TestClock.adjust("2 seconds");
        const alert = HtmlLocator.role("alert");
        yield* play.expect(Locator.inside(alert, within("dana@example.com"))).toExist();
        yield* play.expect(status).toHaveText(/Not saved/u);
        assert.strictEqual(app.state.drafts.get("restore-drill")?.savedBy, "dana@example.com");
        // Another edit is not sent either: the choice is the person's.
        yield* play.click(Locator.inside(drawer("restore"), button("Clear into")));
        yield* TestClock.adjust("5 seconds");
        assert.lengthOf(saves(app.state), 1);

        yield* play.click(button("Keep mine"));
        yield* play.expect(alert).toBeAbsent();
        yield* play.expect(status).toHaveText(/Saved/u);
        assert.strictEqual(app.state.drafts.get("restore-drill")?.savedBy, "cory@example.com");
        assert.deepStrictEqual(
          app.state.drafts.get("restore-drill")?.recipe.nodes.find((node) => node.id === "restore")
            ?.inputs,
          {},
        );
      }).pipe(Effect.scoped, Effect.provide(app.layer));
    },
  );

  it.effect("holds a navigation while the draft is unsaved, saves at once, and then goes", () => {
    const app = appAt("/recipes");
    arrive(app.history, "/recipes/restore-drill/edit?step=restore");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.click(Locator.inside(drawer("restore"), button("Clear export")));
      yield* play.expect(status).toHaveText(/Unsaved changes/u);
      // Back, before the two seconds are up: the editor stays, saves, and then leaves.
      app.history.go(-1);
      yield* play.expect(HtmlLocator.role("heading", { name: /^Restore drill/u })).toBeAbsent();
      assert.strictEqual(app.history.current().url, "/recipes");
      assert.lengthOf(saves(app.state), 1);
      assert.strictEqual(app.state.drafts.get("restore-drill")?.revision, 5);
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("asks before leaving when the save is refused, and stays or leaves as told", () => {
    const app = appAt("/recipes");
    arrive(app.history, "/recipes/restore-drill/edit?step=restore");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      const theirs = app.state.drafts.get("restore-drill");
      if (theirs !== undefined) {
        app.state.drafts.set("restore-drill", {
          ...theirs,
          revision: 9,
          savedBy: "dana@example.com",
        });
      }
      yield* play.click(Locator.inside(drawer("restore"), button("Clear export")));
      app.history.go(-1);
      const alert = HtmlLocator.role("alert");
      yield* play
        .expect(Locator.inside(alert, within("You were leaving, and the draft is not saved.")))
        .toExist();
      assert.include(app.history.current().url, "/recipes/restore-drill/edit");
      yield* play.click(button("Stay"));
      yield* play.expect(within("You were leaving")).toBeAbsent();
      yield* play.expect(drawer("restore")).toExist();
      // Asked again, and told to leave: the navigation runs and nothing of this copy is saved.
      app.history.go(-1);
      yield* play.click(button("Leave without saving"));
      yield* play.expect(HtmlLocator.role("heading", { name: /^Restore drill/u })).toBeAbsent();
      assert.strictEqual(app.history.current().url, "/recipes");
      assert.strictEqual(app.state.drafts.get("restore-drill")?.savedBy, "dana@example.com");
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("loads their draft in place of this one when asked", () => {
    const app = appAt("/recipes/restore-drill/edit?step=restore");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      const theirs = app.state.drafts.get("restore-drill");
      if (theirs !== undefined) {
        app.state.drafts.set("restore-drill", {
          ...theirs,
          recipe: { ...theirs.recipe, title: "Restore drill, theirs" },
          revision: 9,
          savedBy: "dana@example.com",
        });
      }
      yield* play.click(Locator.inside(drawer("restore"), button("Clear export")));
      yield* TestClock.adjust("2 seconds");
      yield* play.click(button("Load their draft"));
      yield* play
        .expect(HtmlLocator.role("heading", { name: /^Restore drill, theirs/u }))
        .toExist();
      yield* play.expect(Locator.inside(drawer("restore"), button("Clear export"))).toExist();
      yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect(
    "reads a draft the list editor cannot draw, with the reason, and an empty one with where to start",
    () => {
      const app = appAt("/recipes/nightly-restore/edit");
      return Effect.gen(function* () {
        yield* TestClock.setTime(now);
        const play = yield* HtmlPlay.make(App, props);
        yield* play.expect(Locator.text("read-only here")).toExist();
        yield* play
          .expect(
            within(
              "exportFromReplica is on a failure path and leads back into the main path at createTemp.",
            ),
          )
          .toExist();
        yield* play.expect(Locator.inside(steps, HtmlLocator.role("listitem"))).toHaveCount(7);
        yield* play.expect(button(/^Move /u)).toHaveCount(0);
        yield* play.expect(button("+ Add a step to the main path")).toHaveCount(0);
      }).pipe(Effect.scoped, Effect.provide(app.layer));
    },
  );

  it.effect("starts an empty draft from its first step", () => {
    const app = appAt("/recipes/nightly-export/edit");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(within("This recipe has no steps yet.")).toExist();
      yield* play.expect(within("No steps yet · the checks have not run")).toExist();
      yield* play.expect(status).toHaveText(/not published yet/u);
      yield* play.click(button("+ Add a step to the main path"));
      const picker = HtmlLocator.role("dialog", { name: "Add a step first on the main path" });
      yield* play.click(Locator.inside(picker, button(/^d1\.createTemporaryDatabase v1/u)));
      yield* play.expect(drawer("step1")).toExist();
      yield* play.expect(within("This recipe has no steps yet.")).toBeAbsent();
      // Escape closes a picker that is open.
      yield* play.click(button("+ Add a step to Finally"));
      yield* play
        .expect(HtmlLocator.role("dialog", { name: "Add a step first in Finally" }))
        .toExist();
      yield* play.press("Escape");
      yield* play.expect(HtmlLocator.role("dialog")).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("says so when their draft cannot be read, and keeps this one", () => {
    const app = appAt("/recipes/restore-drill/edit?step=restore");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      const theirs = app.state.drafts.get("restore-drill");
      if (theirs !== undefined) {
        app.state.drafts.set("restore-drill", {
          ...theirs,
          revision: 9,
          savedBy: "dana@example.com",
        });
      }
      yield* play.click(Locator.inside(drawer("restore"), button("Clear export")));
      yield* TestClock.adjust("2 seconds");
      // They publish it, so there is no draft to load any more.
      app.state.drafts.delete("restore-drill");
      yield* play.click(button("Load their draft"));
      yield* play
        .expect(Locator.inside(HtmlLocator.role("alert"), within("Their draft could not be read.")))
        .toExist();
      yield* play.expect(drawer("restore")).toExist();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("reads the draft again when the engine did not answer the first time", () => {
    const app = appAt("/recipes/restore-drill/edit");
    app.state.refuse = { status: 503, body: { error: "IndexUnavailable" } };
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play.expect(HtmlLocator.role("alert")).toExist();
      app.state.refuse = null;
      yield* TestClock.adjust("2 seconds");
      yield* play.expect(HtmlLocator.role("heading", { name: /^Restore drill/u })).toExist();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });

  it.effect("says a recipe has no draft", () => {
    const app = appAt("/recipes/secret-rotation/edit");
    return Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const play = yield* HtmlPlay.make(App, props);
      yield* play
        .expect(Locator.text("The recipe has no draft: it was published or discarded."))
        .toExist();
    }).pipe(Effect.scoped, Effect.provide(app.layer));
  });
});
