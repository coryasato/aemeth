import { rowsOf } from "@aemeth/core";
import type {
  CheckRow,
  Hop,
  Name,
  Path,
  Place,
  Recipe,
  RuleName,
  SizeError,
  StepId,
  StructureError,
  ValidationFailure,
  ValidRecipe,
  WiringError,
} from "@aemeth/core";
import { Result } from "effect";
import { typeWords } from "./editor";
import { checksOf } from "./spine";
import type { Check } from "./spine";

// The checks drawer (M4 Part E, E1; design decisions 49 and 69): what the validator says of the
// draft, row by row, in words. A failure is of one stage, and every stage after it has not run:
// with a wiring problem the drawer says the checks have not run, never that they hold.

/** Where a problem is, for "Go to": the step, and the input of it if there is one. */
type GoTo = { readonly step: StepId; readonly input: Name | null };

/** A problem found before the invariants ran: what it is, in words, and where it is. */
type ProblemRow = {
  readonly key: string;
  readonly title: string;
  readonly says: string;
  readonly hint: string;
  readonly at: GoTo | null;
  /** What the card at fault says of it, in a few words. */
  readonly note: string;
};

/** A rule that does not hold, with the shortest path it fails on. */
type FailingRow = {
  readonly key: string;
  readonly rule: RuleName;
  readonly alwaysOn: boolean;
  readonly message: string;
  readonly count: number;
  readonly path: Path;
  /** The step the message names first: the card at fault. */
  readonly culprit: StepId | undefined;
};

/** What the drawer shows. */
export type Checked =
  | { readonly _tag: "Holds"; readonly checks: ReadonlyArray<Check> }
  | {
      readonly _tag: "Fails";
      readonly rows: ReadonlyArray<FailingRow>;
      /** The checks whose rule has no failing row. */
      readonly holding: ReadonlyArray<Check>;
    }
  | {
      readonly _tag: "NotRun";
      readonly stage: Exclude<ValidationFailure["_tag"], "Invariants">;
      readonly rows: ReadonlyArray<ProblemRow>;
      /** How many checks have not run. */
      readonly checks: number;
    };

const alwaysOnRules: ReadonlySet<RuleName> = new Set([
  "TemporaryCleanedUp",
  "IrreversibleOnlyAfterApproval",
]);

/**
 * The step a violation's message names first, which is the step at fault: core's rules name the
 * step that does what the rule forbids, or the one a declared rule is about, before any other.
 * A step is named after "step" or "the undo of" ("step createTemp creates temporary output
 * database, …", "output database of step createTemp …"), so a step whose id is also one of the
 * message's own words (`step`, `output`) is not taken for it.
 */
