import type { DataType, Lifetime, Origin, RunEvent, ValidRecipe } from "@aemeth/core";
import { own, valuesOf } from "@aemeth/core";
import type { Schema } from "effect";
import type { Timeline } from "./timeline";

// What a run did to resources (design decision 38): a column for each resource the run's path
// touches, a row for each step, and a line from the step that created a resource to the step
// that destroyed it. All of it is read from the path's view, as the invariants saw it
// (`PathView` in core), and from how each row stands in the log.

export type Op = "read" | "create" | "write" | "destroy" | "record";

/** The plan's symbols, as a plan of infrastructure writes them, uncolored (design decision 40). */
export const opSymbol = {
  read: "○",
  create: "+",
  write: "~",
  destroy: "−",
  record: "▪",
} as const satisfies Record<Op, string>;

/** One thing a step does to one resource. */
export type Touched = {
  readonly row: string;
  readonly step: string;
  readonly phase: "Main" | "Undo" | "Finally";
  readonly op: Op;
  /** Whether the step has done it: its row is over, or in progress. */
  readonly done: boolean;
  /** Whether the step failed, so that this may not have happened. */
  readonly failed: boolean;
};

export type Resource = {
  readonly key: string;
  readonly label: string;
  /** What it is: a resource's kind, or the type of the value. */
  readonly kind: string;
  /** Where it came from, in a few words under its name. */
  readonly from: string;
  readonly source: "RecipeInput" | "Created" | "StepOutput" | "Record";
  readonly lifetime: Lifetime | undefined;
  readonly touched: ReadonlyArray<Touched>;
  /** The value itself, once the log holds it: how to find the resource. */
  readonly value: Schema.Json | undefined;
  /** Whether a cleanup's destroy of it failed, so that it may still exist. */
  readonly leftOpen: boolean;
  /** What became of it, once the run is over. */
  readonly left: string | undefined;
};

/** One row's place on one resource's line. */
export type Cell = {
  readonly ops: ReadonlyArray<Touched>;
  /** Whether the resource's line passes through this row. */
  readonly live: boolean;
  readonly starts: boolean;
  readonly ends: boolean;
  /** Whether the line here is of something that may be left behind: from the destroy that failed on. */
  readonly open: boolean;
};

export type Resources = {
  readonly columns: ReadonlyArray<Resource>;
  /** For each of the timeline's rows that is on the path, by its key: a cell for each column. */
  readonly cells: ReadonlyMap<string, ReadonlyArray<Cell>>;
};

const recordKey = "record";

/** The resource a value is, traced to where it was made: an item of a list is its list's. */
const keyOf = (origin: Origin): string | undefined => {
  switch (origin._tag) {
    case "RecipeInput":
      return `input:${origin.name}`;
    case "StepOutput":
      return `output:${origin.step}.${origin.output}`;
    case "ItemOf":
      return keyOf(origin.list);
    case "Literal":
    case "Nothing":
      return undefined;
  }
};

/** What a value is, in a word or two: a resource's kind, or its type. */
export const kindOf = (type: DataType | undefined): string => {
  if (type === undefined) {
    return "";
  }
  switch (type._tag) {
    case "Resource":
      return type.kind;
    case "List":
      return `list of ${kindOf(type.item)}`;
    default:
      return type._tag.toLowerCase();
  }
};

const lifetimeWords = {
  Temporary: "temporary",
  Expiring: "expires by itself",
  Durable: "kept",
} as const satisfies Record<Lifetime, string>;

const opOf = { Reads: "read", Writes: "write", Destroys: "destroy" } as const;

