import type {
  BlockSpec,
  InvariantRef,
  Path,
  PathEntry,
  Recipe,
  RuleName,
  RunResult,
  Step,
  ValidRecipe,
} from "@aemeth/core";
import { own } from "@aemeth/core";
import { declares } from "./consequences";
import { code, text } from "./preview";
import type { Segment } from "./preview";
import { opSymbol } from "./resources";

// What a recipe's page says on the spine (design decisions 44, 67, 73 and 82): which of the
// validator's paths each choice of the chooser stands for, how a chosen path marks the cards,
// and what a card says its step touches. All of it is read from the validator's paths and the
// blocks' declarations; the page has no walk of the recipe's edges of its own.

/** One choice of the path chooser, standing for the validator's paths that begin the same way. */
export type Choice = {
  readonly key: string;
  readonly label: string;
  /** The paths it stands for, as places in `valid.paths`. */
  readonly paths: ReadonlyArray<number>;
  /**
   * The one the spine draws: the first of them, on which everything after the choice goes well.
   * For a cancel that is the one that lands before the first step.
   */
  readonly shown: number;
};

type Head = { readonly key: string; readonly label: string; readonly order: number };

/** What a path's choice is: a cancel, the first step on it that does not go on, or neither. */
const headOf = (path: Path): Head => {
  if (path.main.result === "Cancelled") {
    return { key: "canceled", label: "Canceled", order: Number.POSITIVE_INFINITY };
  }
  const first = path.entries.find(
    (entry) => entry.phase === "Main" && (entry.outcome === "Failed" || entry.outcome === "Denied"),
  );
  if (first === undefined) {
    return { key: "all", label: "All succeed", order: -1 };
  }
  const denied = first.outcome === "Denied";
  return {
    key: `${denied ? "denied" : "fails"}:${first.step}`,
    label: `${first.step} ${denied ? "denied" : "fails"}`,
    // Where on its path the step is: the spine's order, whatever order the file lists its nodes in.
    order: path.entries.indexOf(first),
  };
};

/**
 * The chooser's choices: every step going well, one for each step that can fail or be denied on
 * the way there, and a cancel. Each of the validator's paths is in exactly one, so their counts
 * add up to the paths the validator walked.
 */
export const choicesOf = (valid: ValidRecipe): ReadonlyArray<Choice> => {
  const found = new Map<string, { head: Head; paths: Array<number> }>();
  for (const [index, path] of valid.paths.entries()) {
    const head = headOf(path);
    const group = found.get(head.key) ?? { head, paths: [] };
    group.paths.push(index);
    found.set(head.key, group);
  }
  return [...found.values()]
    .toSorted((a, b) => a.head.order - b.head.order)
    .map(({ head, paths }) => ({
      key: head.key,
      label: head.label,
      paths,
      shown: paths[0] ?? 0,
    }));
};

/** How the paths of a choice end: as the one drawn does, and how many of them end otherwise. */
export type Ends = {
  readonly result: RunResult;
  readonly total: number;
  readonly others: ReadonlyArray<{
    readonly result: RunResult;
    readonly count: number;
    /** For `NeedsAttention`: which cleanups fail on those paths. */
    readonly when: string;
  }>;
};

export const endsOf = (valid: ValidRecipe, choice: Choice): Ends => {
  const shown = valid.paths[choice.shown];
  const result = shown?.result ?? "Failed";
  const paths = choice.paths.flatMap((index) => valid.paths[index] ?? []);
  const results = [...new Set(paths.map((path) => path.result))].filter((each) => each !== result);
  return {
    result,
    total: paths.length,
    others: results.map((other) => {
      const those = paths.filter((path) => path.result === other);
      const failed = new Set(
        those.flatMap((path) =>
          path.entries.flatMap((entry) =>
            entry.phase !== "Main" && entry.outcome === "Failed" ? [entry.phase] : [],
          ),
        ),
      );
      const when =
        other !== "NeedsAttention"
          ? ""
          : failed.has("Undo") && failed.has("Finally")
            ? "if an undo or a Finally step fails"
            : failed.has("Undo")
              ? "if an undo fails"
              : "if a Finally step fails";
      return { result: other, count: those.length, when };
    }),
  };
};

