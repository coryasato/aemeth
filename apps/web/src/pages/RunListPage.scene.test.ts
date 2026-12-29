import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Router } from "effect/ui";
import { Effect } from "effect";
import { ApiRefused } from "#domain/refusal";
import { refusal } from "#domain/wording";
import { AppRoute } from "../routes";
import { recipeWithBlocks } from "../testing/logs";
import { ownNotKnownWords } from "#domain/own";
import { ownOf, runPages } from "../testing/runPages";
import { attention, failed, failedLog, now, page, recipes, twelve } from "../testing/runs";
import { RunListPageNoDeps } from "./RunListPage";

const props = { route: AppRoute.Runs({ search: {} }), timeZone: "UTC", theme: "System" as const };
const counts = {
  Running: 1,
  WaitingForApproval: 1,
  Succeeded: 7,
  Failed: 2,
  Cancelled: 1,
  NeedsAttention: 1,
};
const none = {
  Running: 0,
  WaitingForApproval: 0,
  Succeeded: 0,
  Failed: 0,
  Cancelled: 0,
  NeedsAttention: 0,
};
const me = { actor: "cory@example.com", kind: "Person" as const, own: [] };
const needsYou = HtmlLocator.role("region", { name: "Needs you" });
const drill = recipeWithBlocks("restore-drill");

describe("RunListPage's view", () => {
  it.effect("says so when no run has started, and draws no card", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RunListPageNoDeps, props);
      s.loaded("attention", { runs: [], more: false, at: now })
        .loaded("runs", [{ runs: [], next: null, at: now }])
        .loaded("counts", { counts: none })
        .loaded("recipes", { recipes })
        .loaded("me", me)
        .expect(Locator.text("No run has started yet."))
        .toExist()
        .expect(needsYou)
        .toBeAbsent()
        .expect(Locator.text("Showing 0 of 0"))
        .toExist();
    }),
  );

  it.effect("says it is loading until the runs arrive", () =>
    Effect.gen(function* () {
      // A query with no result fails `make`'s end check, so this one starts without it.
      const s = HtmlScene.start(RunListPageNoDeps, props);
      s.expect(Locator.text("Loading the runs…")).toExist();
    }),
  );

  it.effect("says what the engine refused, and the next move", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RunListPageNoDeps, props);
      s.loaded("attention", { runs: [], more: false, at: now })
        .loadFailed("runs", new ApiRefused({ refusal: { error: "IndexUnavailable" } }))
        .loaded("counts", { counts: none })
        .loaded("recipes", { recipes })
        .loaded("me", me)
        .expect(HtmlLocator.role("alert"))
        .toHaveText(`${refusal.IndexUnavailable.says}${refusal.IndexUnavailable.next}`);
    }),
  );

  it.effect("shows five of twelve that need someone, then all twelve, then five again", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RunListPageNoDeps, props);
      s.loaded("attention", { runs: twelve, more: false, at: now })
        .loaded("runs", [{ runs: page, next: null, at: now }])
        .loaded("counts", { counts })
        .loaded("recipes", { recipes })
        .loaded("me", me)
        .expect(Locator.inside(needsYou, Locator.text("7 more are waiting for approval")))
        .toExist()
        .expect(Locator.inside(needsYou, Locator.text("Open", { exact: false })))
        .toExist()
        .click(HtmlLocator.role("button", { name: "Show all 12" }))
        .expect(Locator.inside(needsYou, Locator.text("Showing all 12")))
        .toExist()
        .click(HtmlLocator.role("button", { name: "Collapse to 5" }))
        .expect(Locator.inside(needsYou, Locator.text("7 more are waiting for approval")))
        .toExist();
    }),
  );

  it.effect("folds the drills of Aemeth's index, and shows them when asked", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RunListPageNoDeps, props);
      s.loaded("attention", { runs: attention, more: false, at: now })
        .loaded("runs", [{ runs: page, next: null, at: now }])
        .loaded("counts", { counts })
        .loaded("recipes", { recipes })
        .loaded("me", me)
        .expect(Locator.text("3 succeeded"))
        .toExist()
        .expect(Locator.text("06:05 to 14:05"))
        .toExist()
        .expect(Locator.text("…own010", { exact: false }))
        .toBeAbsent()
        .click(HtmlLocator.role("button", { name: "show 3" }))
        .expect(Locator.text("…own010"))
        .toExist()
        .expect(HtmlLocator.role("button", { name: "hide 3" }))
        .toExist();
    }),
  );
});

