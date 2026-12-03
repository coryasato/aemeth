import { addInput, listShape, Name, removeStep, renameStep, StepId } from "@aemeth/core";
import type { Recipe } from "@aemeth/core";
import { describe, expect, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import { drillHolding, drillWithCheck } from "../testing/editorPages";
import { valueColumnsOf } from "./values";

const step = Schema.decodeUnknownSync(StepId);
const name = Schema.decodeUnknownSync(Name);

const columnsOf = (recipe: Recipe) => {
  const shape = listShape(recipe);
  if (Result.isFailure(shape)) {
    throw new Error("not a list");
  }
  return valueColumnsOf(recipe, shape.success).map((column) => [
    column._tag === "Input" ? "input" : column.giver,
    column._tag === "Input" ? column.name : column.names.join(","),
    column.takers.map((taker) => `${taker.step}${taker.ifMade ? "?" : ""}`).join(" "),
  ]);
};

describe("the values lane", () => {
  it("a step named input is not taken for a recipe input, and no two columns share a key", () => {
    // A step named `input` gives `export`, and a recipe input is named `export` too.
    const draft = addInput(
      renameStep(drillHolding(), step("export"), step("input")),
      name("export"),
      { _tag: "Text" },
    );
    const shape = listShape(draft);
    const columns = Result.isSuccess(shape) ? valueColumnsOf(draft, shape.success) : [];
    expect(columns.map((column) => column._tag)).toEqual([
      "Input",
      "Input",
      "Output",
      "Output",
      "Output",
      "Output",
      "Output",
    ]);
    expect(new Set(columns.map((column) => column.key)).size).toBe(columns.length);
  });

  it("a column per input, then per step's outputs that the same steps take, in the spine's order", () => {
    expect(columnsOf(drillHolding())).toEqual([
      ["input", "production", "export"],
      ["export", "export", "restore"],
      ["export", "rowCount", "verify"],
      ["export", "checksum", "verify record?"],
      ["createTemp", "database", "restore verify destroyTemp?"],
      ["verify", "rowsCompared", "record?"],
    ]);
  });

  it("an input no step takes is a column with no takers, and outputs taken alike share one", () => {
    const columns = columnsOf(drillWithCheck());
    expect(columns[1]).toEqual(["input", "archive", ""]);
    // Without `record`, `export`'s rowCount and checksum are taken by `verify` alone.
    expect(columnsOf(removeStep(drillHolding(), step("record")))).toContainEqual([
      "export",
      "rowCount,checksum",
      "verify",
    ]);
  });
});