/** How a card stands on the chosen path, and what is written under it. */
type CardMark = {
  readonly state: "Plain" | "Done" | "Reached" | "Next" | "Ahead" | "StopsHere" | "NotReached";
  readonly note: string;
};

export type PathMarks = {
  readonly cards: ReadonlyMap<string, CardMark>;
  /** The ways out the path takes, as the layout keys them: `step/outcome`. */
  readonly ways: ReadonlySet<string>;
  readonly canceled: boolean;
  /** How many steps the path has to step through: its entries, undo and `finally` among them. */
  readonly steps: number;
};

const onThisPath = (entry: PathEntry): string => {
  switch (entry.outcome) {
    case "Failed":
      return entry.phase === "Undo" ? "its undo fails on this path" : "fails on this path";
    case "Denied":
      return "denied on this path";
    case "CancelledWaiting":
      return "the run is canceled while it waits";
    case "CancelledPartway":
      return "the run is canceled partway through its items";
    default:
      return "";
  }
};

/** How a step behind the one reached ended, in a word. */
const endedAs = (entry: PathEntry): string => {
  switch (entry.outcome) {
    case "Failed":
      return entry.phase === "Undo" ? "its undo failed" : "failed";
    case "Denied":
      return "denied";
    case "CancelledWaiting":
    case "CancelledPartway":
      return "canceled";
    default:
      return entry.phase === "Undo" ? "undone" : "done";
  }
};

const stops = (entry: PathEntry): boolean =>
  entry.outcome !== "Succeeded" && entry.outcome !== "Approved";

/** Words joined with the dot the page separates facts with, leaving out what is empty. */
const dotted = (...parts: ReadonlyArray<string>): string =>
  parts.filter((part) => part !== "").join(" · ");

/** What the step reached does on this path, from the declaration of the block that runs. */
const reachedNote = (
  valid: ValidRecipe,
  index: number,
  path: Path,
  entry: PathEntry,
  at: number,
): string => {
  const block = valid.views[index]?.entries.find((each) => each.entry === entry)?.block;
  const step = [...valid.resolved.main, ...valid.resolved.finally].find(
    (each) => each.step.id === entry.step,
  );
  const said = onThisPath(entry);
  return [
    `Step ${at + 1} of ${path.entries.length}.`,
    entry.phase === "Undo" ? `The undo of ${entry.step}, since the run failed after it.` : "",
    entry.phase === "Finally" ? "Runs after any ending." : "",
    block === undefined ? "" : declares(block),
    entry.phase === "Main" && step?.forEach._tag === "Some" ? "It runs once for each item." : "",
    said === "" ? "" : `On this path: ${said}.`,
  ]
    .filter((part) => part !== "")
    .join(" ");
};

/**
 * How one of the validator's paths marks the spine. With no step reached the path is only
 * shown: where it stops, and what it does not reach. With one (`at`, a place in the path's
 * entries) it is being stepped through: what is done, the step reached with what it does, what
 * is next, and what the path never reaches. Nothing runs.
 */
export const marksOf = (valid: ValidRecipe, index: number, at: number | null): PathMarks => {
  const path = valid.paths[index];
  if (path === undefined) {
    return { cards: new Map(), ways: new Set(), canceled: false, steps: 0 };
  }
  const steps = [...valid.resolved.main, ...valid.resolved.finally].map((each) => each.step.id);
  // A cancel between steps lands before the step the run would have gone on to.
  const last = path.entries.findLast((entry) => entry.phase === "Main");
  const onward =
    last === undefined
      ? valid.resolved.start.step.id
      : last.outcome === "Succeeded" || last.outcome === "Approved"
        ? valid.resolved.edges.get(last.step)?.get(last.outcome)
        : undefined;
  const landsBefore =
    path.main.result !== "Cancelled" || onward === undefined
      ? undefined
      : typeof onward === "string"
        ? onward
        : onward._tag === "Step"
          ? onward.step.step.id
          : undefined;
  return walkedMarks(path, steps, landsBefore, at, (entry, place) =>
    reachedNote(valid, index, path, entry, place),
  );
};

