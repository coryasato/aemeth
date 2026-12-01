import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { refusal } from "#domain/wording";
import { appCases } from "./App.cases";
import { runListPageCases } from "./pages/RunListPage.cases";
import { now } from "./testing/runs";

// Fixed, as the Stories and Scenes are: the moment the fixtures are written at, in UTC.
const AppCases = appCases(now, "UTC");
const RunListPageCases = runListPageCases("UTC");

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

  it.effect("the preview says why the selected run failed, and lists its work", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(need(RunListPageCases.previewOfAFailure));
      const preview = HtmlLocator.role("complementary", { name: "The selected run" });
      yield* play.expect(Locator.inside(preview, Locator.text("verify"))).toExist();
      yield* play
        .expect(Locator.inside(preview, Locator.text(" failed: ChecksumMismatch.")))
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
});
