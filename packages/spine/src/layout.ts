import type { BlockSpec, EdgeTarget, Outcome, Recipe, Step, StepId } from "@aemeth/core";
import { columnsIn, textWidth, wrap } from "./text";

// The spine: a recipe drawn as step cards on one line, with each step's way out in a lane on the
// right, every ending as a terminal, and `finally` under a divider (design decisions 67 and 68).
// This file is the whole layout, as plain data: every position and size is a number worked out
// here from the recipe, its blocks and the type's fixed width, never from a page (M3 decision
// 10). Whatever draws it (the app, a script, a page with no engine) draws the same picture.

/** The sizes the layout is built from, in pixels. */
export const sizes = {
  /** A card on the spine, and one in the lane. */
  cardWidth: 500,
  laneCardWidth: 360,
  /** A card with up to two lines of what it touches. */
  cardHeight: 52,
  /** One line of the small text: what a card touches, a note, a terminal. */
  line: 17,
  fontSize: 12,
  /** Between a card and the next thing under it. */
  gap: 8,
  /** A section's heading. */
  head: 24,
  /** From a card's edge to the line its way out turns down or up on, and from there to its target. */
  stub: 44,
  arrow: 22,
  /** A terminal, and a reference to a step drawn elsewhere. */
  terminal: 28,
  /** The editor's "+ Add a step" under a section's cards. */
  add: 28,
  /** Where the spine's own line runs, and how far an ending under it is set in. */
  rail: 38,
  inset: 14,
  /** Inside a card, on each side, and above a note. */
  pad: 12,
  notePad: 10,
  /** Above the divider over `finally`, and under it. */
  divider: 12,
} as const;

export type Box = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type Line = {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
};

/** How a run's main path ends. A cancel is an ending no edge leads to: it lands between steps. */
export type Ending =
  | { readonly result: "Succeeded" }
  | { readonly result: "Failed"; readonly undo: "Run" | "Skip" }
  | { readonly result: "Cancelled" };

/** One step, placed once. */
export type Card = Box & {
  readonly step: StepId;
  /** Its place in the order the cards are read in: the spine, then the lane, then `finally`. */
  readonly number: number;
  readonly place: "Main" | "Lane" | "Finally";
  readonly use: Step;
  /** The block's declaration, if the catalog given has it. */
  readonly block: BlockSpec | undefined;
  /** How tall the card is without its note: where its ways out leave from. */
  readonly base: number;
  /** The note under it, already broken into the lines that fit. */
  readonly note: ReadonlyArray<string>;
  /** How many failures and denials lead to it, for a card in the lane. */
  readonly from: number;
};

/** An ending, drawn where the ways that reach it arrive. */
export type Terminal = Box & {
  readonly key: string;
  readonly ending: Ending;
  readonly text: string;
  /** What follows the ending, said smaller: "Undo · Finally". */
  readonly sub: string;
};

/** A way out that leads to a step drawn elsewhere: its name, where the card would not fit twice. */
export type Join = Box & { readonly key: string; readonly to: StepId; readonly text: string };

export type WayTarget =
  | { readonly _tag: "Card"; readonly step: StepId }
  | { readonly _tag: "Terminal"; readonly key: string }
  | { readonly _tag: "Join"; readonly key: string };

/** One way out of a step: where the run goes after the step ends with the outcome. */
export type Way = {
  /** `step/outcome`. */
  readonly key: string;
  readonly from: StepId;
  readonly outcome: Outcome;
  /** Whether the recipe has an edge for it. A way with none is the default, drawn dashed. */
  readonly explicit: boolean;
  readonly to: WayTarget;
  /** What to draw for it. Nothing between two cards of the spine: its own line joins them. */
  readonly lines: ReadonlyArray<Line>;
  /** The tip of its arrowhead, which points right. */
  readonly tip: { readonly x: number; readonly y: number } | undefined;
  readonly label: { readonly x: number; readonly y: number; readonly text: string } | undefined;
};

/** What the layout is for: a recipe to read, or a draft in the editor. */
export type LayoutMode = "Read" | "Edit";

/** A part of the drawing that has a heading. */
export type Section = "Main" | "Finally" | "Unreached";

