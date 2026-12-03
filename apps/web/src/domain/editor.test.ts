import { listShape, moveStep, Name, StepId, validate } from "@aemeth/core";
import type { ListShape, Recipe } from "@aemeth/core";
import { assert, describe, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import { drillWithCheck } from "../testing/editorPages";
import { catalog, validOf } from "../testing/logs";
import {
  blockChoices,
  checkedOf,
  checksWords,
  literalOf,
  placeOfMove,
  sourceCap,
  sourcesOf,
  whereOf,
  withSource,
} from "./editor";
import type { ListKey, Target } from "./editor";

const step = Schema.decodeUnknownSync(StepId);
const name = Schema.decodeUnknownSync(Name);
const drill = validOf("restore-drill").recipe;
const release = validOf("gradual-release").recipe;

/** Ids as plain text, to hold against what a test writes out. */
const plain = (ids: ReadonlyArray<string>): ReadonlyArray<string> => ids;

const shapeOf = (recipe: Recipe): ListShape => Result.getOrThrow(listShape(recipe));

/** The recipe with the card at `from` of a list moved to `to`, and its shape. */
const moved = (recipe: Recipe, list: ListKey, from: number, to: number): ListShape => {
  const move = placeOfMove(shapeOf(recipe), list, from, to);
  return move === undefined
    ? shapeOf(recipe)
    : shapeOf(moveStep(recipe, catalog, move.step, move.place));
};

describe("where a moved card lands", () => {
  const main: ListKey = { _tag: "Main" };

  it("puts a card where the list says, within the main path and within Finally", () => {
    assert.deepStrictEqual(plain(moved(drill, main, 0, 2).main), [
      "createTemp",
      "restore",
      "export",
      "verify",
    ]);
    assert.deepStrictEqual(plain(moved(drill, main, 3, 0).main), [
      "verify",
      "export",
      "createTemp",
      "restore",
    ]);
    assert.deepStrictEqual(plain(moved(drill, main, 5, 4).finally), ["record", "destroyTemp"]);
  });

  it("takes every order of the list: the result is the list's own splice, in one part or the other", () => {
    const items = [...shapeOf(drill).main, ...shapeOf(drill).finally];
    for (const from of items.keys()) {
      for (const to of items.keys()) {
        const shape = moved(drill, main, from, to);
        const wanted: Array<string> = [...items];
        wanted.splice(to, 0, ...wanted.splice(from, 1));
        assert.deepStrictEqual(
          plain([...shape.main, ...shape.finally]),
          wanted,
          `${from} to ${to}`,
        );
      }
    }
  });

  it("crosses the divider one move at a time: last of the main path, then first of Finally", () => {
    // `verify` is the last of the main path. Moved down one it passes `destroyTemp`.
    const down = moved(drill, main, 3, 4);
    assert.deepStrictEqual(plain(down.main), ["export", "createTemp", "restore"]);
    assert.deepStrictEqual(plain(down.finally), ["destroyTemp", "verify", "record"]);
    // `destroyTemp`, first of Finally, moved up one passes `verify` and joins the main path.
    const up = moved(drill, main, 4, 3);
    assert.deepStrictEqual(plain(up.main), [
      "export",
      "createTemp",
      "restore",
      "destroyTemp",
      "verify",
    ]);
    assert.deepStrictEqual(plain(up.finally), ["record"]);
    // `restore` moved down to the place under `verify` stays on the main path, as its last.
    assert.deepStrictEqual(plain(moved(drill, main, 2, 3).main), [
      "export",
      "createTemp",
      "verify",
      "restore",
    ]);
    assert.strictEqual(placeOfMove(shapeOf(drill), main, 2, 2), undefined);
    assert.strictEqual(placeOfMove(shapeOf(drill), main, 9, 0), undefined);
  });

  it("puts a card moved to the top on the main path when the main path has no step", () => {
    // `export` alone on the main path, moved down into Finally, leaves the main path empty.
    const one = {
      ...drill,
      nodes: drill.nodes.filter((node) => ["export", "record"].includes(node.id)),
      edges: [],
      finally: drill.finally.filter((id) => id === "record"),
      invariants: [],
    };
    const emptied = placeOfMove(shapeOf(one), main, 0, 1);
    assert.deepStrictEqual(emptied?.place, { _tag: "After", step: step("record") });
    const empty = moveStep(one, catalog, step("export"), { _tag: "After", step: step("record") });
    assert.deepStrictEqual(plain(shapeOf(empty).main), []);
    assert.deepStrictEqual(plain(shapeOf(empty).finally), ["record", "export"]);
    // Moved back to the top, it is the main path's first step again, not Finally's.
    const back = moved(empty, main, 1, 0);
    assert.deepStrictEqual(plain(back.main), ["export"]);
    assert.deepStrictEqual(plain(back.finally), ["record"]);
  });

  it("says where a step is", () => {
    const shape = shapeOf(release);
    assert.deepStrictEqual(whereOf(shape, step("approve")), { _tag: "Main", index: 1 });
    assert.deepStrictEqual(whereOf(shape, step("rollBack")), {
      _tag: "Path",
      head: step("rollBack"),
      index: 0,
    });
    assert.deepStrictEqual(whereOf(shape, step("record")), { _tag: "Finally", index: 0 });
    assert.strictEqual(whereOf(shape, step("nowhere")), undefined);
  });
});

describe("what could feed an input", () => {
  const draft = drillWithCheck();
  const checkArchive = draft.nodes.find((node) => node.id === "checkArchive");

  it("marks the board's sources: the bucket fits, a database does not, and a resource cannot be written in", () => {
    const sources = sourcesOf(draft, catalog, step("checkArchive"), {
      _tag: "Input",
      input: name("archive"),
    });
    const said = new Map(sources.map((source) => [source.label, source.fit]));
    assert.strictEqual(said.get("archive")?._tag, "Fits");
    assert.deepStrictEqual(said.get("production"), {
      _tag: "No",
      why: "not a cloudflare.r2.bucket",
    });
    assert.deepStrictEqual(said.get("createTemp.database"), {
      _tag: "No",
      why: "not a cloudflare.r2.bucket",
    });
    assert.deepStrictEqual(said.get("A value written here"), {
      _tag: "No",
      why: "a resource cannot be written in",
    });
    assert.deepStrictEqual(said.get("The item of this for-each"), {
      _tag: "No",
      why: "this step is not a for-each",
    });
  });

  it("gives every source of every input of every recipe the verdict validate gives", () => {
    let fitting = 0;
    let refused = 0;
    for (const id of ["restore-drill", "gradual-release", "environment-cleanup"]) {
      const recipe = id === "restore-drill" ? draft : validOf(id).recipe;
      for (const node of recipe.nodes) {
        const block = catalog.find(
          (each) => each.id === node.block && each.version === node.version,
        );
        const targets: ReadonlyArray<Target> = [
          ...Object.keys(block?.inputs ?? {}).map((input): Target => ({
            _tag: "Input",
            input: name(input),
          })),
          { _tag: "ForEachOver" },
        ];
        for (const target of targets) {
          const sources = sourcesOf(recipe, catalog, node.id, target);
          assert.isAtMost(sources.length, sourceCap);
          for (const source of sources) {
            const result = validate(withSource(recipe, node, target, source.binding), catalog);
            const at = `${id} ${node.id} ${JSON.stringify(target)} ${source.label}`;
            if (source.fit._tag === "No") {
              // What does not fit is what the validator refuses for its wiring, or earlier.
              refused += 1;
              assert.isTrue(Result.isFailure(result), at);
              assert.include(
                ["Wiring", "Structure"],
                Result.isFailure(result) ? result.failure._tag : "",
                at,
              );
              continue;
            }
            fitting += 1;
            const verdict = source.fit.verdict;
            if (verdict._tag === "Holds") {
              assert.isTrue(Result.isSuccess(result), at);
            } else if (verdict._tag === "Fails") {
              assert.strictEqual(Result.isFailure(result) && result.failure._tag, "Invariants", at);
              assert.isAbove(verdict.rules.length, 0, at);
            } else if (verdict._tag === "NotRun") {
              assert.strictEqual(
                Result.isFailure(result) && result.failure._tag,
                verdict.stage,
                at,
              );
            }
          }
        }
      }
    }
    assert.isAbove(fitting, 20);
    assert.isAbove(refused, 100);
  });

  it("keeps a source the checks would fail apart from one they hold with", () => {
    // The drill's `restore` writes into the temporary database. Writing into production instead
    // fits its type, and two checks then fail: the drill's own, that production is never
    // written, and the one every recipe has, since the import has no undo and no approval.
    const sources = sourcesOf(drill, catalog, step("restore"), {
      _tag: "Input",
      input: name("into"),
    });
    const production = sources.find((source) => source.label === "production")?.fit;
    assert.deepStrictEqual(production, {
      _tag: "Fits",
      verdict: { _tag: "Fails", rules: ["IrreversibleOnlyAfterApproval", "NeverWritten"] },
    });
    assert.deepStrictEqual(sources.find((source) => source.label === "createTemp.database")?.fit, {
      _tag: "Fits",
      verdict: { _tag: "Holds" },
    });
    assert.isDefined(checkArchive);
  });

  it("reads a literal's text as a value of the input's type, or not at all", () => {
    assert.strictEqual(literalOf({ _tag: "Text" }, "restore-drill"), "restore-drill");
    assert.strictEqual(literalOf({ _tag: "Integer" }, "50"), 50);
    assert.strictEqual(literalOf({ _tag: "Integer" }, "fifty"), undefined);
    assert.strictEqual(literalOf({ _tag: "Integer" }, "1.5"), undefined);
    assert.strictEqual(literalOf({ _tag: "Boolean" }, "true"), true);
    assert.deepStrictEqual(literalOf({ _tag: "List", item: { _tag: "Text" } }, '["a"]'), ["a"]);
    assert.strictEqual(literalOf({ _tag: "List", item: { _tag: "Text" } }, "[1]"), undefined);
  });
});

describe("the blocks a step could use", () => {
  it("puts those that fit first, and says what the rest lack", () => {
    const choices = blockChoices(drill, catalog, { _tag: "After", step: step("verify") }, "");
    assert.lengthOf(choices, catalog.length);
    const firstNo = choices.findIndex((choice) => !choice.fits);
    assert.isAbove(firstNo, 0);
    assert.isTrue(choices.slice(firstNo).every((choice) => !choice.fits));
    // The drill has a database to give, and no bucket.
    const says = new Map(choices.map((choice) => [choice.key, choice.says]));
    assert.strictEqual(says.get("d1.destroyDatabase@2"), "fits");
    assert.strictEqual(
      says.get("archive.checkReplay@1"),
      "nothing here gives a cloudflare.r2.bucket",
    );
    // Before the first step nothing has been exported yet.
    const first = blockChoices(drill, catalog, { _tag: "FirstInMain" }, "");
    assert.isFalse(first.find((choice) => choice.key === "d1.importExport@1")?.fits);
    assert.isTrue(choices.find((choice) => choice.key === "d1.importExport@1")?.fits);
  });

  it("filters by a block's id, its title and what it takes", () => {
    const found = blockChoices(drill, catalog, { _tag: "FirstInMain" }, "bucket");
    assert.isAbove(found.length, 0);
    assert.isBelow(found.length, catalog.length);
    assert.include(
      found.map((choice) => choice.key),
      "archive.checkReplay@1",
    );
  });
});

describe("what is kept of a draft", () => {
  it("is kept by the catalog too: another catalog is asked again", () => {
    assert.isTrue(Result.isSuccess(checkedOf(drill, catalog)));
    assert.strictEqual(checkedOf(drill, catalog), checkedOf(drill, catalog));
    // The same draft against a catalog without its blocks does not hold.
    assert.isTrue(Result.isFailure(checkedOf(drill, [])));
    const target = { _tag: "Input" as const, input: name("into") };
    assert.isAbove(sourcesOf(drill, catalog, step("restore"), target).length, 0);
    assert.lengthOf(sourcesOf(drill, [], step("restore"), target), 0);
    assert.isAbove(sourcesOf(drill, catalog, step("restore"), target).length, 0);
  });
});

describe("the checks in the bar's words", () => {
  it("says they hold, fail, or have not run", () => {
    assert.deepStrictEqual(checksWords(checkedOf(drill, catalog), drill, 5), {
      holds: true,
      says: "5 checks hold",
    });
    const draft = drillWithCheck();
    assert.deepStrictEqual(checksWords(checkedOf(draft, catalog), draft, 5), {
      holds: false,
      says: "1 wiring problem · the checks have not run",
    });
    const without = { ...drill, finally: drill.finally.filter((id) => id !== "destroyTemp") };
    const removed = {
      ...without,
      nodes: without.nodes.filter((node) => node.id !== "destroyTemp"),
    };
    assert.deepStrictEqual(checksWords(checkedOf(removed, catalog), removed, 5), {
      holds: false,
      says: "2 checks fail",
    });
  });
});
