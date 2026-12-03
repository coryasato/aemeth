import { describe, expect, it } from "@effect/vitest";
import { Result } from "effect";
import { chain, edge, failed, recipe, step, succeeded } from "../testing/build";
import type { Parts } from "../testing/build";
import { generatedCatalog } from "../testing/generate";
import { release } from "../testing/lists";
import { validate } from "../validate/index";
import { listShape, stepOf } from "./shape";

/** A recipe of plain steps, named by their ids. */
const of = (ids: string, parts: Parts) =>
  recipe({ start: "a", nodes: ids.split(" ").map((id) => step(id, "t.act")), ...parts });

const shapeOf = (ids: string, parts: Parts) => listShape(of(ids, parts));

describe("listShape", () => {
  it("reads a main path, the failure paths with the steps that lead to each, and `finally`", () => {
    expect(listShape(release)).toEqual(
      Result.succeed({
        main: ["plan", "approve", "shift", "check"],
        failurePaths: [{ steps: ["rollBack", "tidy"], from: ["shift", "check"] }],
        finally: ["drop", "look"],
      }),
    );
  });

  it("is of a recipe that holds: the fixture passes the validator", () => {
    const result = validate(release, generatedCatalog);
    expect(Result.isFailure(result) ? result.failure : "valid").toBe("valid");
  });

  it("takes a recipe with no steps, whose `start` names none, as a list", () => {
    expect(shapeOf("", { nodes: [], start: "step1" })).toEqual(
      Result.succeed({ main: [], failurePaths: [], finally: [] }),
    );
  });

  it("has no main path when `start` names no step, whatever else there is", () => {
    expect(shapeOf("a b c", { start: "step1", finally: ["c"], edges: chain("a", "b") })).toEqual(
      Result.succeed({
        main: [],
        failurePaths: [{ steps: ["a", "b"], from: [] }],
        finally: ["c"],
      }),
    );
  });

  it("follows the main path by a success or an approval, to an end or to nothing", () => {
    const edges = [edge("a", "Approved", "b"), edge("b", "Succeeded", "c")];
    expect(shapeOf("a b c", { edges })).toEqual(
      Result.succeed({ main: ["a", "b", "c"], failurePaths: [], finally: [] }),
    );
    expect(shapeOf("a b c", { edges: [...edges, edge("c", "Succeeded", succeeded)] })).toEqual(
      Result.succeed({ main: ["a", "b", "c"], failurePaths: [], finally: [] }),
    );
  });

  it("lets a failure or a denial end the run without a failure path", () => {
    const edges = [
      ...chain("a", "b"),
      edge("a", "Denied", failed("Run")),
      edge("b", "Failed", succeeded),
      edge("c", "Failed", failed("Skip")),
      edge("b", "Succeeded", succeeded),
    ];
    expect(shapeOf("a b c", { edges })).toEqual(
      Result.succeed({
        main: ["a", "b"],
        failurePaths: [{ steps: ["c"], from: [] }],
        finally: [],
      }),
    );
  });

  it("lists the failure paths by their first steps in the document, each with what leads to it in the main path's order", () => {
    const edges = [
      ...chain("a", "b", "c"),
      edge("c", "Failed", "y"),
      edge("a", "Denied", "y"),
      edge("b", "Failed", "x"),
      ...chain("x", "z"),
    ];
    expect(shapeOf("a b c z y x w", { edges })).toEqual(
      Result.succeed({
        main: ["a", "b", "c"],
        failurePaths: [
          { steps: ["y"], from: ["a", "c"] },
          { steps: ["x", "z"], from: ["b"] },
          { steps: ["w"], from: [] },
        ],
        finally: [],
      }),
    );
  });

  const refused: ReadonlyArray<readonly [string, string, Parts, object]> = [
    ["two steps with one id", "a b a", {}, { _tag: "DuplicateStepId", step: "a" }],
    [
      "an edge from a step that is not there",
      "a b",
      { edges: [edge("ghost", "Succeeded", "b")] },
      { _tag: "UnknownStep", step: "ghost" },
    ],
    [
      "an edge to a step that is not there",
      "a b",
      { edges: [edge("a", "Failed", "ghost")] },
      { _tag: "UnknownStep", step: "ghost" },
    ],
    [
      "a `finally` step that is not there",
      "a b",
      { finally: ["b", "ghost"] },
      { _tag: "UnknownStep", step: "ghost" },
    ],
    [
      "a step twice in `finally`",
      "a b c",
      { finally: ["b", "c", "c"] },
      { _tag: "StepInTwoPlaces", step: "c" },
    ],
    [
      "two edges for a step's success",
      "a b c",
      {
        edges: [
          edge("a", "Failed", failed("Run")),
          edge("a", "Succeeded", "b"),
          edge("a", "Approved", "c"),
        ],
      },
      { _tag: "TwoEdges", step: "a", on: "Success" },
    ],
    [
      "two edges for a step's failure",
      "a b c",
      {
        edges: [
          edge("a", "Succeeded", "b"),
          edge("b", "Failed", "c"),
          edge("b", "Denied", failed("Run")),
        ],
      },
      { _tag: "TwoEdges", step: "b", on: "Failure" },
    ],
    [
      "a `finally` step with an edge",
      "a b c",
      { finally: ["b", "c"], edges: [edge("c", "Failed", failed("Run"))] },
      { _tag: "FinallyStepHasEdge", step: "c" },
    ],
    [
      "a main path that comes back to one of its steps",
      "a b c",
      { edges: [...chain("a", "b", "c"), edge("c", "Succeeded", "b")] },
      { _tag: "Loops", step: "b" },
    ],
    [
      "a `start` that is a `finally` step",
      "a b",
      { finally: ["a"] },
      { _tag: "StepInTwoPlaces", step: "a" },
    ],
    [
      "a main path that goes on into `finally`",
      "a b c",
      { finally: ["c"], edges: chain("a", "b", "c") },
      { _tag: "StepInTwoPlaces", step: "c" },
    ],
    [
      "a failure path that rejoins the main path",
      "a b c x y",
      { edges: [...chain("a", "b", "c"), edge("a", "Failed", "x"), ...chain("x", "y", "c")] },
      { _tag: "FailurePathRejoins", step: "y", into: "c" },
    ],
    [
      "a failure that skips to a later main-path step",
      "a b c",
      { edges: [...chain("a", "b", "c"), edge("a", "Failed", "c")] },
      { _tag: "FailurePathRejoins", step: "a", into: "c" },
    ],
    [
      "a failure path that goes on into `finally`",
      "a x f",
      { finally: ["f"], edges: [edge("a", "Failed", "x"), edge("x", "Succeeded", "f")] },
      { _tag: "FailurePathReachesFinally", step: "x", into: "f" },
    ],
    [
      "a failure that leads to a `finally` step",
      "a b f",
      { finally: ["f"], edges: [...chain("a", "b"), edge("b", "Denied", "f")] },
      { _tag: "FailurePathReachesFinally", step: "b", into: "f" },
    ],
    [
      "a failure path whose step has a failure path of its own",
      "a x y",
      { edges: [edge("a", "Failed", "x"), edge("x", "Failed", "y")] },
      { _tag: "FailurePathBranches", step: "x" },
    ],
    [
      "two failure paths that become one",
      "a b x y z",
      {
        edges: [
          ...chain("a", "b"),
          edge("a", "Failed", "x"),
          edge("b", "Failed", "y"),
          edge("x", "Succeeded", "z"),
          edge("y", "Succeeded", "z"),
        ],
      },
      { _tag: "StepInTwoPlaces", step: "z" },
    ],
    [
      "a failure that leads into the middle of a failure path",
      "a b x y",
      {
        edges: [
          ...chain("a", "b"),
          edge("a", "Failed", "x"),
          ...chain("x", "y"),
          edge("b", "Failed", "y"),
        ],
      },
      { _tag: "StepInTwoPlaces", step: "y" },
    ],
    [
      "steps beside the main path that lead round to each other",
      "a x y",
      { edges: [...chain("x", "y"), edge("y", "Approved", "x")] },
      { _tag: "Loops", step: "x" },
    ],
  ];

  it.each(refused)("refuses %s", (_name, ids, parts, reason) => {
    expect(shapeOf(ids, parts)).toEqual(Result.fail(reason));
  });

  it("names the first fault it meets, in the order its checks run", () => {
    // Each recipe has the fault of its own line and of the line after.
    const twoIds = { nodes: [step("a", "t.act"), step("a", "t.act")] };
    const unknown = { edges: [edge("a", "Succeeded", "ghost")] };
    const twice = { finally: ["b", "b"] };
    const twoEdges = { edges: [edge("a", "Succeeded", "b"), edge("a", "Approved", "b")] };
    const tags = [
      of("a b", { ...twoIds, ...unknown }),
      of("a b", { ...unknown, ...twice }),
      of("a b", { ...twice, ...twoEdges }),
      of("a b c", {
        finally: ["c"],
        edges: [...twoEdges.edges, edge("c", "Failed", failed("Run"))],
      }),
      of("a b c", {
        finally: ["c"],
        edges: [edge("c", "Succeeded", "c"), edge("a", "Succeeded", "a")],
      }),
    ].map((each) =>
      Result.match(listShape(each), {
        onSuccess: () => "list",
        onFailure: (reason) => reason._tag,
      }),
    );
    expect(tags).toEqual([
      "DuplicateStepId",
      "UnknownStep",
      "StepInTwoPlaces",
      "TwoEdges",
      "FinallyStepHasEdge",
    ]);
  });

  it("reads the step an edge leads to", () => {
    expect(stepOf(release.edges[0])).toBe("approve");
    expect(stepOf(release.edges[3])).toBeUndefined();
    expect(stepOf(undefined)).toBeUndefined();
  });
});
