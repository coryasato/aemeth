import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { refusal } from "#domain/wording";
import { appCases } from "./App.cases";
import { recipeEditorPageCases } from "./pages/recipes/RecipeEditorPage.cases";
import { recipePageCases } from "./pages/recipes/RecipePage.cases";
import { runListPageCases } from "./pages/RunListPage.cases";
import { validOf } from "./testing/logs";
import { now } from "./testing/runs";

// Fixed, as the Stories and Scenes are: the moment the fixtures are written at, in UTC.
const AppCases = appCases(now, "UTC");
const RunListPageCases = runListPageCases("UTC");
const RecipePageCases = recipePageCases(now, "UTC");
const RecipeEditorPageCases = recipeEditorPageCases(now, "UTC");

/** A case by its name; a test that names one the file lacks fails here. */
const need = <A>(found: A | undefined): A => {
  if (found === undefined) {
    throw new Error("No such case");
  }
  return found;
};

// The workbench's cases are what the owner reviews the screens in. Each mounts, and shows what
// it is named for.
describe("the workbench's cases", () => {
  it.effect("each case of the app mounts and shows its state", () =>
    // oxlint-disable-next-line typescript/no-unsafe-return -- `fromCase` gives the app's cases `any` for what they need; the Play's own Layer is what runs
    Effect.gen(function* () {
      const list = yield* HtmlPlay.fromCase(need(AppCases.runList));
      yield* list.expect(Locator.text("3 succeeded")).toExist();
      const twelve = yield* HtmlPlay.fromCase(need(AppCases.twelveNeedYou));
      yield* twelve.expect(Locator.text("7 more are waiting for approval")).toExist();
      const many = yield* HtmlPlay.fromCase(need(AppCases.manyRuns));
      yield* many.expect(Locator.text("Showing 50 of 130")).toExist();
      yield* many.click(HtmlLocator.role("button", { name: "Load 50 older" }));
      yield* many.expect(Locator.text("Showing 100 of 130")).toExist();
      const empty = yield* HtmlPlay.fromCase(need(AppCases.noRunsYet));
      yield* empty.expect(Locator.text("No run has started yet.")).toExist();
      const down = yield* HtmlPlay.fromCase(need(AppCases.indexUnavailable));
      yield* down.expect(Locator.text(refusal.IndexUnavailable.says)).toExist();
      const folded = yield* HtmlPlay.fromCase(need(AppCases.navigationFolded));
      yield* folded.expect(HtmlLocator.role("button", { name: "Expand the navigation" })).toExist();
      const out = yield* HtmlPlay.fromCase(need(AppCases.signedOut));
      yield* out.expect(HtmlLocator.role("heading", { name: refusal.NoIdentity.says })).toExist();
      const lost = yield* HtmlPlay.fromCase(need(AppCases.notFound));
      yield* lost.expect(HtmlLocator.role("heading", { name: "Page not found" })).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
  );

  it.effect("each case of the recipe list and the start panel mounts and shows its state", () =>
    // oxlint-disable-next-line typescript/no-unsafe-return -- `fromCase` gives the app's cases `any` for what they need; the Play's own Layer is what runs
    Effect.gen(function* () {
      const dialog = (name: string) => HtmlLocator.role("dialog", { name });
      const list = yield* HtmlPlay.fromCase(need(AppCases.recipeList));
      yield* list.expect(Locator.text("7 recipes")).toExist();
      yield* list.expect(HtmlLocator.role("link", { name: /^Start a run of/u })).toHaveCount(3);
      const selected = yield* HtmlPlay.fromCase(need(AppCases.recipeListSelected));
      yield* selected.click(HtmlLocator.role("button", { name: "Preview the selected recipe" }));
      yield* selected.expect(Locator.text("Selected recipe")).toExist();
      const chooser = yield* HtmlPlay.fromCase(need(AppCases.startChooser));
      yield* chooser.expect(Locator.text("Cannot run yet")).toExist();
      for (const [name, title] of [
        ["startForm", "Restore drill"],
        ["startFormFromItsPage", "Restore drill"],
        ["startFormGateAndDuration", "Environment cleanup"],
        ["startFormList", "Secret rotation"],
        ["startFormNotBuilt", "Artifacts pipeline"],
      ] as const) {
        const form = yield* HtmlPlay.fromCase(need(AppCases[name]));
        yield* form.expect(dialog(`Start a run of ${title}`)).toExist();
      }
      const notBuilt = yield* HtmlPlay.fromCase(need(AppCases.startFormNotBuilt));
      yield* notBuilt
        .expect(Locator.text("Its blocks are not built, so it cannot run yet."))
        .toExist();
      yield* notBuilt.expect(HtmlLocator.role("button", { name: "Start the run" })).toBeDisabled();
      const none = yield* HtmlPlay.fromCase(need(AppCases.startFormNoSuchRecipe));
      yield* none.expect(Locator.text("The engine has no recipe by that name.")).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
  );

  it.effect("the preview says why the selected run failed, and lists its work", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(need(RunListPageCases.previewOfAFailure));
      const preview = HtmlLocator.role("complementary", { name: "The selected run" });
      yield* play.expect(Locator.inside(preview, Locator.text("verify"))).toExist();
      yield* play
        .expect(
          Locator.inside(preview, Locator.text(" failed: ChecksumMismatch.", { exact: false })),
        )
        .toExist();
      yield* play.expect(Locator.inside(preview, Locator.text("undo export"))).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
  );

  it.effect(
    "in the preview's case, the keys walk every row, the failed run among them, and Enter opens one",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(need(RunListPageCases.previewOfAFailure));
        const row = (tail: string) => HtmlLocator.role("link", { name: new RegExp(tail, "u") });
        // The failed run is selected first; down goes past the folds, up comes back to it.
        yield* play.press("ArrowDown");
        yield* play.expect(row("dri018")).toBeFocused();
        yield* play.press("ArrowDown");
        yield* play.expect(row("can116")).toBeFocused();
        yield* play.press("ArrowDown");
        yield* play.expect(row("fai109")).toBeFocused();
        yield* play.press("ArrowUp");
        yield* play.press("ArrowUp");
        yield* play.press("ArrowUp");
        yield* play.expect(row("fai108")).toBeFocused();
        yield* play.press("ArrowUp");
        yield* play.expect(row("a77ent")).toBeFocused();
        yield* play.press("Enter");
        yield* play.expect(Locator.text("Opened /runs/01kb2000000000000000a77ent")).toExist();
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
  );

  it.effect("each case of a recipe's page mounts, with the validator's count of its paths", () =>
    Effect.gen(function* () {
      const steps = HtmlLocator.role("list", { name: "Steps" });
      for (const [name, id] of [
        ["restoreDrill", "restore-drill"],
        ["elevenSteps", "schema-migration"],
        ["aGateAndForEach", "environment-cleanup"],
        ["noFinally", "secret-rotation"],
        ["artifactsPipeline", "artifacts-pipeline"],
        ["aemethRestoreDrill", "aemeth-restore-drill"],
        ["aSharedFailurePath", "gradual-release"],
      ] as const) {
        const valid = validOf(id);
        const play = yield* HtmlPlay.fromCase(need(RecipePageCases[name]));
        yield* play.expect(Locator.text(`Path · ${valid.paths.length} in all`)).toExist();
        yield* play
          .expect(Locator.inside(steps, HtmlLocator.role("listitem")))
          .toHaveCount(valid.recipe.nodes.length);
      }
      const chosen = yield* HtmlPlay.fromCase(need(RecipePageCases.aPathChosen));
      yield* chosen.expect(Locator.inside(steps, Locator.text("fails here"))).toExist();
      const stepped = yield* HtmlPlay.fromCase(need(RecipePageCases.steppedThrough));
      yield* stepped.expect(Locator.text("2 of 5")).toExist();
      const shared = yield* HtmlPlay.fromCase(need(RecipePageCases.aSharedFailurePath));
      yield* shared.expect(Locator.inside(steps, Locator.text("← 6 steps"))).toExist();
      const denied = yield* HtmlPlay.fromCase(need(RecipePageCases.aGateDenied));
      yield* denied.expect(Locator.inside(steps, Locator.text("denied here"))).toExist();
      const canceled = yield* HtmlPlay.fromCase(need(RecipePageCases.canceled));
      yield* canceled
        .expect(HtmlLocator.role("button", { name: "Canceled 12" }))
        .toHaveAttribute("aria-pressed", "true");
      const none = yield* HtmlPlay.fromCase(need(RecipePageCases.noSuchRecipe));
      yield* none.expect(Locator.text("The engine has no recipe by that name.")).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
  );

  it.effect("each case of the editor mounts and shows its state", () =>
    Effect.gen(function* () {
      const steps = HtmlLocator.role("list", { name: "Steps" });
      const cards = Locator.inside(steps, HtmlLocator.role("listitem"));
      const drawer = (step: string) => HtmlLocator.role("complementary", { name: `Step ${step}` });
      const within = (text: string) => Locator.text(text, { exact: false });
      const draft = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.theDraft));
      yield* draft.expect(cards).toHaveCount(7);
      yield* draft.expect(HtmlLocator.role("complementary")).toBeAbsent();
      const selected = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.aStepSelected));
      yield* selected.expect(drawer("restore")).toExist();
      const loose = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.anInputNotWired));
      yield* loose
        .expect(
          Locator.inside(
            drawer("checkArchive"),
            HtmlLocator.role("button", { name: "archive: choose where it comes from" }),
          ),
        )
        .toExist();
      const ten = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.tenSteps));
      yield* ten.expect(cards).toHaveCount(9);
      yield* ten.expect(Locator.text("← 6 steps")).toExist();
      const onPath = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.aFailurePathStep));
      yield* onPath.expect(Locator.inside(drawer("rollBack"), within("lead here."))).toExist();
      const unreached = yield* HtmlPlay.fromCase(
        need(RecipeEditorPageCases.aFailurePathNothingLeadsTo),
      );
      yield* unreached.expect(Locator.text("Nothing leads here")).toExist();
      const each = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.forEach));
      yield* each
        .expect(HtmlLocator.role("checkbox", { name: "for each item of a list" }))
        .toBeChecked(true);
      const gate = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.aGate));
      yield* gate.expect(HtmlLocator.role("combobox", { name: "If it is denied" })).toExist();
      const eleven = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.elevenSteps));
      yield* eleven.expect(HtmlLocator.role("button", { name: /^Move /u })).toHaveCount(11);
      const readOnly = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.readOnly));
      yield* readOnly.expect(Locator.text("read-only here")).toExist();
      const empty = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.noStepsYet));
      yield* empty.expect(within("This recipe has no steps yet.")).toExist();
      const none = yield* HtmlPlay.fromCase(need(RecipeEditorPageCases.noDraft));
      yield* none
        .expect(Locator.text("The recipe has no draft: it was published or discarded."))
        .toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
  );
});
