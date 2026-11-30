import { orphan, stack } from "./alchemy";
import type { Declaration } from "./declare";
import { integer, list, noUndo, optional, records, rerun, text } from "./declare";

// A record block writes to the run's record through a service the engine provides. That is not
// a resource the recipe names, so its effect is `Records`, which names no input (M3). The record
// is kept whatever becomes of the run, so there is nothing to take back and the block says so.
// Every input is optional: these run as `finally` steps, when earlier steps may not have run.
const recordBlock = (
  id: string,
  title: string,
  inputs: Declaration["inputs"],
  version = 1,
): Declaration => ({
  id,
  version,
  title,
  kind: "Action",
  inputs,
  outputs: {},
  effects: [records],
  undo: noUndo("A run's record is kept whatever becomes of the run."),
  draws: {},
  rerun,
});

export const recordRestoreDrillSpec = recordBlock(
  "record.restoreDrill",
  "Record the result of a restore drill",
  { rowsCompared: optional(integer), checksum: optional(text), runsChecked: optional(integer) },
  // Version 2 adds `runsChecked`, the archived runs the drill of Aemeth's own index replayed.
  2,
);

export const record: ReadonlyArray<Declaration> = [
  recordRestoreDrillSpec,
  recordBlock("record.cleanup", "Record what a cleanup was approved to destroy", {
    approvedStacks: optional(list(stack)),
    approvedOrphans: optional(list(orphan)),
  }),
  recordBlock("record.release", "Record the result of a release", { plan: optional(text) }),
];
