import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Component } from "effect/ui";
import { Locator } from "effect/ui/testing";
import { VirtualList, VirtualListEvents } from "effect/ui/kit";
import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { detailOf, filterEvents, noFilter, offsetOf } from "#domain/eventLog";
import { runPages } from "../testing/runPages";
import { now } from "../testing/runs";
import { DownloadLog, EventLogEvents, EventLogNoDeps } from "./EventLog";

const runs = runPages(now);
const live = runs.running;
const over = runs.failed;
const propsOf = (run: typeof live, isLive: boolean) => ({
  runId: run.runId,
  events: run.events,
  selected: null,
  timeZone: "UTC",
  live: isLive,
});

/** What the list reports when the person has scrolled: whether its end is in view. */
const scrolled = (atEnd: boolean) =>
  VirtualListEvents.Scrolled({
    first: 0,
    last: 3,
    atStart: !atEnd,
    atEnd,
    offset: atEnd ? 400 : 0,
    height: 300,
    length: 700,
    // How far the viewport's start is into `first`: the first row is at the top.
    firstOffset: atEnd ? 400 : 0,
    scrolling: false,
  });

const jump = HtmlLocator.role("button", { name: "Jump to the end" });

describe("EventLog", () => {
  it.effect(
    "follows the end of a log that goes on, lets go when scrolled away, and takes it up again",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(EventLogNoDeps, propsOf(live, true));
        s.expect(Locator.text(`${live.events.length} events · the run goes on`))
          .toExist()
          // At its end, it follows: there is nothing to jump to.
          .expect(jump)
          .toBeAbsent()
          .childEmit(VirtualList, scrolled(false))
          .expect(jump)
          .toExist()
          // Scrolling back to the end takes the following up again.
          .childEmit(VirtualList, scrolled(true))
          .expect(jump)
          .toBeAbsent()
          .childEmit(VirtualList, scrolled(false))
          .click(jump)
          .expect(jump)
          .toBeAbsent();
      }),
  );

  it.effect("does not follow a run that is over", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(EventLogNoDeps, propsOf(over, false));
      s.expect(Locator.text(`${over.events.length} events · the run is over`))
        .toExist()
        .childEmit(VirtualList, scrolled(false))
        .expect(jump)
        .toBeAbsent();
    }),
  );

  it.effect("filters by step, by failures and by a text, and says how many it shows", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(EventLogNoDeps, propsOf(over, false));
      const failures = filterEvents(over.events, { ...noFilter, kind: "Failures" });
      s.change(HtmlLocator.role("combobox", { name: "Show every event, or failures" }), "Failures")
        .expect(
          Locator.text(`${failures.length} of ${over.events.length} events`, { exact: false }),
        )
        .toExist()
        .expect(Locator.text("StepFailed"))
        .toExist()
        .expect(Locator.text("RunStarted", { exact: false }))
        .toBeAbsent()
        .change(HtmlLocator.role("combobox", { name: "Show every event, or failures" }), "All")
        .type(HtmlLocator.role("searchbox", { name: "Find in the log" }), "no such thing")
        .expect(Locator.text("No event matches these filters."))
        .toExist();
    }),
  );

  it.effect(
    "opens a row to its event as JSON, tells the page which event was picked, and downloads the log",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(EventLogNoDeps, propsOf(over, false));
        s.click(HtmlLocator.role("button", { name: "Event 0 as JSON" }))
          .expect(Locator.text('"_tag": "RunStarted"', { exact: false }))
          .toExist()
          .click(HtmlLocator.role("button", { name: /^1\b/u }))
          .emitted(EventLogEvents.Picked({ seq: 1 }))
          .click(HtmlLocator.role("button", { name: "Download JSON" }))
          .expectExact(DownloadLog);
        const args = s.pending[0]?.command.args;
        assert.deepStrictEqual(
          typeof args === "object" && args !== null && "name" in args ? args.name : undefined,
          `${over.runId}.events.json`,
        );
        s.resolve(DownloadLog, Component.noop);
      }),
  );
});

describe("what a row of the log says", () => {
  it("has words for every event of every fixture, and writes times from the run's start", () => {
    let said = 0;
    for (const run of Object.values(runs)) {
      for (const event of run.events) {
        assert.isString(detailOf(event));
        said += detailOf(event) === "" ? 0 : 1;
      }
    }
    assert.isAbove(said, 100);
    assert.strictEqual(offsetOf(1_795_000_004_203, 1_795_000_000_000), "+4.203 s");
    const first = over.events[0];
    assert.strictEqual(
      first === undefined ? "" : detailOf(first).slice(0, 19),
      "by cory@example.com",
    );
  });
});