export const culpritOf = (message: string, steps: ReadonlyArray<StepId>): StepId | undefined => {
  for (const [, named] of message.matchAll(/\b(?:step|undo of) ([A-Za-z0-9]+)/gu)) {
    const found = steps.find((step) => step === named);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
};

const outcomeWords = {
  Succeeded: "succeeds",
  Failed: "fails",
  Approved: "is approved",
  Denied: "is denied",
} as const;

/** Where in the recipe a place is, in words. */
const placeWords = (place: Place): string => {
  switch (place._tag) {
    case "Start":
      return "the start";
    case "Finally":
      return "Finally";
    case "Edge":
      return `where ${place.from} goes when it ${outcomeWords[place.on]}`;
    case "Input":
      return `${place.step}'s ${place.input}`;
    case "ForEachOver":
      return `what ${place.step} runs for each item of`;
    case "Invariant":
      return `the check ${place.rule}`;
  }
};

const goToOf = (place: Place): GoTo | null => {
  switch (place._tag) {
    case "Edge":
      return { step: place.from, input: null };
    case "Input":
      return { step: place.step, input: place.input };
    case "ForEachOver":
      return { step: place.step, input: null };
    default:
      return null;
  }
};

const row = (
  key: string,
  title: string,
  says: string,
  at: GoTo | null,
  note: string,
  hint = "",
): ProblemRow => ({ key, title, says, hint, at, note });

const sizeRow = (error: SizeError, index: number): ProblemRow =>
  error._tag === "TooManyNodes"
    ? row(
        `${index}`,
        "Too many steps",
        `It has ${error.count} steps, and a recipe has at most ${error.cap}.`,
        null,
        "",
      )
    : row(
        `${index}`,
        "Too many ways in",
        `${error.count} ways lead into ${error.step}, and a step has at most ${error.cap}.`,
        { step: error.step, input: null },
        "too many ways in",
      );

const step = (id: StepId, input: Name | null = null): GoTo => ({ step: id, input });

const structureRow = (error: StructureError, index: number): ProblemRow => {
  const key = `${index}`;
  switch (error._tag) {
    case "DuplicateStepId":
      return row(
        key,
        "Two steps, one name",
        `Two steps are named ${error.step}.`,
        step(error.step),
        "its name is taken twice",
      );
    case "UnknownStep":
      return row(
        key,
        "No such step",
        `${placeWords(error.at)} names ${error.step}, and no step has that name.`,
        goToOf(error.at),
        `names ${error.step}, which is not a step`,
      );
    case "UnknownRecipeInput":
      return row(
        key,
        "No such input",
        `${placeWords(error.at)} takes the recipe input ${error.name}, which the recipe does not have.`,
        goToOf(error.at),
        `${error.name}: no such input`,
        "Add it in Details, or choose another source.",
      );
    case "UnknownStepOutput":
      return row(
        key,
        "No such output",
        `${placeWords(error.at)} takes ${error.step}.${error.output}, which ${error.step} does not give.`,
        goToOf(error.at),
        `${error.step}.${error.output}: no such output`,
      );
    case "UnknownBlock":
      return row(
        key,
        "No such block",
        `${error.step} runs ${error.block} v${error.version}, which the catalog does not have.`,
        step(error.step),
        "its block is not in the catalog",
      );
    case "UnknownUndoBlock":
      return row(
        key,
        "No such undo",
        `The undo of ${error.step}'s block is ${error.block} v${error.version}, which the catalog does not have.`,
        step(error.step),
        "its undo is not in the catalog",
      );
    case "UndoBlockIsGate":
      return row(
        key,
        "A gate as an undo",
        `The undo of ${error.step}'s block is the gate ${error.block} v${error.version}.`,
        step(error.step),
        "its undo is a gate",
      );
    case "DuplicateBlock":
      return row(
        key,
        "A block twice",
        `The catalog has ${error.block} v${error.version} twice.`,
        null,
        "",
      );
    case "InvariantGateIsNotGate":
      return row(
        key,
        "Not a gate",
        `${placeWords(error.at)} names ${error.step} as its gate, and ${error.step} is not one.`,
        step(error.step),
        "a check takes it for a gate",
        "Change the check in Details.",
      );
    case "BlockInconsistent":
      return row(
        key,
        "A block that contradicts itself",
        `The declaration of ${error.block} v${error.version} does not hold together (${error.problem._tag}).`,
        null,
        "",
      );
    case "UnknownBlockInput":
      return row(
        key,
        "No such input",
        `${error.step} gives ${error.input}, which its block does not take.`,
        step(error.step, error.input),
        `${error.input}: its block does not take it`,
      );
    case "StartIsFinally":
      return row(
        key,
        "Starts in Finally",
        `The run starts at ${error.step}, which is in Finally.`,
        step(error.step),
        "the run starts here, in Finally",
      );
    case "Unreachable":
      return row(
        key,
        "Nothing leads here",
        `Nothing leads to ${error.step}, so no run ever reaches it.`,
        step(error.step),
        "nothing leads here",
        "Point a step's failure at it, or remove it.",
      );
    case "FinallyStepHasEdge":
      return row(
        key,
        "A way out of Finally",
        `${error.step} is in Finally and leads to another step.`,
        step(error.step),
        "in Finally, with a way out",
      );
    case "FinallyStepRepeated":
      return row(
        key,
        "Twice in Finally",
        `${error.step} is in Finally twice.`,
        step(error.step),
        "twice in Finally",
      );
    case "FinallyStepUsesStepOutput":
      return row(
        key,
        "A value that may be missing",
        `${placeWords(error.at)} takes another step's output as if it were always made, and a Finally step runs whatever happened.`,
        goToOf(error.at) ?? step(error.step),
        "takes a value that may be missing",
      );
    case "FinallyStepIsGate":
      return row(
        key,
        "A gate in Finally",
        `${error.step} is a gate in Finally, where nothing can answer it.`,
        step(error.step),
        "a gate in Finally",
      );
    case "ForEachGate":
      return row(
        key,
        "A gate for each item",
        `${error.step} is a gate run for each item.`,
        step(error.step),
        "a gate for each item",
      );
    case "DuplicateEdge":
      return row(
        key,
        "Two ways out",
        `${error.from} has two ways out when it ${outcomeWords[error.on]}.`,
        step(error.from),
        `two ways out when it ${outcomeWords[error.on]}`,
      );
    case "OutcomeDoesNotFitKind":
      return row(
        key,
        "A way out it cannot take",
        `${error.from} is ${error.kind === "Gate" ? "a gate" : "a step that runs"}, and cannot be said to be ${outcomeWords[error.on].replace("is ", "")}.`,
        step(error.from),
        `cannot be ${outcomeWords[error.on].replace("is ", "")}`,
      );
    case "ForEachItemOutsideForEach":
      return row(
        key,
        "No item to take",
        `${placeWords(error.at)} takes "each item", and its step does not run for each item.`,
        goToOf(error.at),
        "takes an item, and runs once",
      );
  }
};

const wiringRow = (error: WiringError, index: number): ProblemRow => {
  const key = `${index}`;
  switch (error._tag) {
    case "RequiredInputNotBound":
      return row(
        key,
        "Input not set",
        `${error.step} needs ${error.input} and nothing is given to it.`,
        { step: error.step, input: error.input },
        `${error.input}: not set`,
        "Choose where it comes from.",
      );
    case "TypeMismatch":
      return row(
        key,
        "Wrong type",
        `${placeWords(error.at)} takes ${typeWords(error.expected)} and is given ${typeWords(error.actual)}.`,
        goToOf(error.at),
        `${error.at._tag === "Input" ? error.at.input : "each item of"}: wrong type`,
        `Give it ${typeWords(error.expected)}.`,
      );
    case "LiteralDoesNotFit":
      return row(
        key,
        "Wrong value",
        `What is written for ${error.step}'s ${error.input} is not ${typeWords(error.expected)}.`,
        { step: error.step, input: error.input },
        `${error.input}: wrong value`,
      );
    case "ForEachOverNotList":
      return row(
        key,
        "Not a list",
        `${error.step} runs for each item of ${typeWords(error.actual)}, which is not a list.`,
        { step: error.step, input: null },
        "runs over what is not a list",
      );
    case "ForEachOverNotAllowed":
      return row(
        key,
        "Not a list it can run over",
        `${error.step} runs for each item of ${error.binding === "Literal" ? "a value written in" : "a value that may be missing"}. A for-each runs over a recipe input or a step's output.`,
        { step: error.step, input: null },
        "runs over what it cannot",
      );
    case "OptionalOutputOutsideFinally":
      return row(
        key,
        "A value that may be missing",
        `${error.step}'s ${error.input} takes a value that may be missing, and only a Finally step can.`,
        { step: error.step, input: error.input },
        `${error.input}: may be missing`,
      );
    case "OptionalOutputIntoRequired":
      return row(
        key,
        "A value that may be missing",
        `${error.step}'s ${error.input} is required, and is given a value that may be missing.`,
        { step: error.step, input: error.input },
        `${error.input}: may be missing`,
      );
    case "OutputNotGuaranteed":
      return row(
        key,
        "Not always made",
        `${placeWords(error.at)} takes a value of ${error.producer}, and a run can reach it without ${error.producer} having succeeded: ${hopsWords(error.path)}.`,
        goToOf(error.at),
        `${error.producer} has not always succeeded by here`,
      );
    case "UndoInputUnknown":
      return row(
        key,
        "An undo's input",
        `The undo of ${error.step} takes ${error.input}, which its block does not declare.`,
        { step: error.step, input: null },
        "its undo is not wired",
      );
    case "UndoInputNotFed":
      return row(
        key,
        "An undo's input",
        `The undo of ${error.step} needs ${error.input} and nothing feeds it.`,
        { step: error.step, input: null },
        "its undo is not wired",
      );
    case "UndoOptionalIntoRequired":
      return row(
        key,
        "An undo's input",
        `The undo of ${error.step} needs ${error.input}, which may be missing.`,
        { step: error.step, input: null },
        "its undo is not wired",
      );
    case "UndoTypeMismatch":
      return row(
        key,
        "An undo's input",
        `The undo of ${error.step} takes ${typeWords(error.expected)} as ${error.input}, and is given ${typeWords(error.actual)}.`,
        { step: error.step, input: null },
        "its undo is not wired",
      );
    case "UndoChangesUntouched":
      return row(
        key,
        "An undo that changes too much",
        `The undo of ${error.step} changes ${error.input}, which ${error.step} itself does not.`,
        { step: error.step, input: null },
        "its undo changes too much",
      );
  }
};

const hopsWords = (hops: ReadonlyArray<Hop>) =>
  hops.length === 0
    ? "from the start"
    : hops
        .map((hop) =>
          hop.outcome === "Succeeded" || hop.outcome === "Approved"
            ? hop.step
            : `${hop.step} ${outcomeWords[hop.outcome]}`,
        )
        .join(" → ");

/** The rows of a failure before the invariants. */
const problemRowsOf = (
  failure: Exclude<ValidationFailure, { readonly _tag: "Invariants" }>,
): ReadonlyArray<ProblemRow> =>
  rowsOf(failure).flatMap((each: CheckRow, index) => {
    switch (each._tag) {
      case "Size":
        return [sizeRow(each.error, index)];
      case "Structure":
        return [structureRow(each.error, index)];
      case "Wiring":
        return [wiringRow(each.error, index)];
      case "Cycle":
        return [
          row(
            `${index}`,
            "Its steps loop",
            `A run could go round for ever: ${[...each.steps, each.steps[0] ?? ""].join(" → ")}.`,
            each.steps[0] === undefined ? null : { step: each.steps[0], input: null },
            "on a loop",
          ),
        ];
      case "TooManyPaths":
        return [
          row(
            `${index}`,
            "Too many paths",
            `It has more than ${each.cap} paths, which is more than the checks walk.`,
            null,
            "",
          ),
        ];
      default:
        return [];
    }
  });

/** What the drawer shows of a draft, from `validate`'s answer. */
export const checkedRowsOf = (
  result: Result.Result<ValidRecipe, ValidationFailure>,
  draft: Recipe,
): Checked => {
  const checks = checksOf(draft);
  if (Result.isSuccess(result)) {
    return { _tag: "Holds", checks };
  }
  const failure = result.failure;
  if (failure._tag !== "Invariants") {
    return {
      _tag: "NotRun",
      stage: failure._tag,
      rows: problemRowsOf(failure),
      checks: checks.length,
    };
  }
  const steps = draft.nodes.map((node) => node.id);
  const rows = rowsOf(failure).flatMap((each) =>
    each._tag === "Invariant"
      ? [
          {
            key: `${each.rule}/${each.message}`,
            rule: each.rule,
            alwaysOn: alwaysOnRules.has(each.rule),
            message: each.message,
            count: each.paths.length,
            path: each.paths[0],
            culprit: culpritOf(each.message, steps),
          },
        ]
      : [],
  );
  const failing = new Set(rows.map((each) => each.rule));
  return {
    _tag: "Fails",
    rows,
    holding: checks.filter((check) => !failing.has(check.rule)),
  };
};

const endWords = {
  Succeeded: "ends as succeeded",
  Failed: "ends as failed",
  Cancelled: "ends as canceled",
  NeedsAttention: "ends needing attention",
} as const;

/** A path in a line: its steps, where it stops, and how it ends. */
export const pathWords = (path: Path): string => {
  const main = path.entries.filter((entry) => entry.phase === "Main");
  const steps = main.map((entry) =>
    entry.outcome === "Succeeded" || entry.outcome === "Approved"
      ? entry.step
      : entry.outcome === "Failed"
        ? `${entry.step} fails`
        : entry.outcome === "Denied"
          ? `${entry.step} is denied`
          : `canceled at ${entry.step}`,
  );
  // A cancel between steps lands after the last step that ran, which went well.
  const last = main.at(-1);
  const canceled =
    path.main.result === "Cancelled" &&
    last !== undefined &&
    (last.outcome === "Succeeded" || last.outcome === "Approved")
      ? ["canceled"]
      : [];
  const undo = path.entries.some((entry) => entry.phase === "Undo") ? ["Undo"] : [];
  const cleanup = path.entries.some((entry) => entry.phase === "Finally") ? ["Finally"] : [];
  const all = [
    ...(steps.length === 0 ? ["canceled before any step"] : steps),
    ...canceled,
    ...undo,
    ...cleanup,
  ];
  return `${all.join(" → ")} · ${endWords[path.result]}`;
};

/** What the cards at fault say: a note per step, from the rows before the invariants. */
export const faultNotesOf = (checked: Checked): ReadonlyMap<StepId, string> => {
  const notes = new Map<StepId, string>();
  if (checked._tag !== "NotRun") {
    return notes;
  }
  for (const each of checked.rows) {
    if (each.at !== null && each.note !== "") {
      const had = notes.get(each.at.step);
      notes.set(each.at.step, had === undefined ? each.note : `${had} · ${each.note}`);
    }
  }
  return notes;
};