/**
 * How a path marks the spine when there is no valid recipe to read it from: a path a failing
 * check names (design decision 69). Only shown, never stepped through. A cancel lands before
 * the step the draft's edges lead to from the last step that ran.
 */
export const shownMarksOf = (recipe: Recipe, path: Path): PathMarks => {
  const last = path.entries.findLast((entry) => entry.phase === "Main");
  const onward =
    last === undefined
      ? recipe.start
      : last.outcome === "Succeeded" || last.outcome === "Approved"
        ? recipe.edges.find((edge) => edge.from === last.step && edge.on === last.outcome)?.to
        : undefined;
  const landsBefore =
    path.main.result !== "Cancelled" || onward === undefined
      ? undefined
      : typeof onward === "string"
        ? onward
        : onward._tag === "Step"
          ? onward.id
          : undefined;
  return walkedMarks(
    path,
    recipe.nodes.map((node) => node.id),
    landsBefore,
    null,
    () => "",
  );
};

const walkedMarks = (
  path: Path,
  steps: ReadonlyArray<string>,
  landsBefore: string | undefined,
  at: number | null,
  noteOf: (entry: PathEntry, at: number) => string,
): PathMarks => {
  const cards = new Map<string, CardMark>();
  for (const step of steps) {
    const places = path.entries.flatMap((entry, place) => (entry.step === step ? [place] : []));
    const entries = places.flatMap((place) => path.entries[place] ?? []);
    const stopping = entries.find(stops);
    const undone = places.find((place) => path.entries[place]?.phase === "Undo");
    if (places.length === 0) {
      cards.set(step, {
        state: "NotReached",
        note:
          step === landsBefore ? "not reached · the cancel shown lands before it" : "not reached",
      });
    } else if (at === null) {
      cards.set(step, {
        state: stopping === undefined ? "Plain" : "StopsHere",
        note: dotted(
          stopping === undefined ? "" : onThisPath(stopping).replace("on this path", "here"),
          undone === undefined || stopping?.phase === "Undo" ? "" : "then undone",
        ),
      });
    } else {
      const reached = path.entries[at];
      const before = places.filter((place) => place < at);
      const after = places.filter((place) => place > at);
      const next = path.entries[at + 1];
      if (reached !== undefined && places.includes(at)) {
        cards.set(step, { state: "Reached", note: noteOf(reached, at) });
      } else if (before.length > 0) {
        // A step behind says how it ended: one the path stopped at keeps its mark.
        const lastPlace = before.at(-1) ?? 0;
        const ended = path.entries[lastPlace];
        const stopped = ended !== undefined && stops(ended);
        cards.set(step, {
          state: stopped ? "StopsHere" : "Done",
          note: dotted(
            `${lastPlace + 1}`,
            ended === undefined ? "" : endedAs(ended),
            after.length === 0
              ? ""
              : next?.step === step
                ? "its undo is next"
                : `undone at step ${(after[0] ?? 0) + 1}`,
          ),
        });
      } else {
        const first = path.entries[after[0] ?? 0];
        cards.set(step, {
          state: next?.step === step ? "Next" : "Ahead",
          note: dotted(
            next?.step === step ? "next" : "",
            first === undefined ? "" : onThisPath(first),
          ),
        });
      }
    }
  }
  return {
    cards,
    ways: new Set(
      // Stepped through, a way is taken once the step it leaves is reached.
      path.entries.flatMap((entry, place) =>
        entry.phase === "Main" &&
        (at === null || place <= at) &&
        entry.outcome !== "CancelledWaiting" &&
        entry.outcome !== "CancelledPartway"
          ? [`${entry.step}/${entry.outcome}`]
          : [],
      ),
    ),
    // A cancel lands after the last step of the main path that ran.
    canceled:
      path.main.result === "Cancelled" &&
      (at === null || at >= path.entries.filter((entry) => entry.phase === "Main").length - 1),
    steps: path.entries.length,
  };
};

const lifetimeWords = { Temporary: " (temporary)", Expiring: " (expiring)", Durable: "" } as const;