export type SpineLayout = {
  readonly width: number;
  readonly height: number;
  /**
   * The headings: "Main path" and, if the recipe has `finally` steps, "Finally". For the editor
   * "Finally" is always there, and "Unreached" is over the failure paths nothing leads to.
   */
  readonly heads: ReadonlyArray<Box & { readonly section: Section }>;
  /** For the editor: where "+ Add a step" goes, under the cards of each section. Empty otherwise. */
  readonly adds: ReadonlyArray<Box & { readonly section: "Main" | "Finally" }>;
  /** The rule over `finally`, if there is one. */
  readonly divider: Line | undefined;
  /** The spine's own line, behind the cards of each section. */
  readonly rails: ReadonlyArray<Line>;
  /** Every card, in the order of its number. */
  readonly cards: ReadonlyArray<Card>;
  readonly terminals: ReadonlyArray<Terminal>;
  readonly joins: ReadonlyArray<Join>;
  readonly ways: ReadonlyArray<Way>;
  /**
   * Steps the layout could not place: no edge reaches them from the start. The validator
   * refuses such a recipe, so this is empty for one that is valid; a draft may have some. For
   * the editor they are placed, under "Unreached", and this is empty.
   */
  readonly unplaced: ReadonlyArray<StepId>;
};

/** The key of the terminal a cancel ends at. */
export const cancelKey = "cancel";

/** The outcomes a step can end with, the one that goes on first. */
const outcomesOf = (block: BlockSpec | undefined): readonly [Outcome, Outcome] =>
  block?.kind === "Gate" ? ["Approved", "Denied"] : ["Succeeded", "Failed"];

const wayLabel = {
  Succeeded: "succeeds",
  Failed: "fails",
  Approved: "approved",
  Denied: "denied",
} as const satisfies Record<Outcome, string>;

type Words = { readonly text: string; readonly sub: string };

const endingText = (ending: Ending, hasFinally: boolean): Words => {
  const after = (parts: ReadonlyArray<string>) =>
    [...parts, ...(hasFinally ? ["Finally"] : [])].join(" · ");
  switch (ending.result) {
    case "Succeeded":
      return { text: "ends, succeeded", sub: "" };
    case "Cancelled":
      return { text: "ends, canceled", sub: after(["between steps", "Undo"]) };
    case "Failed":
      return {
        text: "ends, failed",
        sub: after([ending.undo === "Run" ? "Undo" : "undo skipped"]),
      };
  }
};

const endingOf = (to: Exclude<EdgeTarget, { readonly _tag: "Step" }>): Ending =>
  to.result === "Succeeded" ? { result: "Succeeded" } : { result: "Failed", undo: to.undo };

/** A terminal's width: its icon, its two texts and its padding. */
const pillWidth = (text: string, sub: string): number =>
  Math.ceil(
    textWidth(sub === "" ? text : `${text} · ${sub}`, sizes.fontSize) + 14 + 8 + 2 * sizes.pad + 2,
  );

/** How many lines of what it touches a card shows: one for each declared effect, at least one. */
const effectLines = (block: BlockSpec | undefined): number =>
  block === undefined || block.kind === "Gate" ? 1 : Math.max(1, block.effects.length);

const baseHeight = (block: BlockSpec | undefined): number =>
  Math.max(sizes.cardHeight, 18 + effectLines(block) * sizes.line);

/** Where a step goes on an outcome, and whether the recipe says so with an edge. */
type Leads = { readonly to: EdgeTarget; readonly explicit: boolean };

/** What was drawn for a way out: how tall it is, and the height its arrow arrives at. */
type Drawn = { readonly target: WayTarget; readonly height: number; readonly anchor: number };

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * Lays a recipe out. `notes` puts a note under a step's card, which the layout breaks into lines
 * and makes room for.
 *
 * It never fails: a step whose block the catalog lacks is drawn without one, an edge to a step
 * that does not exist or is drawn already is a reference to it by name, and a step nothing
 * reaches is listed in `unplaced`.
 *
 * The mode `"Edit"` lays it out for the editor (M4 Part D): room for "+ Add a step" under the main path
 * and under `finally`, which then always has its heading, and the steps nothing reaches drawn
 * in the lane under a heading of their own, since a failure path that nothing leads to is kept
 * (M4 decision 22).
 */
