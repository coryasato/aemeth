import { describe, expect, it } from "@effect/vitest";
import { draftOf, drillLeavingTemp, drillWired, publishedOf } from "../testing/editorPages";
import { catalog } from "../testing/logs";
import { now } from "../testing/runs";
import { changeLinesOf, changeMarksOf, changesFor, touchWords } from "./changes";

const against = (recipe: ReturnType<typeof drillWired>) => {
  const published = publishedOf(draftOf(recipe, now));
  if (published === null) {
    throw new Error("the drill's draft is based on v3");
  }
  return { published, changes: changesFor(published, recipe, catalog) };
};

describe("what a draft changes, in words", () => {
  it("lists the board's four changes, marks the step added, and says what a run newly reads", () => {
    const draft = drillWired();
    const { changes, published } = against(draft);
    expect(
      changeLinesOf(changes, published, draft).map(
        (line) => `${line.sym} ${line.what} · ${line.detail}`,
      ),
    ).toEqual([
      "+ step checkArchive · after verify",
      "+ input archive · a cloudflare.r2.bucket",
      "+ check NeverWritten · archive",
      "+ check RequiredForSuccess · checkArchive",
    ]);
    expect([...changeMarksOf(changes)]).toEqual([["checkArchive", { _tag: "Added" }]]);
    expect(
      changes.newlyTouched._tag === "Compared" ? changes.newlyTouched.touches.map(touchWords) : [],
    ).toEqual(["reads archive"]);
    // The same three are asked for once.
    expect(changesFor(published, draft, catalog)).toBe(changes);
  });

  it("names a step removed, and leaves what a run touches uncompared when the draft fails", () => {
    const draft = drillLeavingTemp();
    const { changes, published } = against(draft);
    expect(
      changeLinesOf(changes, published, draft).map((line) => `${line.sym} ${line.what}`),
    ).toEqual(["− step destroyTemp"]);
    expect(changes.newlyTouched._tag).toBe("NotCompared");
  });
});
