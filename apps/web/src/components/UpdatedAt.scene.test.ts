import { HtmlScene } from "@effect/ui/html/testing";
import { Locator } from "@effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { now } from "../testing/runs";
import { UpdatedAt } from "./UpdatedAt";

describe("UpdatedAt", () => {
  it.effect("says how long ago the list was read, as the clock moves", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(UpdatedAt, { at: now, timeZone: "UTC" });
      s.expect(Locator.text("Last updated just now"))
        .toExist()
        .given({ now: now + 12_000 })
        .expect(Locator.text("Last updated 12 s ago"))
        .toExist()
        .given({ now: now + 7 * 60_000 })
        .expect(Locator.text("Last updated 7 min ago"))
        .toExist();
    }),
  );
});
