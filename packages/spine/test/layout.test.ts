import { blockSpecs } from "@aemeth/blocks";
import { decodeRecipe, validateDocument } from "@aemeth/core";
import type { Path, ValidRecipe } from "@aemeth/core";
import { recipeFiles } from "@aemeth/recipes";
import { describe, expect, it } from "@effect/vitest";
import { Result } from "effect";
import { cancelKey, columnsIn, layoutOf, sizes, textWidth, wrap } from "../src/index";
import type { Box, SpineLayout, WayTarget } from "../src/index";

const catalog = Result.getOrThrow(blockSpecs);
const valids: ReadonlyArray<ValidRecipe> = recipeFiles.map((file) =>
  Result.getOrThrow(validateDocument(file, catalog)),
);
const valid = (id: string): ValidRecipe => {
  const found = valids.find((each) => each.recipe.id === id);
  if (found === undefined) {
    throw new Error(`No recipe file ${id}`);
  }
  return found;
};

/** The step a way leads to, through a reference if it is one. */
const stepOf = (layout: SpineLayout, to: WayTarget): string | undefined =>
  to._tag === "Card"
    ? to.step
    : to._tag === "Join"
      ? layout.joins.find((each) => each.key === to.key)?.to
      : undefined;

/** The terminal a path's main phase ends at, following the layout's own ways from the start. */
const endOf = (layout: SpineLayout, recipe: ValidRecipe, path: Path) => {
  if (path.main.result === "Cancelled") {
    return layout.terminals.find((each) => each.key === cancelKey);
  }
  let at: string | undefined = recipe.recipe.start;
  let last: WayTarget | undefined;
  for (const entry of path.entries) {
    if (entry.phase === "Main") {
      expect(entry.step).toBe(at);
      const way = layout.ways.find((each) => each.key === `${entry.step}/${entry.outcome}`);
      last = way?.to;
      at = last === undefined ? undefined : stepOf(layout, last);
    }
  }
  return last?._tag === "Terminal"
    ? layout.terminals.find((each) => each.key === last.key)
    : undefined;
};

const overlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Every box is made of numbers, lies inside the layout, and covers no other. */
const expectSound = (layout: SpineLayout) => {
  const boxes: ReadonlyArray<Box> = [
    ...layout.heads,
    ...layout.cards,
    ...layout.terminals,
    ...layout.joins,
  ];
  for (const box of boxes) {
    for (const size of [box.x, box.y, box.width, box.height]) {
      expect(Number.isFinite(size)).toBe(true);
    }
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(layout.width);
    expect(box.y + box.height).toBeLessThanOrEqual(layout.height);
  }
  for (const [index, a] of boxes.entries()) {
    for (const b of boxes.slice(index + 1)) {
      expect(overlap(a, b), `${JSON.stringify(a)} covers ${JSON.stringify(b)}`).toBe(false);
    }
  }
  const lines = [
    ...layout.rails,
    ...layout.ways.flatMap((way) => way.lines),
    ...(layout.divider === undefined ? [] : [layout.divider]),
  ];
  for (const line of lines) {
    for (const x of [line.x1, line.x2]) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(layout.width);
    }
    for (const y of [line.y1, line.y2]) {
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(layout.height);
    }
    // Every line is drawn straight across or straight down.
    expect(line.x1 === line.x2 || line.y1 === line.y2).toBe(true);
  }
};

