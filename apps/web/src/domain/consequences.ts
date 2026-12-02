import type { BlockSpec, RunResult, ValidRecipe } from "@aemeth/core";
import { Option, Schema } from "effect";
import { checkedOf, wordsOfName } from "./gate";
import type { GateList } from "./gate";
import { code, plural, Segment, text } from "./preview";
import type { Timeline, TimelineRow } from "./timeline";

// What a step would do, in words (decision 0013: consequences before commitment). Every sentence
// is written from a block's declaration and from the rows `timelineOf` marks for a decision not
// yet made: nothing here says what a block's name suggests.

/** One sentence, in pieces: words, and names set as code. */
export const Line = Schema.Array(Segment);
export type Line = typeof Line.Type;

const lifetimeWords = {
  Temporary: ", which this run must destroy",
  Expiring: ", which expires by itself",
  Durable: ", which is kept",
} as const;

const sentence = (words: string): string => (/[.!?]$/u.test(words) ? words : `${words}.`);

const joined = (parts: ReadonlyArray<string>): string =>
  parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;

/** One declared effect, as a clause. */
const effectWords = (effect: BlockSpec["effects"][number]): string => {
  switch (effect._tag) {
    case "Reads":
      return `reads its ${wordsOfName(effect.input)}`;
    case "Writes":
      return `changes its ${wordsOfName(effect.input)}`;
    case "Destroys":
      return `destroys its ${wordsOfName(effect.input)}`;
    case "Creates":
      return `creates ${wordsOfName(effect.output)}${lifetimeWords[effect.lifetime]}`;
    case "Records":
      return "writes this run's record in Aemeth";
  }
};

/** What a block does, as its declaration says it, without a capital: "destroys its stack". */
const doing = (block: BlockSpec): string => {
  if (block.kind === "Gate") {
    return "changes nothing: it shows its inputs to a person and waits";
  }
  const parts = block.effects.map(effectWords);
  return parts.length === 0 ? "touches nothing" : joined(parts);
};

/** How a block is undone, as its declaration says it. */
const undoing = (block: BlockSpec): string => {
  switch (block.undo._tag) {
    case "Undo":
      return `Undone by ${block.undo.block} if the run fails after it.`;
    case "NoUndo":
      return `It cannot be undone. ${sentence(block.undo.reason)}`;
    case "NothingToUndo":
      return "Nothing to undo.";
  }
};

/** Whether what the block does cannot be taken back. */
const irreversible = (block: BlockSpec): boolean =>
  block.undo._tag === "NoUndo" &&
  block.effects.some((effect) => effect._tag === "Writes" || effect._tag === "Destroys");

/** What a block declares, for the step inspector: "Destroys its stack. It cannot be undone. …". */
export const declares = (block: BlockSpec): string => {
  const does = doing(block);
  const first = `${does.slice(0, 1).toUpperCase()}${does.slice(1)}.`;
  return block.kind === "Gate" ? `A gate. ${first}` : `${first} ${undoing(block)}`;
};

const resultWords = {
  Succeeded: "succeeded",
  Failed: "failed",
  Cancelled: "canceled",
  NeedsAttention: "needing attention",
} as const satisfies Record<RunResult, string>;

/** How many of a gate's checked values a row would run over, if its for-each is over one of the lists. */
export const takes = (
  valid: ValidRecipe,
  row: TimelineRow,
  gate: string,
  lists: ReadonlyArray<GateList>,
  checked: ReadonlyArray<string>,
): { readonly list: GateList; readonly count: number } | undefined => {
  const step = [...valid.resolved.main, ...valid.resolved.finally].find(
    (each) => each.step.id === row.step,
  );
  const over = step === undefined ? undefined : Option.getOrUndefined(step.forEach)?.over;
  if (
    row.phase !== "Main" ||
    over === undefined ||
    (over._tag !== "StepOutput" && over._tag !== "OptionalStepOutput") ||
    over.step !== gate
  ) {
    return undefined;
  }
  const list = lists.find((each) => each.output === over.output);
  return list === undefined ? undefined : { list, count: checkedOf(list, checked).length };
};

/**
 * What an answer to an open gate would do, from the timeline that previews it. `choice` says
 * whether the gate has lists, so that what is left unchecked is not touched, and `irreversible`
 * whether any step the answer would start cannot be undone.
 */
export const AnswerWords = Schema.Struct({
  lines: Schema.Array(Line),
  choice: Schema.Boolean,
  irreversible: Schema.Boolean,
});
export type AnswerWords = typeof AnswerWords.Type;