/** What a step's input is bound to, as the recipe writes it. */
const boundTo = (use: Step, input: string): string => {
  const binding = own(use.inputs, input);
  if (binding === undefined) {
    return input;
  }
  switch (binding._tag) {
    case "RecipeInput":
      return binding.name;
    case "StepOutput":
    case "OptionalStepOutput":
      return `${binding.step}.${binding.output}`;
    case "ForEachItem":
      return "each item";
    case "Literal":
      return `a fixed ${input}`;
  }
};

/** One declared effect, as a card writes it. */
const touchOf =
  (use: Step) =>
  (effect: BlockSpec["effects"][number]): string => {
    switch (effect._tag) {
      case "Reads":
        return `${opSymbol.read} read ${boundTo(use, effect.input)}`;
      case "Writes":
        return `${opSymbol.write} write ${boundTo(use, effect.input)}`;
      case "Destroys":
        return `${opSymbol.destroy} destroy ${boundTo(use, effect.input)}`;
      case "Creates":
        return `${opSymbol.create} create ${effect.output}${lifetimeWords[effect.lifetime]}`;
      case "Records":
        return `${opSymbol.record} record the run, in Aemeth`;
    }
  };

/**
 * What a card says its step touches, a line for each effect its block declares, with the plan's
 * symbols (design decision 40). A value is named by what the recipe binds it to.
 */
export const touchesOf = (use: Step, block: BlockSpec | undefined): ReadonlyArray<string> => {
  if (block === undefined) {
    return ["no such block here"];
  }
  if (block.kind === "Gate") {
    return ["shows its inputs and waits"];
  }
  if (block.effects.length === 0) {
    return ["touches nothing"];
  }
  return block.effects.map(touchOf(use));
};

/** One of a recipe's checks: its rule, what it says of this recipe, and whether every recipe has it. */
export type Check = {
  readonly rule: RuleName;
  readonly says: ReadonlyArray<Segment>;
  readonly alwaysOn: boolean;
};

const list = (names: ReadonlyArray<string>): ReadonlyArray<Segment> =>
  names.flatMap((name, index) => [
    ...(index === 0 ? [] : [text(index === names.length - 1 ? " and " : ", ")]),
    code(name),
  ]);

/** What a rule a recipe asserts says of it, in the words of its file under core's `invariants/`. */
const says = (ref: InvariantRef): ReadonlyArray<Segment> => {
  switch (ref.rule) {
    case "NeverWritten":
      return [code(ref.input), text(" is never written or destroyed.")];
    case "CleanedUp":
      return [
        text("What "),
        code(`${ref.step}.${ref.output}`),
        text(" names is destroyed on every path where "),
        code(ref.step),
        text(" succeeded, or a person is told it was left."),
      ];
    case "RequiredForSuccess":
      return [text("A run's main path succeeds only if "), code(ref.step), text(" succeeded.")];
    case "NoWriteBeforeApproval":
      return [code(ref.input), text(" is not written or destroyed before a gate is approved.")];
    case "AfterFailure":
      return [text("If "), code(ref.step), text(" fails, "), code(ref.then), text(" runs.")];
    case "DestroysOnlyApproved":
      return [text("Nothing is destroyed that "), code(ref.gate), text(" did not approve.")];
    case "OnlyAfter":
      return [
        code(ref.step),
        text(" runs only after "),
        ...list(ref.requires),
        text(" succeeded."),
      ];
  }
};

/** A recipe's checks: the rules it asserts, then the two every recipe is held to. */
export const checksOf = (recipe: Recipe): ReadonlyArray<Check> => [
  ...recipe.invariants.map((ref) => ({ rule: ref.rule, says: says(ref), alwaysOn: false })),
  {
    rule: "TemporaryCleanedUp",
    says: [
      text("Whatever a run creates as temporary, it destroys, or a person is told it was left."),
    ],
    alwaysOn: true,
  },
  {
    rule: "IrreversibleOnlyAfterApproval",
    says: [
      text(
        "A step that cannot be undone runs only after a gate is approved, unless it acts on what the run itself made as temporary.",
      ),
    ],
    alwaysOn: true,
  },
];