describe("the spine's layout, over the seven recipe files", () => {
  it("places every step once, numbered in the order it is read", () => {
    expect(valids).toHaveLength(7);
    for (const each of valids) {
      const layout = layoutOf(each.recipe, catalog);
      expect(layout.cards.map((card) => card.step).toSorted()).toEqual(
        each.recipe.nodes.map((node) => node.id).toSorted(),
      );
      expect(layout.unplaced).toEqual([]);
      expect(layout.cards.map((card) => card.number)).toEqual(
        each.recipe.nodes.map((_, index) => index + 1),
      );
      expect(layout.cards.every((card) => card.block !== undefined)).toBe(true);
      expect(
        layout.cards.filter((card) => card.place === "Finally").map((card) => card.step),
      ).toEqual(each.recipe.finally);
    }
  });

  it("ends every one of the validator's paths at a terminal that says how it ends", () => {
    let walked = 0;
    for (const each of valids) {
      const layout = layoutOf(each.recipe, catalog);
      for (const path of each.paths) {
        expect(endOf(layout, each, path)?.ending).toEqual(path.main);
        walked += 1;
      }
    }
    expect(walked).toBe(269);
  });

  it("gives every size as a number, with no box outside the layout or over another", () => {
    for (const each of valids) {
      expectSound(layoutOf(each.recipe, catalog));
    }
  });

  it("makes room for a note under any card, however long", () => {
    for (const each of valids) {
      const plain = layoutOf(each.recipe, catalog);
      const note = "Step 2 of 5. Creates a temporary database, which this run must destroy. ";
      const noted = layoutOf(
        each.recipe,
        catalog,
        new Map(each.recipe.nodes.map((node, index) => [node.id, note.repeat(index + 1)])),
      );
      expectSound(noted);
      expect(noted.height).toBeGreaterThan(plain.height);
      for (const card of noted.cards) {
        expect(card.note.length).toBeGreaterThan(0);
        expect(card.height).toBe(card.base + sizes.notePad + card.note.length * sizes.line);
        for (const line of card.note) {
          expect(textWidth(line, sizes.fontSize)).toBeLessThanOrEqual(
            card.width - 2 * sizes.pad - 2,
          );
        }
      }
    }
  });

  it("draws one ending for neighbors that fail the same way, and one card for a shared handler", () => {
    const drill = layoutOf(valid("restore-drill").recipe, catalog);
    const fails = drill.ways.filter((way) => way.outcome === "Failed");
    expect(fails).toHaveLength(4);
    expect(new Set(fails.map((way) => JSON.stringify(way.to))).size).toBe(1);
    expect(fails.every((way) => !way.explicit)).toBe(true);
    // Its endings: failed with undo, succeeded, and a cancel.
    expect(drill.terminals.map((each) => each.ending.result).toSorted()).toEqual([
      "Cancelled",
      "Failed",
      "Succeeded",
    ]);

    const release = layoutOf(valid("gradual-release").recipe, catalog);
    const rollBack = release.cards.find((card) => card.step === "rollBack");
    expect(rollBack?.place).toBe("Lane");
    expect(rollBack?.from).toBe(6);
    expect(release.ways.find((way) => way.key === "rollBack/Succeeded")?.explicit).toBe(true);
    expect(release.terminals.find((each) => each.key === "rollBack/Succeeded")?.ending).toEqual({
      result: "Failed",
      undo: "Skip",
    });
    // A gate's denial is always drawn.
    expect(release.ways.find((way) => way.key === "approve/Denied")?.to._tag).toBe("Terminal");
  });
});

describe("the spine's layout, of a recipe that is not valid", () => {
  const drill = valid("restore-drill").recipe;
  const draft = Result.getOrThrow(
    decodeRecipe({
      ...drill,
      nodes: [
        ...drill.nodes,
        { _tag: "Step", id: "stray", block: "d1.exportDatabase", version: 1, inputs: {} },
        { _tag: "Step", id: "odd", block: "no.suchBlock", version: 9, inputs: {} },
      ],
      edges: [
        ...drill.edges,
        { from: "verify", on: "Succeeded", to: { _tag: "Step", id: "odd" } },
        { from: "odd", on: "Succeeded", to: { _tag: "Step", id: "export" } },
        { from: "odd", on: "Failed", to: { _tag: "Step", id: "nowhere" } },
      ],
    }),
  );

  it("draws what it can and lists what nothing reaches", () => {
    const layout = layoutOf(draft, catalog);
    expectSound(layout);
    expect(layout.unplaced).toEqual(["stray"]);
    expect(layout.cards.find((card) => card.step === "odd")?.block).toBeUndefined();
    // A cycle back to a step already drawn, and an edge to no step, are references by name.
    expect(layout.joins.map((each) => each.to).toSorted()).toEqual(["export", "nowhere"]);
  });
});