export const layoutOf = (
  recipe: Recipe,
  blocks: ReadonlyArray<BlockSpec>,
  notes: ReadonlyMap<string, string> = new Map(),
  mode: LayoutMode = "Read",
): SpineLayout => {
  const editing = mode === "Edit";
  const steps = new Map<StepId, Step>();
  for (const node of recipe.nodes) {
    if (!steps.has(node.id)) {
      steps.set(node.id, node);
    }
  }
  const inFinally = new Set<StepId>(recipe.finally);
  const hasFinally = recipe.finally.some((id) => steps.has(id));
  const blockOf = (step: Step): BlockSpec | undefined =>
    blocks.find((block) => block.id === step.block && block.version === step.version);

  /** Where a step goes on an outcome: its edge, or the default (M1 decision 15). */
  const targetOf = (from: StepId, on: Outcome): Leads => {
    const edge = recipe.edges.find((each) => each.from === from && each.on === on);
    if (edge !== undefined) {
      return { to: edge.to, explicit: true };
    }
    return on === "Succeeded" || on === "Approved"
      ? { to: { _tag: "End", result: "Succeeded" }, explicit: false }
      : { to: { _tag: "End", result: "Failed", undo: "Run" }, explicit: false };
  };

  const cards: Array<Mutable<Card>> = [];
  const terminals: Array<Terminal> = [];
  const joins: Array<Join> = [];
  const ways: Array<Way> = [];
  const placed = new Set<StepId>();
  let right: number = sizes.cardWidth;

  const card = (use: Step, place: Card["place"], x: number, y: number, number: number) => {
    const block = blockOf(use);
    const width = place === "Lane" ? sizes.laneCardWidth : sizes.cardWidth;
    // What is left of the card inside its padding and its two edges.
    const note = wrap(
      notes.get(use.id) ?? "",
      columnsIn(width - 2 * sizes.pad - 2, sizes.fontSize),
    );
    const base = baseHeight(block);
    const made: Mutable<Card> = {
      x,
      y,
      width,
      height: base + (note.length === 0 ? 0 : sizes.notePad + note.length * sizes.line),
      step: use.id,
      number,
      place,
      use,
      block,
      base,
      note,
      from: 0,
    };
    cards.push(made);
    right = Math.max(right, x + width);
    return made;
  };

  const terminal = (key: string, ending: Ending, x: number, y: number): WayTarget => {
    const words = endingText(ending, hasFinally);
    const width = pillWidth(words.text, words.sub);
    terminals.push({ key, ending, ...words, x, y, width, height: sizes.terminal });
    right = Math.max(right, x + width);
    return { _tag: "Terminal", key };
  };

  const join = (key: string, to: StepId, x: number, y: number): WayTarget => {
    const text = `to ${to}`;
    const width = Math.ceil(textWidth(text, sizes.fontSize) + 2 * sizes.pad + 2);
    joins.push({ key, to, text, x, y, width, height: sizes.terminal });
    right = Math.max(right, x + width);
    return { _tag: "Join", key };
  };

  /** Whether a target is a step that gets its card here: one that exists and is not drawn yet. */
  const cardFor = (to: EdgeTarget): Step | undefined => {
    if (to._tag !== "Step" || placed.has(to.id) || inFinally.has(to.id)) {
      return undefined;
    }
    return steps.get(to.id);
  };

  // The spine: the steps the run takes while everything goes on, from the start.
  const chain: Array<Step> = [];
  for (let at = steps.get(recipe.start); at !== undefined;) {
    if (placed.has(at.id) || inFinally.has(at.id)) {
      break;
    }
    placed.add(at.id);
    chain.push(at);
    const next = targetOf(at.id, outcomesOf(blockOf(at))[0]).to;
    at = next._tag === "Step" ? steps.get(next.id) : undefined;
  }
  let laneNumber = chain.length;

  /**
   * Draws what a way out leads to, with its top at `y`: a terminal, a reference, or a card with
   * its own ways out under it. Gives back how tall that was and the height its arrow arrives at.
   */
  const draw = (key: string, to: EdgeTarget, x: number, y: number): Drawn => {
    const use = cardFor(to);
    if (use === undefined) {
      const target =
        to._tag === "Step" ? join(key, to.id, x, y) : terminal(key, endingOf(to), x, y);
      return { target, height: sizes.terminal, anchor: y + sizes.terminal / 2 };
    }
    placed.add(use.id);
    laneNumber += 1;
    const made = card(use, "Lane", x, y, laneNumber);
    const elbow = x + 20;
    const inner = elbow + sizes.stub + sizes.arrow;
    let below = y + made.height + sizes.gap;
    for (const outcome of outcomesOf(made.block)) {
      const next = targetOf(use.id, outcome);
      const wayKey = `${use.id}/${outcome}`;
      const drawn = draw(wayKey, next.to, inner, below);
      ways.push({
        key: wayKey,
        from: use.id,
        outcome,
        explicit: next.explicit,
        to: drawn.target,
        lines: [
          { x1: elbow, y1: y + made.height, x2: elbow, y2: drawn.anchor },
          { x1: elbow, y1: drawn.anchor, x2: inner - 6, y2: drawn.anchor },
        ],
        tip: { x: inner - 1, y: drawn.anchor },
        label: { x: elbow + 8, y: drawn.anchor - 4, text: wayLabel[outcome] },
      });
      below += drawn.height + sizes.gap;
    }
    return {
      target: { _tag: "Card", step: use.id },
      height: below - sizes.gap - y,
      anchor: y + made.base / 2,
    };
  };

  // The main path: its cards in groups of neighbors whose way out is the same, each group with
  // one line to one target (design decision 68).
  let y: number = sizes.head;
  const bus = sizes.cardWidth + sizes.stub;
  const lane = bus + sizes.arrow;
  let laneFloor = y;
  type Out = { readonly outcome: Outcome; readonly to: EdgeTarget; readonly explicit: boolean };
  const outOf = (use: Step): Out => {
    const outcome = outcomesOf(blockOf(use))[1];
    return { outcome, ...targetOf(use.id, outcome) };
  };
  const sameOut = (a: Out, b: Out) =>
    a.outcome === b.outcome &&
    a.explicit === b.explicit &&
    JSON.stringify(a.to) === JSON.stringify(b.to);

  for (let index = 0; index < chain.length;) {
    const first = chain[index];
    if (first === undefined) {
      break;
    }
    const out = outOf(first);
    const group: Array<Mutable<Card>> = [];
    while (index < chain.length) {
      const use = chain[index];
      if (use === undefined || !sameOut(out, outOf(use))) {
        break;
      }
      group.push(card(use, "Main", 0, y, index + 1));
      y += (group.at(-1)?.height ?? 0) + sizes.gap;
      index += 1;
    }
    const mids = group.map((each) => each.y + each.base / 2);
    const middle = ((mids[0] ?? 0) + (mids.at(-1) ?? 0)) / 2;
    const use = cardFor(out.to);
    const lead = use === undefined ? sizes.terminal / 2 : baseHeight(blockOf(use)) / 2;
    const top = Math.max(middle - lead, laneFloor);
    const groupKey = `${first.id}/${out.outcome}`;
    const drawn = draw(groupKey, out.to, lane, top);
    for (const [at, each] of group.entries()) {
      const mid = mids[at] ?? 0;
      ways.push({
        key: `${each.step}/${out.outcome}`,
        from: each.step,
        outcome: out.outcome,
        explicit: out.explicit,
        to: drawn.target,
        lines: [
          { x1: sizes.cardWidth, y1: mid, x2: bus, y2: mid },
          { x1: bus, y1: mid, x2: bus, y2: drawn.anchor },
          { x1: bus, y1: drawn.anchor, x2: lane - 6, y2: drawn.anchor },
        ],
        tip: { x: lane - 1, y: drawn.anchor },
        label: { x: sizes.cardWidth + 8, y: mid - 4, text: wayLabel[out.outcome] },
      });
    }
    laneFloor = top + drawn.height + sizes.gap;
    y = Math.max(y, laneFloor);
  }

  const heads: Array<SpineLayout["heads"][number]> = [
    { section: "Main", x: 0, y: 0, width: sizes.cardWidth, height: sizes.head },
  ];
  const adds: Array<SpineLayout["adds"][number]> = [];

  // For the editor, the steps nothing reaches: each chain of them from its first step, in the
  // lane under the failure paths that are led to. A step of a loop among them starts one too.
  if (editing) {
    const loose = () =>
      [...steps.values()].filter((use) => !placed.has(use.id) && !inFinally.has(use.id));
    const ledTo = new Set(
      loose().flatMap((use) =>
        recipe.edges.flatMap((edge) =>
          edge.from === use.id && edge.to._tag === "Step" ? [edge.to.id] : [],
        ),
      ),
    );
    const firsts = [...loose().filter((use) => !ledTo.has(use.id)), ...loose()];
    let top = laneFloor;
    for (const use of firsts) {
      if (placed.has(use.id)) {
        continue;
      }
      if (!heads.some((head) => head.section === "Unreached")) {
        heads.push({
          section: "Unreached",
          x: lane,
          y: top,
          width: sizes.laneCardWidth,
          height: sizes.head,
        });
        top += sizes.head;
      }
      top +=
        draw(`unreached/${use.id}`, { _tag: "Step", id: use.id }, lane, top).height + sizes.gap;
    }
    laneFloor = top;
    adds.push({ section: "Main", x: 0, y, width: sizes.cardWidth, height: sizes.add });
    y = Math.max(y + sizes.add + sizes.gap, laneFloor);
  }

  // The spine's steps lead one to the next, and the last one to the main path's ending, under
  // it. Beside that ending is the one no edge leads to: a cancel, which lands between steps.
  const rails: Array<Line> = [];
  for (const [at, use] of chain.entries()) {
    const outcome = outcomesOf(blockOf(use))[0];
    const next = targetOf(use.id, outcome);
    const following = chain[at + 1];
    const key = `${use.id}/${outcome}`;
    const plain = { key, from: use.id, outcome, explicit: next.explicit } as const;
    if (following !== undefined) {
      ways.push({
        ...plain,
        to: { _tag: "Card", step: following.id },
        lines: [],
        tip: undefined,
        label: undefined,
      });
    } else {
      const target =
        next.to._tag === "Step"
          ? join(key, next.to.id, sizes.inset, y)
          : terminal(key, endingOf(next.to), sizes.inset, y);
      ways.push({ ...plain, to: target, lines: [], tip: undefined, label: undefined });
    }
  }
  const firstCard = cards.find((each) => each.place === "Main");
  if (firstCard !== undefined) {
    rails.push({ x1: sizes.rail, y1: firstCard.y, x2: sizes.rail, y2: y });
  }
  // A draft with no main path has no ending yet: the editor draws only where a step is added.
  if (!editing || chain.length > 0) {
    terminal(cancelKey, { result: "Cancelled" }, lane, y);
    y += sizes.terminal + sizes.gap;
  }

  // `finally`, under its divider: the steps that run after any ending, in order.
  let divider: Line | undefined;
  let number = laneNumber;
  if (hasFinally || editing) {
    y += sizes.divider;
    divider = { x1: 0, y1: y, x2: right, y2: y };
    y += sizes.divider;
    heads.push({ section: "Finally", x: 0, y, width: sizes.cardWidth, height: sizes.head });
    y += sizes.head;
    const top = y;
    for (const id of recipe.finally) {
      const use = steps.get(id);
      if (use !== undefined && !placed.has(id)) {
        placed.add(id);
        number += 1;
        y += card(use, "Finally", 0, y, number).height + sizes.gap;
      }
    }
    if (y > top) {
      rails.push({ x1: sizes.rail, y1: top, x2: sizes.rail, y2: y - sizes.gap });
    }
    if (editing) {
      adds.push({ section: "Finally", x: 0, y, width: sizes.cardWidth, height: sizes.add });
      y += sizes.add + sizes.gap;
    }
  }

  const stepOf = (to: WayTarget): StepId | undefined =>
    to._tag === "Card"
      ? to.step
      : to._tag === "Join"
        ? joins.find((each) => each.key === to.key)?.to
        : undefined;
  for (const each of cards) {
    each.from = ways.filter(
      (way) =>
        stepOf(way.to) === each.step && (way.outcome === "Failed" || way.outcome === "Denied"),
    ).length;
  }
  return {
    width: right,
    height: y - sizes.gap,
    heads,
    adds,
    divider: divider === undefined ? undefined : { ...divider, x2: right },
    rails,
    cards: cards.toSorted((a, b) => a.number - b.number),
    terminals,
    joins,
    ways,
    unplaced: [...steps.keys()].filter((id) => !placed.has(id)),
  };
};
