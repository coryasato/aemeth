import { Router } from "@effect/ui";
import { HtmlCommand } from "@effect/ui/html";
import { Story } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { AppRoute } from "../routes";
import { attention, now, page, recipes } from "../testing/runs";
import { nextSelection, RunListPageMessage, RunListPageNoDeps } from "./RunListPage";

const route = AppRoute.Runs({ search: {} });
const props = { route, timeZone: "UTC", theme: "System" as const };
const counts = {
  Running: 1,
  WaitingForApproval: 1,
  Succeeded: 7,
  Failed: 2,
  Cancelled: 1,
  NeedsAttention: 1,
};

/** The page with every query answered, as it is once the engine has replied. */
const loaded = Effect.gen(function* () {
  const s = yield* Story.make(RunListPageNoDeps, props);
  s.loaded("attention", { runs: attention, more: false, at: now })
    .loaded("runs", [{ runs: page, next: null, at: now }])
    .loaded("counts", { counts })
    .loaded("recipes", { recipes })
    .loaded("me", { actor: "cory@example.com", kind: "Person", own: [] });
  return s;
});

/** What the pending `patchSearch` writes to the URL's search. */
const patchOf = (s: {
  readonly pending: ReadonlyArray<{ readonly command: { readonly args: unknown } }>;
}) => {
  const args = s.pending[0]?.command.args;
  return typeof args === "object" && args !== null && "patch" in args ? args.patch : undefined;
};

describe("RunListPage", () => {
  it.effect("opens and closes a fold, and the card's full list", () =>
    Effect.gen(function* () {
      const s = yield* loaded;
      s.send(RunListPageMessage.ToggledFold({ key: "k" }));
      assert.deepStrictEqual(s.model.open, ["k"]);
      s.send(RunListPageMessage.ToggledFold({ key: "k" }));
      assert.deepStrictEqual(s.model.open, []);
      s.send(RunListPageMessage.ToggledNeedsYou());
      assert.isTrue(s.model.needsAll);
      s.send(RunListPageMessage.ToggledPreview());
      assert.isTrue(s.model.preview);
    }),
  );

  it.effect("writes a filter to the URL, and keeps no copy of it", () =>
    Effect.gen(function* () {
      const s = yield* loaded;
      s.send(RunListPageMessage.ClickedStateFilter({ state: "Failed" })).expectExact(
        Router.PatchSearch,
      );
      assert.deepStrictEqual(patchOf(s), { state: "Failed", run: undefined });
      s.resolve(Router.PatchSearch, "navigated");
      s.send(RunListPageMessage.UpdatedIdSearch({ text: "a77" })).expectExact(Router.PatchSearch);
      assert.deepStrictEqual(patchOf(s), { id: "a77", run: undefined });
      s.resolve(Router.PatchSearch, "navigated");
    }),
  );

  it.effect("moves the selection down the rows drawn, from the top", () =>
    Effect.gen(function* () {
      const s = yield* loaded;
      // The selected row takes the focus too, so that Enter and Space reach the rows.
      s.send(RunListPageMessage.PressedDown()).expectExact(Router.PatchSearch, HtmlCommand.Focus);
      // The newest run is a drill of Aemeth's index, folded with two others: the first row drawn
      // is the run after it.
      assert.strictEqual(page[0]?.runId.slice(-6), "own014");
      assert.deepStrictEqual(patchOf(s), { run: page[1]?.runId });
      s.resolve(Router.PatchSearch, "navigated").resolve(HtmlCommand.Focus, { found: true });
    }),
  );

  it.effect("loads the next page of older runs", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(RunListPageNoDeps, props);
      s.loaded("attention", { runs: [], more: false, at: now })
        .loaded("runs", [{ runs: page.slice(0, 5), next: "5", at: now }])
        .loaded("counts", { counts })
        .loaded("recipes", { recipes })
        .loaded("me", { actor: "cory@example.com", kind: "Person", own: [] })
        .send(RunListPageMessage.ClickedLoadOlder())
        .loadedMore("runs", { runs: page.slice(5), next: null, at: now });
    }),
  );
});

describe("nextSelection", () => {
  const order = ["a", "b", "c"];
  it("starts at an end, moves one row, and stops at the ends", () => {
    assert.strictEqual(nextSelection(order, undefined, 1), "a");
    assert.strictEqual(nextSelection(order, undefined, -1), "c");
    assert.strictEqual(nextSelection(order, "b", 1), "c");
    assert.strictEqual(nextSelection(order, "c", 1), "c");
    assert.strictEqual(nextSelection(order, "a", -1), "a");
    assert.strictEqual(nextSelection(order, "gone", 1), "a");
    assert.isUndefined(nextSelection([], undefined, 1));
  });
});