describe("the layout's text", () => {
  it("breaks text at its spaces into lines that fit, and cuts a word that cannot", () => {
    expect(wrap("", 10)).toEqual([]);
    expect(wrap("one two three", 7)).toEqual(["one two", "three"]);
    expect(wrap("one two three", 13)).toEqual(["one two three"]);
    expect(wrap("abcdefghij kl", 4)).toEqual(["abcd", "efgh", "ij", "kl"]);
    expect(wrap("  spaced   out  ", 20)).toEqual(["spaced out"]);
    expect(wrap("a b", 0)).toEqual(["a", "b"]);
  });

  it("measures by the face's advance", () => {
    expect(textWidth("abcde", 10)).toBe(30);
    expect(columnsIn(72, 12)).toBe(10);
    expect(columnsIn(1, 12)).toBe(1);
  });
});

describe("the layout for the editor", () => {
  const overlaps = (a: Box, b: Box): boolean =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  it("leaves a recipe's cards where they are and adds room to add a step under each section", () => {
    for (const { recipe } of valids) {
      const plain = layoutOf(recipe, catalog);
      const editing = layoutOf(recipe, catalog, new Map(), "Edit");
      expect(plain.adds).toEqual([]);
      expect(editing.adds.map((add) => add.section)).toEqual(["Main", "Finally"]);
      expect(editing.heads.map((head) => head.section)).toEqual(["Main", "Finally"]);
      expect(editing.unplaced).toEqual([]);
      // The main path and the lane are drawn as they were: only what is under them moves down.
      const kept = (layout: SpineLayout) =>
        layout.cards
          .filter((card) => card.place !== "Finally")
          .map(({ step, x, y, width, height }) => ({ step, x, y, width, height }));
      expect(kept(editing)).toEqual(kept(plain));
      const boxes: ReadonlyArray<Box> = [
        ...editing.cards,
        ...editing.adds,
        ...editing.terminals,
        ...editing.heads,
      ];
      for (const [index, a] of boxes.entries()) {
        for (const b of boxes.slice(index + 1)) {
          expect(overlaps(a, b), `${recipe.id}: ${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(
            false,
          );
        }
      }
      expect(editing.height).toBeGreaterThan(plain.height);
    }
  });

  it("draws a failure path nothing leads to, under a heading of its own", () => {
    const { recipe } = valid("gradual-release");
    const loose = {
      ...recipe,
      edges: recipe.edges.filter((edge) => !(edge.to._tag === "Step" && edge.to.id === "rollBack")),
    };
    expect(layoutOf(loose, catalog).unplaced).toEqual(["rollBack"]);
    const editing = layoutOf(loose, catalog, new Map(), "Edit");
    expect(editing.unplaced).toEqual([]);
    expect(editing.heads.map((head) => head.section)).toEqual(["Main", "Unreached", "Finally"]);
    const card = editing.cards.find((each) => each.step === "rollBack");
    const head = editing.heads.find((each) => each.section === "Unreached");
    expect(card?.place).toBe("Lane");
    expect(card?.from).toBe(0);
    expect(card?.x).toBe(head?.x);
    expect(card?.y).toBe((head?.y ?? 0) + sizes.head);
    // Its own way out is drawn, as any lane card's is.
    expect(editing.ways.some((way) => way.from === "rollBack")).toBe(true);
  });

  it("draws a recipe with no steps as two places to add one, and no ending", () => {
    const { recipe } = valid("restore-drill");
    const empty = { ...recipe, nodes: [], edges: [], finally: [], invariants: [] };
    const editing = layoutOf(empty, catalog, new Map(), "Edit");
    expect(editing.cards).toEqual([]);
    expect(editing.terminals).toEqual([]);
    expect(editing.adds.map((add) => add.section)).toEqual(["Main", "Finally"]);
    // Read-only, the same document is the lone ending Part A found.
    expect(layoutOf(empty, catalog).terminals.map((each) => each.key)).toEqual([cancelKey]);
  });
});