/**
 * What approving would do: each step the approval would start, with how many of the checked
 * values it runs over, and how the run then ends.
 */
export const approvalWords = (
  valid: ValidRecipe,
  preview: Timeline,
  gate: string,
  lists: ReadonlyArray<GateList>,
  checked: ReadonlyArray<string>,
): AnswerWords => {
  const would = preview.rows.filter((row) => row.standing._tag === "WouldRun");
  const active = would.filter((row) => takes(valid, row, gate, lists, checked)?.count !== 0);
  const lines = would.map((row): Line => {
    const taken = takes(valid, row, gate, lists, checked);
    if (taken === undefined) {
      return [code(row.step), text(` ${doing(row.block)}. ${undoing(row.block)}`)];
    }
    const under = wordsOfName(taken.list.input);
    return taken.count === 0
      ? [code(row.step), text(` has nothing to do: nothing is checked under ${under}.`)]
      : [
          code(row.step),
          text(
            ` ${doing(row.block)}, once for each of the ${taken.count} checked under ${under}. ${undoing(row.block)}`,
          ),
        ];
  });
  return {
    lines: [...lines, [text(`Then the run ends as ${resultWords[preview.ending.result]}.`)]],
    choice: lists.length > 0,
    irreversible: active.some((row) => irreversible(row.block)),
  };
};

/** Rows by name, as a phrase: "a, b and c". An undo is "undo of a". */
const named = (rows: ReadonlyArray<TimelineRow>): Line =>
  rows.flatMap((row, index) => [
    ...(index === 0 ? [] : [text(index === rows.length - 1 ? " and " : ", ")]),
    code(row.phase === "Undo" ? `undo of ${row.step}` : row.step),
  ]);

/** Rows by their steps alone: "a, b and c". */
const stepsOf = (rows: ReadonlyArray<TimelineRow>): Line =>
  rows.flatMap((row, index) => [
    ...(index === 0 ? [] : [text(index === rows.length - 1 ? " and " : ", ")]),
    code(row.step),
  ]);

/** What denying would do: what no longer runs, what still does, and how the run ends. */
export const denialWords = (preview: Timeline): AnswerWords => {
  const wont = preview.rows.filter((row) => row.standing._tag === "WouldNotRun");
  const still = preview.rows.filter((row) => row.standing._tag === "WouldRun");
  return {
    lines: [
      wont.length === 0
        ? [text(`The run ends as ${resultWords[preview.ending.result]}.`)]
        : [
            ...named(wont),
            text(
              ` ${wont.length === 1 ? "does" : "do"} not run, and the run ends as ${resultWords[preview.ending.result]}.`,
            ),
          ],
      ...(still.length === 0
        ? []
        : [[...named(still), text(` still ${still.length === 1 ? "runs" : "run"}.`)]]),
    ],
    choice: false,
    irreversible: false,
  };
};

/**
 * What a cancel would do, from the timeline that previews it: what finishes, what never starts,
 * what is undone and what still runs.
 */
export const cancelWords = (preview: Timeline): ReadonlyArray<Line> => {
  const current = preview.rows.find((row) => row.standing._tag === "Current");
  const would = preview.rows.filter((row) => row.standing._tag === "WouldRun");
  const undone = would.filter((row) => row.phase === "Undo");
  const after = would.filter((row) => row.phase === "Finally");
  const first: ReadonlyArray<Line> =
    current === undefined
      ? [[text("No step is running. No further step of the main path starts.")]]
      : current.block.kind === "Gate"
        ? [
            [
              text("The run is waiting at "),
              code(current.step),
              text(
                ". Canceling stops the whole run: nothing after the gate runs on the main path, and it ends as canceled.",
              ),
            ],
            [
              text(
                "To answer the gate, go back and deny it. A denial is a decision recorded on the gate, and the run ends as failed.",
              ),
            ],
          ]
        : [[code(current.step), text(" is running and will finish. No step after it starts.")]];
  return [
    ...first,
    undone.length === 0
      ? [text("Nothing is undone: no step that has succeeded has an undo.")]
      : [
          text(`${plural(undone.length, "step is", "steps are")} undone, in reverse order: `),
          ...stepsOf(undone),
          text("."),
        ],
    ...(after.length === 0
      ? []
      : [
          [
            text("In Finally, "),
            ...stepsOf(after),
            text(after.length === 1 ? " still runs." : " still run."),
          ],
        ]),
  ];
};