describe("RunListPage's keys and searches", () => {
  const loaded = (route: ReturnType<typeof AppRoute.Runs>) =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RunListPageNoDeps, {
        route,
        timeZone: "UTC",
        theme: "System" as const,
      });
      s.loaded("attention", { runs: attention, more: false, at: now })
        .loaded("runs", [{ runs: page, next: null, at: now }])
        .loaded("counts", { counts })
        .loaded("recipes", { recipes })
        .loaded("me", me);
      return s;
    });
  const rows = HtmlLocator.role("group", { name: "Runs by day" });
  const selected = AppRoute.Runs({ search: { run: failed.runId } });

  it.effect("leaves Enter and Space to a focused control outside the rows", () =>
    Effect.gen(function* () {
      const s = yield* loaded(selected);
      // Nothing of the page hears a key on a filter: the browser clicks it, as on any button.
      const start = HtmlScene.start(RunListPageNoDeps, {
        route: selected,
        timeZone: "UTC",
        theme: "System" as const,
      })
        .loaded("attention", { runs: attention, more: false, at: now })
        .loaded("runs", [{ runs: page, next: null, at: now }])
        .loaded("counts", { counts })
        .loaded("recipes", { recipes })
        .loaded("me", me);
      assert.throws(
        () => start.keydown(HtmlLocator.role("button", { name: "All 13" }), "Enter"),
        /nothing handles "keydown"/u,
      );
      // A fold's button inside the rows keeps its keys from the rows' own.
      s.keydown(HtmlLocator.role("button", { name: "show 3" }), " ").expectIgnored();
      s.expect(HtmlLocator.role("button", { name: "Preview the selected run" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    }),
  );

  it.effect("takes the keys in the rows: Enter opens the selected run, Space the preview", () =>
    Effect.gen(function* () {
      const s = yield* loaded(selected);
      s.keydown(rows, " ")
        .loaded("events", failedLog)
        .loaded("recipe", drill)
        .expect(HtmlLocator.role("button", { name: "Preview the selected run" }))
        .toHaveAttribute("aria-pressed", "true")
        .keydown(rows, "Enter")
        .expectExact(Router.Push)
        .resolve(Router.Push, "navigated");
    }),
  );

  it.effect("leaves out the counts while a run's id is searched, which they do not count", () =>
    Effect.gen(function* () {
      const s = yield* loaded(AppRoute.Runs({ search: { id: "fai108" } }));
      s.expect(HtmlLocator.role("button", { name: "All" }))
        .toExist()
        .expect(Locator.text("Showing 13"))
        .toExist();
    }),
  );

  it.effect("shows no run's log under another run's header while the selected one's loads", () =>
    Effect.gen(function* () {
      const s = yield* loaded(selected);
      const other = page.find((run) => run.runId !== failed.runId) ?? failed;
      s.keydown(rows, " ")
        .loaded("events", failedLog)
        .loaded("recipe", drill)
        .expect(Locator.text(" failed: ChecksumMismatch.", { exact: false }))
        .toExist()
        .props({
          route: AppRoute.Runs({ search: { run: other.runId } }),
          timeZone: "UTC",
          theme: "System" as const,
        })
        .expect(Locator.text(" failed: ChecksumMismatch.", { exact: false }))
        .toBeAbsent()
        .expect(Locator.text("Reading the run's log…"))
        .toExist()
        .loaded("events", [])
        .loaded("recipe", drill);
    }),
  );

  it.effect("says what the selected run touched, and what it may have left behind", () =>
    Effect.gen(function* () {
      const run = runPages(now - 10 * 60_000).needsAttention;
      const summary = run.summary;
      assert.isNotNull(summary);
      if (summary === null) {
        return;
      }
      const s = yield* HtmlScene.make(RunListPageNoDeps, {
        route: AppRoute.Runs({ search: { run: run.runId } }),
        timeZone: "UTC",
        theme: "System" as const,
        initialPreview: true,
      });
      const preview = HtmlLocator.role("complementary", { name: "The selected run" });
      s.loaded("attention", { runs: [summary], more: false, at: now })
        .loaded("runs", [{ runs: [summary], next: null, at: now }])
        .loaded("counts", { counts })
        .loaded("recipes", { recipes })
        .loaded("me", me)
        .loaded("events", run.events)
        .loaded("recipe", run.recipe)
        .expect(Locator.inside(preview, Locator.text("What it touched")))
        .toExist()
        .expect(
          Locator.inside(
            preview,
            Locator.text("+ create, ~ write, ○ read, − destroy failed · may still exist"),
          ),
        )
        .toExist()
        .expect(Locator.inside(preview, Locator.text("○ read · only read")))
        .toExist()
        .expect(Locator.inside(preview, Locator.text("Aemeth · staging", { exact: false })))
        .toBeAbsent();
    }),
  );

  it.effect("marks what the selected run touched of Aemeth's own, with its stage", () =>
    Effect.gen(function* () {
      const run = runPages(now - 10 * 60_000).ownDrill;
      const summary = run.summary;
      if (summary === null) {
        throw new Error("the drill of Aemeth's own index has a row");
      }
      const s = yield* HtmlScene.make(RunListPageNoDeps, {
        route: AppRoute.Runs({ search: { run: run.runId } }),
        timeZone: "UTC",
        theme: "System" as const,
        initialPreview: true,
      });
      const preview = HtmlLocator.role("complementary", { name: "The selected run" });
      const mark = (stage: string) =>
        Locator.inside(preview, Locator.text(`Aemeth · ${stage}`, { exact: false }));
      s.loaded("attention", { runs: [], more: false, at: now })
        .loaded("runs", [{ runs: [summary], next: null, at: now }])
        .loaded("counts", { counts })
        .loaded("recipes", { recipes })
        .loaded("me", { ...me, own: ownOf(run, "staging") })
        .loaded("events", run.events)
        .loaded("recipe", run.recipe)
        .expect(Locator.inside(preview, Locator.text("What it touched")))
        .toExist()
        .expect(mark("staging"))
        .toExist()
        .expect(mark("production"))
        .toBeAbsent()
        .expect(Locator.inside(preview, Locator.text(ownNotKnownWords, { exact: false })))
        .toBeAbsent();
    }),
  );

  it.effect(
    "says the marks are not known when the engine did not say whose resources are whose",
    () =>
      Effect.gen(function* () {
        const run = runPages(now - 10 * 60_000).ownDrill;
        const summary = run.summary;
        if (summary === null) {
          throw new Error("the drill of Aemeth's own index has a row");
        }
        const s = yield* HtmlScene.make(RunListPageNoDeps, {
          route: AppRoute.Runs({ search: { run: run.runId } }),
          timeZone: "UTC",
          theme: "System" as const,
          initialPreview: true,
        });
        const preview = HtmlLocator.role("complementary", { name: "The selected run" });
        s.loaded("attention", { runs: [], more: false, at: now })
          .loaded("runs", [{ runs: [summary], next: null, at: now }])
          .loaded("counts", { counts })
          .loaded("recipes", { recipes })
          .loadFailed("me", new ApiRefused({ refusal: { error: "IndexUnavailable" } }))
          .loaded("events", run.events)
          .loaded("recipe", run.recipe)
          .expect(Locator.inside(preview, Locator.text("What it touched")))
          .toExist()
          .expect(Locator.inside(preview, Locator.text(ownNotKnownWords)))
          .toExist()
          .expect(Locator.inside(preview, Locator.text("Aemeth · staging", { exact: false })))
          .toBeAbsent();
      }),
  );
});