/** The resources of the path a run is on, and what each of its rows does to them. */
export const resourcesOf = (
  valid: ValidRecipe,
  timeline: Timeline,
  events: ReadonlyArray<RunEvent>,
): Resources => {
  const values = valuesOf(events);
  const steps = [...valid.resolved.main, ...valid.resolved.finally];
  type Draft = Omit<Resource, "touched" | "leftOpen" | "left"> & { touched: Array<Touched> };
  const drafts = new Map<string, Draft>();
  const rowIndex = new Map(timeline.rows.map((row, index) => [row.key, index] as const));

  const describe = (origin: Origin): Draft | undefined => {
    const key = keyOf(origin);
    if (key === undefined) {
      return undefined;
    }
    const base = origin._tag === "ItemOf" ? origin.list : origin;
    if (base._tag === "RecipeInput") {
      return {
        key,
        label: base.name,
        kind: kindOf(own(valid.recipe.inputs, base.name)?.type),
        from: "a recipe input",
        source: "RecipeInput",
        lifetime: undefined,
        touched: [],
        value: own(values.inputs, base.name),
      };
    }
    if (base._tag === "StepOutput") {
      const producer = steps.find((step) => step.step.id === base.step);
      const lifetime = base.created === "NotCreated" ? undefined : base.created;
      const produced = values.outputs.get(base.step)?.get(undefined);
      return {
        key,
        label: base.output,
        kind: kindOf(producer === undefined ? undefined : own(producer.block.outputs, base.output)),
        from: lifetime === undefined ? `from ${base.step}` : lifetimeWords[lifetime],
        source: lifetime === undefined ? "StepOutput" : "Created",
        lifetime,
        touched: [],
        value: produced === undefined ? undefined : own(produced, base.output),
      };
    }
    return undefined;
  };
  const column = (key: string, make: () => Draft | undefined): Draft | undefined => {
    const found = drafts.get(key);
    if (found !== undefined) {
      return found;
    }
    const made = make();
    if (made !== undefined) {
      drafts.set(key, made);
    }
    return made;
  };

  // Recipe inputs first, as the board draws them: they are there before the run.
  for (const entry of timeline.view.entries) {
    for (const touch of entry.touches) {
      const key = keyOf(touch.origin);
      if (key?.startsWith("input:") === true) {
        column(key, () => describe(touch.origin));
      }
    }
  }
  for (const entry of timeline.view.entries) {
    const key = `${entry.entry.phase}/${entry.entry.step}`;
    const row = timeline.rows[rowIndex.get(key) ?? -1];
    if (row === undefined) {
      continue;
    }
    const done = row.standing._tag === "Over" || row.standing._tag === "Current";
    const failed = row.standing._tag === "Over" && row.standing.outcome === "Failed";
    const touched = (op: Op): Touched => ({
      row: key,
      step: entry.entry.step,
      phase: entry.entry.phase,
      op,
      done,
      failed,
    });
    for (const touch of entry.touches) {
      const at = keyOf(touch.origin);
      if (at !== undefined) {
        column(at, () => describe(touch.origin))?.touched.push(touched(opOf[touch.effect]));
      }
    }
    for (const created of entry.creates) {
      column(`output:${entry.entry.step}.${created.output}`, () =>
        describe({
          _tag: "StepOutput",
          step: entry.entry.step,
          output: created.output,
          created: created.lifetime,
        }),
      )?.touched.push(touched("create"));
    }
    if (entry.block.effects.some((effect) => effect._tag === "Records")) {
      column(recordKey, () => ({
        key: recordKey,
        label: "this run's record",
        kind: "",
        from: "in Aemeth",
        source: "Record",
        lifetime: undefined,
        touched: [],
        value: undefined,
      }))?.touched.push(touched("record"));
    }
  }

  const over = timeline.ending.reached;
  const columns = [...drafts.values()].map((draft): Resource => {
    const happened = draft.touched.filter((each) => each.done && !each.failed);
    const destroyed = happened.some((each) => each.op === "destroy");
    // A cleanup's destroy that failed leaves it open, unless another destroy then succeeded.
    const leftOpen =
      !destroyed &&
      draft.touched.some((each) => each.op === "destroy" && each.failed && each.phase !== "Main");
    // What a step that failed was doing may have happened: a for-each fails with items done.
    const maybe = (op: Op) => draft.touched.some((each) => each.op === op && each.failed);
    const did = (op: Op) => happened.some((each) => each.op === op);
    const leftOf = (): string => {
      if (leftOpen) {
        return "may still exist";
      }
      if (destroyed) {
        return "destroyed";
      }
      if (maybe("destroy")) {
        return "may have been destroyed";
      }
      if (draft.source === "Record") {
        return did("record")
          ? "result recorded"
          : maybe("record")
            ? "may be recorded"
            : "not recorded";
      }
      if (draft.source === "Created") {
        if (!did("create")) {
          return maybe("create") ? "may have been created" : "never created";
        }
        return draft.lifetime === "Expiring"
          ? "expires by itself"
          : draft.lifetime === "Durable"
            ? "kept"
            : "still exists";
      }
      if (did("write")) {
        return "changed";
      }
      if (maybe("write")) {
        return "may have been changed";
      }
      return happened.length > 0 || maybe("read") ? "only read" : "not touched";
    };
    const left = over ? leftOf() : undefined;
    return { ...draft, leftOpen, left };
  });

  const cells = new Map<string, ReadonlyArray<Cell>>();
  for (const row of timeline.rows) {
    const index = rowIndex.get(row.key) ?? 0;
    if (row.standing._tag === "WouldNotRun") {
      continue;
    }
    cells.set(
      row.key,
      columns.map((resource): Cell => {
        const ops = resource.touched.filter((each) => each.row === row.key);
        const places = resource.touched.map((each) => rowIndex.get(each.row) ?? 0);
        const first = resource.source === "RecipeInput" ? 0 : Math.min(...places);
        const closing = resource.touched.find(
          (each) => each.op === "destroy" && !(each.done && each.failed),
        );
        const last =
          closing === undefined || resource.leftOpen
            ? Number.POSITIVE_INFINITY
            : (rowIndex.get(closing.row) ?? 0);
        const record = resource.source === "Record";
        const failedAt = resource.leftOpen
          ? resource.touched.find(
              (each) => each.op === "destroy" && each.failed && each.phase !== "Main",
            )
          : undefined;
        return {
          open: failedAt !== undefined && index >= (rowIndex.get(failedAt.row) ?? 0),
          ops,
          live: !record && index >= first && index <= last,
          starts: !record && resource.source !== "RecipeInput" && index === first,
          ends: !record && index === last,
        };
      }),
    );
  }
  return { columns, cells };
};

/** One resource in a few words, for the run list's preview: what the run did to it, and what is left. */
export type TouchedLine = {
  readonly key: string;
  readonly label: string;
  readonly kind: string;
  readonly says: string;
  /** Whether it may have been left behind. */
  readonly open: boolean;
  /** The value itself, once the log holds it, so that one of Aemeth's own can carry the mark. */
  readonly value: Schema.Json | undefined;
};

/** What a run touched, a line a resource (design decision 62). */
export const touchedLines = (resources: Resources): ReadonlyArray<TouchedLine> =>
  resources.columns.map((resource) => {
    // A step that failed may have done its work in part, so what it was doing is said as failed.
    const ops = [
      ...new Set(
        resource.touched
          .filter((each) => each.done)
          .map(
            (each) =>
              `${opSymbol[each.op]} ${each.op}${each.failed && each.op !== "read" ? " failed" : ""}`,
          ),
      ),
    ];
    const did = ops.length === 0 ? "not touched" : ops.join(", ");
    return {
      key: resource.key,
      label: resource.label,
      kind: resource.kind,
      says: resource.left === undefined ? did : `${did} · ${resource.left}`,
      open: resource.leftOpen,
      value: resource.value,
    };
  });
