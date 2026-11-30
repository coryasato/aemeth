import { blockSpecProblems } from "@aemeth/core";
import { describe, expect, it } from "@effect/vitest";
import { Result } from "effect";
import { blockSpecs, declarations } from "./index";

describe("block declarations", () => {
  const specs = Result.getOrThrow(blockSpecs);

  it("all decode as a BlockSpec", () => {
    expect(specs).toHaveLength(declarations.length);
    expect(specs).toEqual(declarations);
  });

  it("each have a unique id and version", () => {
    const keys = specs.map((spec) => `${spec.id}@${spec.version}`);
    expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
  });

  it("are grouped by target", () => {
    const groups = new Set(specs.map((spec) => spec.id.split(".")[0]));
    expect([...groups]).toEqual([
      "d1",
      "archive",
      "alchemy",
      "workers",
      "secrets",
      "artifacts",
      "gate",
      "record",
    ]);
  });

  it.each(Result.getOrThrow(blockSpecs))("$id is consistent with itself", (spec) => {
    expect(blockSpecProblems(spec)).toEqual([]);
  });

  it("name an undo block that is declared, at that version", () => {
    const keys = new Set(specs.map((spec) => `${spec.id}@${spec.version}`));
    const missing = specs.flatMap((spec) =>
      spec.undo._tag === "Undo" && !keys.has(`${spec.undo.block}@${spec.undo.version}`)
        ? [`${spec.id} -> ${spec.undo.block}@${spec.undo.version}`]
        : [],
    );
    expect(missing).toEqual([]);
  });

  // M3 decisions 9 and 21: a record block writes its run's record and nothing else, and says
  // that it cannot be taken back.
  it("give every record block the `Records` effect and no undo, and no other block either", () => {
    const records = specs.filter((spec) => spec.id.startsWith("record."));
    expect(records.map((spec) => spec.id)).toEqual([
      "record.restoreDrill",
      "record.cleanup",
      "record.release",
    ]);
    for (const spec of records) {
      expect([spec.id, spec.effects, spec.undo._tag]).toEqual([
        spec.id,
        [{ _tag: "Records" }],
        "NoUndo",
      ]);
    }
    expect(
      specs.filter((spec) => spec.effects.some((effect) => effect._tag === "Records")),
    ).toEqual(records);
  });

  // M3 decision 8: a gate that approves a choice says which input each list is drawn from.
  it("draw the lists a gate approves from what it shows, and nothing anywhere else", () => {
    expect(
      specs.flatMap((spec) => (Object.keys(spec.draws).length > 0 ? [[spec.id, spec.draws]] : [])),
    ).toEqual([
      ["gate.approveDestruction", { approvedStacks: "stacks", approvedOrphans: "orphans" }],
    ]);
  });

  it("give every gate the Gate kind and no effects", () => {
    const gates = specs.filter((spec) => spec.id.startsWith("gate."));
    expect(gates.length).toBeGreaterThan(0);
    expect(gates.every((spec) => spec.kind === "Gate" && spec.effects.length === 0)).toBe(true);
    expect(specs.filter((spec) => spec.kind === "Gate")).toEqual(gates);
  });
});
