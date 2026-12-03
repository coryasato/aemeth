import { recipeFiles } from "@aemeth/recipes";
import { describe, expect, it } from "@effect/vitest";
import { validOf } from "../testing/logs";
import { allSucceed, factsOf, planOf } from "./plan";

const written = (id: string) => {
  const view = allSucceed(validOf(id));
  return view === undefined
    ? []
    : planOf(view).map((line) => `${line.symbol} ${line.says} · ${line.step}`);
};

describe("planOf", () => {
  it("gives the drill's plan in the order its path does it, as the start panel's board lists it", () => {
    expect(written("restore-drill")).toEqual([
      "○ read production · export",
      "+ create export.export (expiring) · export",
      "+ create createTemp.database (temporary) · createTemp",
      "~ write createTemp.database · restore",
      "− destroy createTemp.database · destroyTemp",
      "▪ record the run, in Aemeth · record",
    ]);
  });

  it("names what a for-each takes from a gate's approval", () => {
    expect(written("environment-cleanup")).toEqual([
      "○ read app · list",
      "− destroy each of approve.approvedStacks · destroyStacks",
      "− destroy each of approve.approvedOrphans · destroyOrphans",
      "▪ record the run, in Aemeth · record",
    ]);
  });

  it("has a line for every create, write, destroy and record of every path of every recipe file, and a read once a thing from outside", () => {
    let paths = 0;
    for (const file of recipeFiles) {
      const valid = validOf(file.id);
      expect(allSucceed(valid), file.id).toBeDefined();
      for (const view of valid.views) {
        paths += 1;
        const plan = planOf(view);
        const count = (op: string) => plan.filter((line) => line.op === op).length;
        const entries = view.entries;
        expect(count("create")).toBe(entries.reduce((n, e) => n + e.creates.length, 0));
        for (const [op, effect] of [
          ["write", "Writes"],
          ["destroy", "Destroys"],
        ] as const) {
          expect(count(op)).toBe(
            entries.reduce(
              (n, e) =>
                n +
                e.touches.filter((t) => t.effect === effect && t.origin._tag !== "Nothing").length,
              0,
            ),
          );
        }
        expect(count("record")).toBe(
          entries.reduce(
            (n, e) => n + e.block.effects.filter((x) => x._tag === "Records").length,
            0,
          ),
        );
        const reads = plan.filter((line) => line.op === "read").map((line) => line.says);
        expect(new Set(reads).size).toBe(reads.length);
        expect(new Set(plan.map((line) => line.key)).size).toBe(plan.length);
      }
    }
    expect(paths).toBe(269);
  });

  it("starts where it is asked to, and keeps its lines' keys apart from those before", () => {
    const view = allSucceed(validOf("environment-cleanup"));
    expect(view).toBeDefined();
    if (view === undefined) {
      return;
    }
    const gate = view.entries.findIndex(({ entry }) => entry.step === "approve");
    const rest = planOf(view, gate + 1);
    expect(rest.map((line) => line.step)).toEqual(["destroyStacks", "destroyOrphans", "record"]);
    expect(rest.map((line) => line.key)).toEqual(
      planOf(view)
        .filter((line) => line.step !== "list")
        .map((line) => line.key),
    );
  });

  it("does not list a read after `from` that the path made before it", () => {
    const view = allSucceed(validOf("gradual-release"));
    expect(view).toBeDefined();
    if (view === undefined) {
      return;
    }
    // worker and candidate are read by `plan`, the first step, and again by every shift.
    const rest = planOf(view, 1);
    expect(rest.filter((line) => line.op === "read")).toEqual([]);
    expect(
      planOf(view)
        .filter((line) => line.op === "read")
        .map((line) => line.says),
    ).toEqual(["read worker", "read candidate"]);
  });
});

describe("factsOf", () => {
  it("names the recipe input a line's value comes from, and none for what the run makes", () => {
    const inputs = (id: string) => {
      const view = allSucceed(validOf(id));
      return (view === undefined ? [] : planOf(view)).map((line) => [line.says, line.input]);
    };
    expect(inputs("aemeth-restore-drill").filter(([, input]) => input !== null)).toEqual([
      ["read production", "production"],
      ["read archive", "archive"],
    ]);
    expect(inputs("aemeth-restore-drill").filter(([, input]) => input === null).length).toBe(5);
    // What a gate approved comes from the run, not from an input, even when it was drawn from one.
    expect(inputs("environment-cleanup")).toEqual([
      ["read app", "app"],
      ["destroy each of approve.approvedStacks", null],
      ["destroy each of approve.approvedOrphans", null],
      ["record the run, in Aemeth", null],
    ]);
    // An item of a list is its list's.
    expect(inputs("secret-rotation").filter(([says]) => String(says).includes("each of"))).toEqual([
      ["write each of consumers", "consumers"],
      ["read each of consumers", "consumers"],
    ]);
  });

  it("says which inputs no path writes, and which steps wait for a person", () => {
    expect(factsOf(validOf("restore-drill"))).toEqual([
      "production is never written, on any of the 27 paths.",
      "No step waits for an approval.",
    ]);
    expect(factsOf(validOf("schema-migration"))).toEqual([
      "approve waits for a person to approve before the run goes on.",
    ]);
    expect(factsOf(validOf("secret-rotation"))).toEqual([
      "issuer is never written, on any of the 33 paths.",
      "approve waits for a person to approve before the run goes on.",
    ]);
  });
});
