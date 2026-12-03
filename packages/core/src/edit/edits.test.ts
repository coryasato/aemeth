import { describe, expect, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import { BlockId, Name, RecipeId, StepId, Version } from "../ids";
import type { Recipe } from "../Recipe";
import { decodeRecipe } from "../Recipe";
import { validate } from "../validate/index";
import {
  chain,
  database,
  edge,
  fromRecipe,
  fromStep,
  recipe,
  step,
  succeeded,
  text,
} from "../testing/build";
import type { Parts } from "../testing/build";
import { generatedCatalog as blocks } from "../testing/generate";
import { release } from "../testing/lists";
import {
  addCheck,
  addInput,
  addStep,
  clearBinding,
  clearForEach,
  emptyRecipe,
  FailureTarget,
  failureTargetOf,
  moveStep,
  nextStepId,
  removeCheck,
  removeInput,
  removeStep,
  renameInput,
  renameStep,
  sameCheck,
  setBinding,
  setBlock,
  setDescription,
  setFailurePathEnd,
  setFailureTarget,
  setForEach,
  setInputType,
  setTitle,
  StepPlace,
} from "./edits";
import { listShape } from "./shape";

const id = Schema.decodeSync(StepId);
const name = Schema.decodeSync(Name);
const block = Schema.decodeSync(BlockId);
const v1 = Schema.decodeSync(Version)(1);
const act = block("t.act");
const gate = block("t.gate");

const after = (stepId: string): StepPlace => ({ _tag: "After", step: id(stepId) });
const firstIn = (head: string): StepPlace => ({ _tag: "FirstInFailurePath", head: id(head) });
const newPath = (from: string): StepPlace => ({ _tag: "NewFailurePath", from: id(from) });
const firstInMain: StepPlace = { _tag: "FirstInMain" };
const firstInFinally: StepPlace = { _tag: "FirstInFinally" };

/** A recipe's graph as text: its steps in the document's order, and an edge per line. */
const show = (shown: Recipe) => ({
  start: shown.start,
  nodes: shown.nodes.map((node) => node.id).join(" "),
  edges: shown.edges.map((each) => {
    const to =
      each.to._tag === "Step"
        ? each.to.id
        : each.to.result === "Succeeded"
          ? "end"
          : `fail:${each.to.undo}`;
    return `${each.from} ${each.on} ${to}`;
  }),
  finally: shown.finally.join(" "),
});

const main = ["plan Succeeded approve", "approve Approved shift", "shift Succeeded check"];
const failures = ["approve Denied fail:Run", "shift Failed rollBack", "check Failed rollBack"];
const path = ["rollBack Succeeded tidy", "tidy Succeeded fail:Skip"];
const shown = {
  start: "plan",
  nodes: "plan approve shift check rollBack tidy drop look",
  edges: [...main, ...failures, ...path],
  finally: "drop look",
};

/** A recipe of plain steps, named by their ids. */
const of = (ids: string, parts: Parts) =>
  recipe({ start: "a", nodes: ids.split(" ").map((each) => step(each, "t.act")), ...parts });

const notAList = of("a b", { edges: [edge("a", "Failed", "b"), edge("b", "Failed", "a")] });
/** A new draft: no step, and a `start` that names none. */
const empty = of("", { nodes: [], start: "step1" });

describe("the fixture", () => {
  it("is written as the edits write a list, so a change that changes nothing gives it back", () => {
    expect(show(release)).toEqual(shown);
    expect(
      setFailureTarget(release, blocks, id("shift"), failureTargetOf(release, id("shift"))),
    ).toEqual(release);
    expect(Result.isFailure(listShape(notAList))).toBe(true);
  });
});

describe("emptyRecipe", () => {
  const made = emptyRecipe(RecipeId.make("new-recipe"), "A new recipe");

  it("is a recipe document with no step, whose start is the first step's id to come", () => {
    expect(made).toEqual({
      format: 1,
      id: "new-recipe",
      version: 1,
      title: "A new recipe",
      description: "A new recipe",
      start: "step1",
      inputs: {},
      nodes: [],
      edges: [],
      finally: [],
      invariants: [],
    });
    expect(decodeRecipe(made)).toEqual(Result.succeed(made));
    expect(Result.isSuccess(listShape(made))).toBe(true);
    expect(made.start).toBe(nextStepId(made));
  });

  it("does not hold until a step is added, and then starts at that step", () => {
    const refused = validate(made, blocks);
    expect(Result.isFailure(refused) ? refused.failure._tag : "holds").toBe("Structure");
    const added = addStep(made, blocks, firstInMain, act, v1);
    expect(show(added)).toEqual({ start: "step1", nodes: "step1", edges: [], finally: "" });
  });
});

describe("addStep", () => {
  const add = (place: StepPlace, blockId = act, from = release) =>
    addStep(from, blocks, place, blockId, v1);

  it("adds a step with the next free id, its block and no input", () => {
    const added = add(after("plan"), gate);
    expect(added.nodes.find((node) => node.id === "step1")).toEqual({
      _tag: "Step",
      id: "step1",
      block: "t.gate",
      version: 1,
      inputs: {},
    });
    expect(nextStepId(release)).toBe("step1");
    expect(nextStepId(added)).toBe("step2");
    expect(show(add(firstInMain, act, add(firstInFinally))).nodes).toBe(
      "step2 plan approve shift check rollBack tidy step1 drop look",
    );
    expect(nextStepId(of("step2 step1 step4", {}))).toBe("step3");
  });

  // A check of a removed step must not come to hold of a new one without anyone deciding so.
  it("does not give a new step an id that an input or a check still names", () => {
    const bound = setBinding(release, id("shift"), name("target"), {
      _tag: "StepOutput",
      step: id("step1"),
      output: name("database"),
    });
    expect(nextStepId(bound)).toBe("step2");
    const over = setForEach(release, id("look"), {
      over: { _tag: "OptionalStepOutput", step: id("step1"), output: name("database") },
      onItemFailure: "Stop",
    });
    expect(nextStepId(over)).toBe("step2");
    const checked = addCheck(addCheck(release, { rule: "RequiredForSuccess", step: id("step1") }), {
      rule: "OnlyAfter",
      step: id("check"),
      requires: [id("plan"), id("step2")],
    });
    expect(nextStepId(checked)).toBe("step3");
    expect(show(add(firstInFinally, act, checked)).finally).toBe("step3 drop look");
    // An input bound to a recipe input by that name names no step.
    const named = setBinding(release, id("shift"), name("target"), {
      _tag: "RecipeInput",
      name: name("step1"),
    });
    expect(nextStepId(named)).toBe("step1");
    // The removed step's id is kept from the next step while the check names it.
    const added = add(after("plan"));
    const removed = removeStep(
      addCheck(added, { rule: "RequiredForSuccess", step: id("step1") }),
      id("step1"),
    );
    expect(show(addStep(removed, blocks, after("plan"), act, v1)).nodes).toBe(
      "plan step2 approve shift check rollBack tidy drop look",
    );
  });

  it("puts it after a main-path step, between that step and the next, with its block's outcome", () => {
    expect(show(add(after("plan"), gate))).toEqual({
      ...shown,
      nodes: "plan step1 approve shift check rollBack tidy drop look",
      edges: [
        "plan Succeeded step1",
        "step1 Approved approve",
        ...main.slice(1),
        ...failures,
        ...path,
      ],
    });
    expect(show(add(after("approve")))).toEqual({
      ...shown,
      nodes: "plan approve step1 shift check rollBack tidy drop look",
      edges: [
        main[0],
        "approve Approved step1",
        "step1 Succeeded shift",
        main[2],
        ...failures,
        ...path,
      ],
    });
  });

  it("puts it after the last main-path step, which leads to it by its own block's outcome", () => {
    expect(show(add(after("check")))).toEqual({
      ...shown,
      nodes: "plan approve shift check step1 rollBack tidy drop look",
      edges: [...main, "check Succeeded step1", ...failures, ...path],
    });
    const gated = recipe({ start: "a", nodes: [step("a", "t.gate")] });
    expect(show(add(after("a"), act, gated)).edges).toEqual(["a Approved step1"]);
    // A block the catalog does not have is taken for one that succeeds or fails.
    const unknown = recipe({ start: "a", nodes: [step("a", "t.nowhere")] });
    expect(show(add(after("a"), act, unknown)).edges).toEqual(["a Succeeded step1"]);
    // A gate of another version is another block.
    const other = recipe({ start: "a", nodes: [step("a", "t.gate", {}, { version: 2 })] });
    expect(show(add(after("a"), act, other)).edges).toEqual(["a Succeeded step1"]);
  });

  it("keeps the main path's end on its last step", () => {
    const ended = of("a b", { edges: [...chain("a", "b"), edge("b", "Succeeded", succeeded)] });
    expect(show(add(after("b"), gate, ended)).edges).toEqual([
      "a Succeeded b",
      "b Succeeded step1",
      "step1 Approved end",
    ]);
  });

  it("puts it first on the main path, and makes it the start", () => {
    expect(show(add(firstInMain))).toEqual({
      ...shown,
      start: "step1",
      nodes: "step1 plan approve shift check rollBack tidy drop look",
      edges: ["step1 Succeeded plan", ...main, ...failures, ...path],
    });
  });

  it("puts it on a failure path: after a step, last, and first, where the steps that led to the path lead to it", () => {
    expect(show(add(after("rollBack")))).toEqual({
      ...shown,
      nodes: "plan approve shift check rollBack step1 tidy drop look",
      edges: [...main, ...failures, "rollBack Succeeded step1", "step1 Succeeded tidy", path[1]],
    });
    expect(show(add(after("tidy"), gate))).toEqual({
      ...shown,
      nodes: "plan approve shift check rollBack tidy step1 drop look",
      edges: [...main, ...failures, path[0], "tidy Succeeded step1", "step1 Approved fail:Skip"],
    });
    expect(show(add(firstIn("rollBack")))).toEqual({
      ...shown,
      nodes: "plan approve shift check step1 rollBack tidy drop look",
      edges: [
        ...main,
        failures[0],
        "shift Failed step1",
        "check Failed step1",
        "step1 Succeeded rollBack",
        ...path,
      ],
    });
  });

  it("starts a failure path from a main-path step, in place of where that step led, ending as failed with undo", () => {
    expect(show(add(newPath("plan")))).toEqual({
      ...shown,
      nodes: "plan approve shift check rollBack tidy step1 drop look",
      edges: [...main, "plan Failed step1", ...failures, ...path, "step1 Succeeded fail:Run"],
    });
    expect(show(add(newPath("approve"), gate)).edges).toEqual([
      ...main,
      "approve Denied step1",
      ...failures.slice(1),
      ...path,
      "step1 Approved fail:Run",
    ]);
    const moved = add(newPath("shift"));
    expect(show(moved).edges).toEqual([
      ...main,
      failures[0],
      "shift Failed step1",
      failures[2],
      ...path,
      "step1 Succeeded fail:Run",
    ]);
    expect(listShape(moved)).toEqual(
      Result.succeed({
        main: ["plan", "approve", "shift", "check"],
        failurePaths: [
          { steps: ["rollBack", "tidy"], from: ["check"] },
          { steps: ["step1"], from: ["shift"] },
        ],
        finally: ["drop", "look"],
      }),
    );
  });

  it("puts it in `finally`, first or after a step, with no edge", () => {
    expect(show(add(firstInFinally, gate))).toEqual({
      ...shown,
      nodes: "plan approve shift check rollBack tidy step1 drop look",
      finally: "step1 drop look",
    });
    expect(show(add(after("drop"))).finally).toBe("drop step1 look");
    expect(show(add(after("look")))).toEqual({
      ...shown,
      nodes: "plan approve shift check rollBack tidy drop look step1",
      finally: "drop look step1",
    });
  });

  it("starts a new draft's main path at its first step, and keeps `start` off any other step", () => {
    expect(show(add(firstInMain, act, empty))).toEqual({
      start: "step1",
      nodes: "step1",
      edges: [],
      finally: "",
    });
    // `step1` is in `finally`, so `start` must not name it: that would put it on the main path too.
    const last = add(firstInFinally, act, empty);
    expect(show(last)).toEqual({ start: "step2", nodes: "step1", edges: [], finally: "step1" });
    expect(show(add(firstInMain, act, last))).toEqual({
      start: "step2",
      nodes: "step2 step1",
      edges: [],
      finally: "step1",
    });
    const named = of("", { nodes: [], start: "first" });
    expect(show(add(firstInFinally, act, named)).start).toBe("first");
  });

  it("adds nothing at a place that is not there", () => {
    for (const place of [
      after("ghost"),
      firstIn("ghost"),
      firstIn("tidy"),
      firstIn("plan"),
      newPath("ghost"),
      newPath("rollBack"),
      newPath("drop"),
    ]) {
      expect(add(place), JSON.stringify(place)).toBe(release);
    }
    expect(add(firstInMain, act, notAList)).toBe(notAList);
  });
});

describe("removeStep", () => {
  const remove = (stepId: string, from = release) => removeStep(from, id(stepId));

  it("joins the step before to the step after, and takes the step's own edges away", () => {
    expect(show(remove("shift"))).toEqual({
      ...shown,
      nodes: "plan approve check rollBack tidy drop look",
      edges: [main[0], "approve Approved check", failures[0], failures[2], ...path],
    });
  });

  it("starts at the next step when the first is removed", () => {
    expect(show(remove("plan"))).toEqual({
      ...shown,
      start: "approve",
      nodes: "approve shift check rollBack tidy drop look",
      edges: [...main.slice(1), ...failures, ...path],
    });
  });

  it("leaves the step before the last with no edge for success, or with the end the last had", () => {
    expect(show(remove("check")).edges).toEqual([
      ...main.slice(0, 2),
      ...failures.slice(0, 2),
      ...path,
    ]);
    const ended = of("a b", {
      edges: [edge("a", "Approved", "b"), edge("b", "Succeeded", succeeded)],
    });
    expect(show(remove("b", ended)).edges).toEqual(["a Approved end"]);
  });

  it("points the steps that led to a failure path's first step at its next", () => {
    expect(show(remove("rollBack"))).toEqual({
      ...shown,
      nodes: "plan approve shift check tidy drop look",
      edges: [...main, failures[0], "shift Failed tidy", "check Failed tidy", path[1]],
    });
    expect(show(remove("tidy")).edges).toEqual([
      ...main,
      ...failures,
      "rollBack Succeeded fail:Skip",
    ]);
  });

  it("takes a failure path's edges away with its only step", () => {
    expect(show(remove("tidy", remove("rollBack")))).toEqual({
      ...shown,
      nodes: "plan approve shift check drop look",
      edges: [...main, failures[0]],
    });
  });

  it("removes a `finally` step", () => {
    expect(show(remove("drop"))).toEqual({
      ...shown,
      nodes: "plan approve shift check rollBack tidy look",
      finally: "look",
    });
  });

  it("leaves `start` naming no step when the main path's last step goes", () => {
    const one = of("a f", { finally: ["f"] });
    expect(show(remove("a", one))).toEqual({ start: "a", nodes: "f", edges: [], finally: "f" });
    expect(listShape(remove("a", one))).toEqual(
      Result.succeed({ main: [], failurePaths: [], finally: ["f"] }),
    );
  });

  it("leaves what names the step for the validator: an input bound to it, and a check", () => {
    const removed = remove("plan");
    expect(removed.nodes.find((node) => node.id === "tidy")?.inputs).toEqual(
      release.nodes.find((node) => node.id === "tidy")?.inputs,
    );
    expect(removed.invariants).toEqual(release.invariants);
    expect(removed.inputs).toEqual(release.inputs);
  });

  it("removes nothing for a step that is not there, or of a recipe that is not a list", () => {
    expect(remove("ghost")).toBe(release);
    expect(remove("a", notAList)).toBe(notAList);
  });
});

describe("moveStep", () => {
  const move = (stepId: string, place: StepPlace, from = release) =>
    moveStep(from, blocks, id(stepId), place);

  it("moves a step along the main path, with where it leads when it fails", () => {
    expect(show(move("check", after("plan")))).toEqual({
      ...shown,
      nodes: "plan check approve shift rollBack tidy drop look",
      edges: [
        "plan Succeeded check",
        "check Succeeded approve",
        "approve Approved shift",
        "check Failed rollBack",
        "approve Denied fail:Run",
        "shift Failed rollBack",
        ...path,
      ],
    });
    expect(show(move("plan", after("check")))).toEqual({
      ...shown,
      start: "approve",
      nodes: "approve shift check plan rollBack tidy drop look",
      edges: [...main.slice(1), "check Succeeded plan", ...failures, ...path],
    });
    expect(show(move("check", firstInMain))).toEqual({
      ...shown,
      start: "check",
      nodes: "check plan approve shift rollBack tidy drop look",
      edges: [
        "check Succeeded plan",
        ...main.slice(0, 2),
        "check Failed rollBack",
        ...failures.slice(0, 2),
        ...path,
      ],
    });
  });

  it("drops a step's edges when it moves to `finally`, and gives it its block's when it moves out", () => {
    expect(show(move("shift", firstInFinally))).toEqual({
      ...shown,
      nodes: "plan approve check rollBack tidy shift drop look",
      edges: [main[0], "approve Approved check", failures[0], failures[2], ...path],
      finally: "shift drop look",
    });
    expect(show(move("approve", after("look")))).toEqual({
      ...shown,
      nodes: "plan shift check rollBack tidy drop look approve",
      edges: ["plan Succeeded shift", main[2], ...failures.slice(1), ...path],
      finally: "drop look approve",
    });
    expect(show(move("drop", after("plan")))).toEqual({
      ...shown,
      nodes: "plan drop approve shift check rollBack tidy look",
      edges: [
        "plan Succeeded drop",
        "drop Succeeded approve",
        ...main.slice(1),
        ...failures,
        ...path,
      ],
      finally: "look",
    });
    const gated = recipe({
      start: "a",
      nodes: [step("a", "t.act"), step("g", "t.gate")],
      finally: ["g"],
    });
    expect(show(move("g", firstInMain, gated)).edges).toEqual(["g Approved a"]);
    expect(show(move("look", after("drop"))).finally).toBe("drop look");
    expect(show(move("look", firstInFinally)).finally).toBe("look drop");
  });

  it("moves a step onto a failure path, where it keeps an end of its own and loses a failure path of its own", () => {
    expect(show(move("shift", after("tidy")))).toEqual({
      ...shown,
      nodes: "plan approve check rollBack tidy shift drop look",
      edges: [
        main[0],
        "approve Approved check",
        failures[0],
        failures[2],
        path[0],
        "tidy Succeeded shift",
        "shift Succeeded fail:Skip",
      ],
    });
    expect(show(move("approve", after("rollBack")))).toEqual({
      ...shown,
      nodes: "plan shift check rollBack approve tidy drop look",
      edges: [
        "plan Succeeded shift",
        main[2],
        ...failures.slice(1),
        "rollBack Succeeded approve",
        "approve Approved tidy",
        path[1],
        "approve Denied fail:Run",
      ],
    });
    expect(show(move("shift", firstIn("rollBack"))).edges).toEqual([
      main[0],
      "approve Approved check",
      failures[0],
      "check Failed shift",
      "shift Succeeded rollBack",
      ...path,
    ]);
    expect(show(move("approve", newPath("plan"))).edges).toEqual([
      "plan Succeeded shift",
      main[2],
      "plan Failed approve",
      ...failures.slice(1),
      ...path,
      "approve Approved fail:Run",
      "approve Denied fail:Run",
    ]);
    expect(show(move("shift", newPath("plan"))).edges).toEqual([
      main[0],
      "approve Approved check",
      "plan Failed shift",
      failures[0],
      failures[2],
      ...path,
      "shift Succeeded fail:Run",
    ]);
  });

  it("moves a failure path's first step out, and the steps that led to it lead to the next", () => {
    expect(show(move("rollBack", firstInMain))).toEqual({
      ...shown,
      start: "rollBack",
      nodes: "rollBack plan approve shift check tidy drop look",
      edges: [
        "rollBack Succeeded plan",
        ...main,
        failures[0],
        "shift Failed tidy",
        "check Failed tidy",
        path[1],
      ],
    });
    expect(show(move("tidy", firstIn("rollBack"))).edges).toEqual([
      ...main,
      failures[0],
      "shift Failed tidy",
      "check Failed tidy",
      "tidy Succeeded rollBack",
      "rollBack Succeeded fail:Skip",
    ]);
    expect(show(move("tidy", newPath("plan"))).edges).toEqual([
      ...main,
      "plan Failed tidy",
      ...failures,
      "rollBack Succeeded fail:Skip",
      "tidy Succeeded fail:Run",
    ]);
  });

  it("ends a failure path whose only step moves away: the steps that led to it take the default", () => {
    const one = of("a b x", {
      edges: [...chain("a", "b"), edge("a", "Failed", "x"), edge("b", "Failed", "x")],
    });
    expect(show(move("x", after("b"), one))).toEqual({
      start: "a",
      nodes: "a b x",
      edges: ["a Succeeded b", "b Succeeded x"],
      finally: "",
    });
  });

  it("moves nothing to a place that is not there, or that the step itself names", () => {
    for (const [stepId, place] of [
      ["ghost", after("plan")],
      ["shift", after("ghost")],
      ["shift", after("shift")],
      ["shift", firstIn("tidy")],
      ["shift", newPath("tidy")],
      ["shift", newPath("shift")],
      ["rollBack", firstIn("rollBack")],
      ["plan", newPath("drop")],
    ] as const) {
      expect(move(stepId, place), `${stepId} ${JSON.stringify(place)}`).toBe(release);
    }
    expect(move("a", after("b"), notAList)).toBe(notAList);
  });
});

describe("setFailureTarget and failureTargetOf", () => {
  const set = (stepId: string, target: FailureTarget, from = release) =>
    setFailureTarget(from, blocks, id(stepId), target);
  const path0 = (head: string): FailureTarget => ({ _tag: "Path", head: id(head) });
  const byDefault: FailureTarget = { _tag: "Default" };

  it("reads where a step leads when it fails", () => {
    expect(failureTargetOf(release, id("plan"))).toEqual(byDefault);
    expect(failureTargetOf(release, id("ghost"))).toEqual(byDefault);
    expect(failureTargetOf(release, id("approve"))).toEqual({ _tag: "EndFailed", undo: "Run" });
    expect(failureTargetOf(release, id("shift"))).toEqual(path0("rollBack"));
    expect(failureTargetOf(set("plan", { _tag: "EndSucceeded" }), id("plan"))).toEqual({
      _tag: "EndSucceeded",
    });
    expect(failureTargetOf(set("plan", { _tag: "EndFailed", undo: "Skip" }), id("plan"))).toEqual({
      _tag: "EndFailed",
      undo: "Skip",
    });
  });

  it("sets an end, a failure path or the default, by the outcome of the step's block", () => {
    expect(show(set("plan", { _tag: "EndFailed", undo: "Skip" })).edges).toEqual([
      ...main,
      "plan Failed fail:Skip",
      ...failures,
      ...path,
    ]);
    expect(show(set("shift", { _tag: "EndSucceeded" })).edges).toEqual([
      ...main,
      failures[0],
      "shift Failed end",
      failures[2],
      ...path,
    ]);
    expect(show(set("approve", path0("rollBack"))).edges).toEqual([
      ...main,
      "approve Denied rollBack",
      ...failures.slice(1),
      ...path,
    ]);
    expect(show(set("approve", byDefault))).toEqual({
      ...shown,
      edges: [...main, ...failures.slice(1), ...path],
    });
    expect(show(set("plan", path0("rollBack"))).edges[3]).toBe("plan Failed rollBack");
    const gated = recipe({ start: "g", nodes: [step("g", "t.gate")] });
    expect(show(set("g", { _tag: "EndFailed", undo: "Run" }, gated)).edges).toEqual([
      "g Denied fail:Run",
    ]);
  });

  it("lets a failure-path step end the run, and not lead to a failure path", () => {
    expect(show(set("tidy", { _tag: "EndFailed", undo: "Run" })).edges).toEqual([
      ...main,
      ...failures,
      ...path,
      "tidy Failed fail:Run",
    ]);
    expect(set("tidy", path0("rollBack"))).toBe(release);
    expect(set("rollBack", path0("rollBack"))).toBe(release);
  });

  // M4 decision 22: nothing is removed for the person.
  it("keeps a failure path that nothing leads to any more", () => {
    const orphaned = set("check", byDefault, set("shift", byDefault));
    expect(show(orphaned)).toEqual({ ...shown, edges: [...main, failures[0], ...path] });
    expect(listShape(orphaned)).toEqual(
      Result.succeed({
        main: ["plan", "approve", "shift", "check"],
        failurePaths: [{ steps: ["rollBack", "tidy"], from: [] }],
        finally: ["drop", "look"],
      }),
    );
    expect(show(set("plan", path0("rollBack"), orphaned)).edges).toEqual([
      ...main,
      "plan Failed rollBack",
      failures[0],
      ...path,
    ]);
  });

  it("changes nothing for a `finally` step, a step or a path that is not there, or a step inside a path", () => {
    expect(set("drop", { _tag: "EndFailed", undo: "Run" })).toBe(release);
    expect(set("drop", byDefault)).toBe(release);
    expect(set("ghost", byDefault)).toBe(release);
    expect(set("plan", path0("ghost"))).toBe(release);
    expect(set("plan", path0("tidy"))).toBe(release);
    expect(set("plan", path0("approve"))).toBe(release);
    expect(set("a", byDefault, notAList)).toBe(notAList);
  });
});

describe("setFailurePathEnd", () => {
  const end = (head: string, undo: "Run" | "Skip", from = release) =>
    setFailurePathEnd(from, blocks, id(head), undo);

  it("sets whether the run undoes after a failure path", () => {
    expect(show(end("rollBack", "Run"))).toEqual({
      ...shown,
      edges: [...main, ...failures, path[0], "tidy Succeeded fail:Run"],
    });
    const open = recipe({
      start: "a",
      nodes: [step("a", "t.act"), step("x", "t.act"), step("g", "t.gate"), step("y", "t.act")],
      edges: [
        edge("a", "Failed", "x"),
        edge("x", "Succeeded", "g"),
        edge("y", "Succeeded", succeeded),
      ],
    });
    expect(show(end("x", "Skip", open)).edges).toEqual([
      "a Failed x",
      "x Succeeded g",
      "g Approved fail:Skip",
      "y Succeeded end",
    ]);
    expect(show(end("y", "Skip", open)).edges).toEqual([
      "a Failed x",
      "x Succeeded g",
      "y Succeeded fail:Skip",
    ]);
  });

  it("changes nothing for a step that is not the first of a failure path", () => {
    expect(end("tidy", "Run")).toBe(release);
    expect(end("plan", "Run")).toBe(release);
    expect(end("drop", "Run")).toBe(release);
    expect(end("ghost", "Run")).toBe(release);
    expect(end("a", "Run", notAList)).toBe(notAList);
  });
});

describe("setBlock", () => {
  const set = (stepId: string, blockId: string, version = 1, from = release) =>
    setBlock(from, blocks, id(stepId), block(blockId), Schema.decodeSync(Version)(version));
  const nodeOf = (from: Recipe, stepId: string) => from.nodes.find((node) => node.id === stepId);

  it("sets the block, keeps the inputs the new block has, and gives the edges its outcomes", () => {
    const gated = set("shift", "t.gate");
    expect(nodeOf(gated, "shift")).toEqual({
      _tag: "Step",
      id: "shift",
      block: "t.gate",
      version: 1,
      inputs: {},
    });
    expect(show(gated)).toEqual({
      ...shown,
      edges: [
        main[0],
        main[1],
        "shift Approved check",
        failures[0],
        "shift Denied rollBack",
        failures[2],
        ...path,
      ],
    });
    expect(show(set("approve", "t.act")).edges).toEqual([
      main[0],
      "approve Succeeded shift",
      main[2],
      "approve Failed fail:Run",
      ...failures.slice(1),
      ...path,
    ]);
    expect(show(set("approve", "t.pick"))).toEqual(shown);
    expect(show(set("shift", "t.check"))).toEqual(shown);
  });

  it("keeps an input by its name, and a for-each as it is", () => {
    const both = setBinding(release, id("shift"), name("thing"), { _tag: "ForEachItem" });
    expect(nodeOf(set("shift", "t.each", 1, both), "shift")?.inputs).toEqual({
      thing: { _tag: "ForEachItem" },
    });
    expect(nodeOf(set("shift", "t.write", 1, both), "shift")?.inputs).toEqual({
      target: { _tag: "RecipeInput", name: "target" },
    });
    expect(nodeOf(set("look", "t.each"), "look")).toEqual({
      ...nodeOf(release, "look"),
      block: "t.each",
    });
    // An inherited property is no input of the block.
    const odd = setBinding(release, id("shift"), name("toString"), { _tag: "ForEachItem" });
    expect(Object.keys(nodeOf(set("shift", "t.write", 1, odd), "shift")?.inputs ?? {})).toEqual([
      "target",
    ]);
  });

  // M4 decision 23: a block the catalog does not have counts as one that succeeds or fails.
  it("keeps the inputs of a block the catalog does not have, and gives its edges a success and a failure", () => {
    const unknown = set("approve", "t.nowhere");
    expect(nodeOf(unknown, "approve")).toEqual({
      ...nodeOf(release, "approve"),
      block: "t.nowhere",
    });
    expect(show(unknown).edges).toEqual([
      main[0],
      "approve Succeeded shift",
      main[2],
      "approve Failed fail:Run",
      ...failures.slice(1),
      ...path,
    ]);
    // A gate of another version is another block.
    const other = set("shift", "t.gate", 2);
    expect(nodeOf(other, "shift")).toEqual({
      ...nodeOf(release, "shift"),
      block: "t.gate",
      version: 2,
    });
    expect(show(other)).toEqual(shown);
  });

  it("works on a recipe that is not a list, and changes nothing for a step that is not there", () => {
    expect(show(set("a", "t.gate", 1, notAList)).edges).toEqual(["a Denied b", "b Failed a"]);
    expect(set("ghost", "t.gate")).toBe(release);
    expect(set("ghost", "t.nowhere")).toBe(release);
  });
});

describe("the edits of one step's inputs", () => {
  const nodeOf = (from: Recipe, stepId: string) => from.nodes.find((node) => node.id === stepId);
  const literal = { _tag: "Literal", value: "x" } as const;

  it("bind an input, in place of what it was bound to, and unbind it", () => {
    const bound = setBinding(release, id("shift"), name("note"), literal);
    expect(nodeOf(bound, "shift")?.inputs).toEqual({
      target: { _tag: "RecipeInput", name: "target" },
      note: literal,
    });
    expect(
      nodeOf(setBinding(bound, id("shift"), name("target"), literal), "shift")?.inputs,
    ).toEqual({
      target: literal,
      note: literal,
    });
    expect(bound.nodes.filter((node) => node.id !== "shift")).toEqual(
      release.nodes.filter((node) => node.id !== "shift"),
    );
    expect(clearBinding(bound, id("shift"), name("note"))).toEqual(release);
    expect(clearBinding(release, id("shift"), name("note"))).toEqual(release);
    expect(setBinding(release, id("ghost"), name("note"), literal)).toBe(release);
    expect(clearBinding(release, id("ghost"), name("target"))).toBe(release);
  });

  it("make a step run for each item of a list, and once", () => {
    const forEach = {
      over: { _tag: "RecipeInput", name: name("things") },
      onItemFailure: "Continue",
    } as const;
    const each = setForEach(release, id("shift"), forEach);
    expect(nodeOf(each, "shift")).toEqual({ ...nodeOf(release, "shift"), forEach });
    expect(clearForEach(each, id("shift"))).toEqual(release);
    const once = clearForEach(release, id("look"));
    expect(nodeOf(once, "look")).toEqual({
      _tag: "Step",
      id: "look",
      block: "t.eachPlain",
      version: 1,
      inputs: { thing: { _tag: "ForEachItem" } },
    });
    expect(Object.keys(nodeOf(once, "look") ?? {})).not.toContain("forEach");
    expect(setForEach(release, id("ghost"), forEach)).toBe(release);
    expect(clearForEach(release, id("ghost"))).toBe(release);
  });
});

describe("renameStep", () => {
  const rename = (stepId: string, to: string, from = release) =>
    renameStep(from, id(stepId), id(to));
  const quoted = (from: Recipe, stepId: string) => JSON.stringify(from).includes(`"${stepId}"`);

  it("renames the step everywhere the document names it", () => {
    const renamed = rename("plan", "begin");
    expect(show(renamed)).toEqual({
      ...shown,
      start: "begin",
      nodes: "begin approve shift check rollBack tidy drop look",
      edges: ["begin Succeeded approve", ...main.slice(1), ...failures, ...path],
    });
    expect(renamed.nodes.find((node) => node.id === "tidy")?.inputs).toEqual({
      target: { _tag: "StepOutput", step: "begin", output: "database" },
    });
    expect(renamed.nodes.find((node) => node.id === "drop")?.inputs).toEqual({
      database: { _tag: "OptionalStepOutput", step: "begin", output: "database" },
    });
    expect(renamed.invariants[2]).toEqual({ rule: "CleanedUp", step: "begin", output: "database" });
    expect({ ...renamed, start: 0, nodes: 0, edges: 0, invariants: 0 }).toEqual({
      ...release,
      start: 0,
      nodes: 0,
      edges: 0,
      invariants: 0,
    });
  });

  it("renames it in every check that names a step", () => {
    const gated = addCheck(release, { rule: "DestroysOnlyApproved", gate: id("approve") });
    expect(rename("approve", "ok", gated).invariants.slice(5)).toEqual([
      { rule: "OnlyAfter", step: "check", requires: ["ok", "shift"] },
      { rule: "DestroysOnlyApproved", gate: "ok" },
    ]);
    expect(rename("shift", "move").invariants.slice(4)).toEqual([
      { rule: "AfterFailure", step: "move", then: "rollBack" },
      { rule: "OnlyAfter", step: "check", requires: ["approve", "move"] },
    ]);
    expect(rename("rollBack", "back").invariants[4]).toEqual({
      rule: "AfterFailure",
      step: "shift",
      then: "back",
    });
    expect(rename("check", "verify").invariants.slice(3)).toEqual([
      { rule: "RequiredForSuccess", step: "verify" },
      release.invariants[4],
      { rule: "OnlyAfter", step: "verify", requires: ["approve", "shift"] },
    ]);
    expect(rename("check", "verify").invariants.slice(0, 3)).toEqual(
      release.invariants.slice(0, 3),
    );
  });

  it("renames it in the edges, `finally` and what a for-each runs over", () => {
    expect(show(rename("rollBack", "back"))).toEqual({
      ...shown,
      nodes: "plan approve shift check back tidy drop look",
      edges: [
        ...main,
        failures[0],
        "shift Failed back",
        "check Failed back",
        "back Succeeded tidy",
        path[1],
      ],
    });
    expect(show(rename("drop", "wipe")).finally).toBe("wipe look");
    const over = setForEach(release, id("look"), {
      over: { _tag: "StepOutput", step: id("plan"), output: name("database") },
      onItemFailure: "Stop",
    });
    expect(rename("plan", "begin", over).nodes.find((node) => node.id === "look")?.forEach).toEqual(
      {
        over: { _tag: "StepOutput", step: "begin", output: "database" },
        onItemFailure: "Stop",
      },
    );
    expect(rename("plan", "begin").nodes.find((node) => node.id === "look")).toEqual(
      release.nodes.find((node) => node.id === "look"),
    );
  });

  it("leaves no trace of the old id", () => {
    for (const node of release.nodes) {
      expect(quoted(release, node.id)).toBe(true);
      expect([node.id, quoted(rename(node.id, "another"), node.id)]).toEqual([node.id, false]);
    }
  });

  it("renames in a recipe that is not a list", () => {
    expect(show(rename("a", "c", notAList)).edges).toEqual(["c Failed b", "b Failed c"]);
  });

  it("keeps `start` off a step that takes the id it has while it names none", () => {
    const last = of("f", { start: "step1", finally: ["f"] });
    expect(show(rename("f", "step1", last))).toEqual({
      start: "step2",
      nodes: "step1",
      edges: [],
      finally: "step1",
    });
    expect(show(rename("f", "g", last)).start).toBe("step1");
    const taken = of("f step2", { start: "step1", finally: ["f", "step2"] });
    expect(show(rename("f", "step1", taken)).start).toBe("step3");
  });

  it("changes nothing for a step that is not there, or an id a step has", () => {
    expect(rename("ghost", "another")).toBe(release);
    expect(rename("plan", "check")).toBe(release);
    expect(rename("plan", "plan")).toBe(release);
  });
});

describe("the edits of Details", () => {
  const things = name("things");
  const target = name("target");

  it("set the title and the description", () => {
    expect(setTitle(release, "A release")).toEqual({ ...release, title: "A release" });
    expect(setDescription(release, "In stages.")).toEqual({
      ...release,
      description: "In stages.",
    });
  });

  it("add a recipe input, and not one the recipe has", () => {
    const added = addInput(release, name("note"), { _tag: "Text" });
    expect(added).toEqual({ ...release, inputs: { ...release.inputs, note: { type: text } } });
    expect(Object.keys(added.inputs)).toEqual(["things", "target", "note"]);
    expect(addInput(release, target, { _tag: "Text" })).toBe(release);
    // A name every object has is still a name no input has.
    expect(Object.keys(addInput(release, name("toString"), { _tag: "Text" }).inputs)).toContain(
      "toString",
    );
  });

  it("rename a recipe input in its place, in what is bound to it and in the checks that name it", () => {
    const renamed = renameInput(release, target, name("worker"));
    expect(Object.entries(renamed.inputs)).toEqual([
      ["things", { type: { _tag: "List", item: database } }],
      ["worker", { type: database }],
    ]);
    expect(renamed.nodes.map((node) => node.inputs[target])).toEqual([
      undefined,
      undefined,
      { _tag: "RecipeInput", name: "worker" },
      undefined,
      { _tag: "RecipeInput", name: "worker" },
      fromStep("plan", "database"),
      undefined,
      undefined,
    ]);
    expect(renamed.invariants).toEqual([
      release.invariants[0],
      { rule: "NoWriteBeforeApproval", input: "worker" },
      ...release.invariants.slice(2),
    ]);
    const listed = renameInput(release, things, name("stacks"));
    expect(listed.nodes.at(-1)?.forEach).toEqual({
      over: fromRecipe("stacks"),
      onItemFailure: "Stop",
    });
    expect(listed.invariants.slice(0, 2)).toEqual([
      { rule: "NeverWritten", input: "stacks" },
      release.invariants[1],
    ]);
    expect(JSON.stringify(listed)).not.toContain('"things"');
    expect({ ...renamed, inputs: 0, nodes: 0, invariants: 0 }).toEqual({
      ...release,
      inputs: 0,
      nodes: 0,
      invariants: 0,
    });
  });

  it("rename nothing for an input that is not there, or to a name an input has", () => {
    expect(renameInput(release, name("ghost"), name("worker"))).toBe(release);
    expect(renameInput(release, target, things)).toBe(release);
    expect(renameInput(release, target, target)).toBe(release);
    expect(renameInput(release, name("toString"), name("worker"))).toBe(release);
  });

  it("remove a recipe input, and leave what names it for the validator", () => {
    const removed = removeInput(release, target);
    expect(removed).toEqual({ ...release, inputs: { things: release.inputs[things] } });
    expect(removeInput(release, name("ghost"))).toBe(release);
    expect(removeInput(release, name("toString"))).toBe(release);
  });

  it("give a recipe input another type in its place, and nothing to an input that is not there", () => {
    const retyped = setInputType(release, target, { _tag: "Text" });
    expect(Object.entries(retyped.inputs)).toEqual([
      ["things", release.inputs[things]],
      ["target", { type: { _tag: "Text" } }],
    ]);
    expect({ ...retyped, inputs: 0 }).toEqual({ ...release, inputs: 0 });
    expect(setInputType(release, name("ghost"), { _tag: "Text" })).toBe(release);
    expect(setInputType(release, name("toString"), { _tag: "Text" })).toBe(release);
  });

  it("declare a check once, and take one away", () => {
    const check = { rule: "RequiredForSuccess", step: id("shift") } as const;
    const added = addCheck(release, check);
    expect(added).toEqual({ ...release, invariants: [...release.invariants, check] });
    expect(addCheck(added, { ...check })).toBe(added);
    expect(removeCheck(added, { ...check })).toEqual(release);
    expect(removeCheck(release, check)).toBe(release);
    expect(removeCheck(release, { rule: "NeverWritten", input: things }).invariants).toEqual(
      release.invariants.slice(1),
    );
  });

  it("tell two checks apart by their rule and everything they name", () => {
    const only = (step: string, ...requires: readonly [string, ...Array<string>]) =>
      ({
        rule: "OnlyAfter",
        step: id(step),
        requires: [id(requires[0]), ...requires.slice(1).map((each) => id(each))],
      }) as const;
    expect(sameCheck(only("a", "b", "c"), only("a", "b", "c"))).toBe(true);
    expect(sameCheck(only("a", "b", "c"), only("a", "c", "b"))).toBe(false);
    expect(sameCheck(only("a", "b"), only("a", "b", "c"))).toBe(false);
    expect(
      sameCheck(
        { rule: "NeverWritten", input: things },
        { rule: "NoWriteBeforeApproval", input: things },
      ),
    ).toBe(false);
    expect(
      sameCheck({ rule: "NeverWritten", input: things }, { rule: "NeverWritten", input: target }),
    ).toBe(false);
  });
});

describe("StepPlace and FailureTarget", () => {
  const strict = { onExcessProperty: "error" } as const;
  const takes = (schema: Schema.Codec<unknown, unknown>, value: unknown) =>
    Result.isSuccess(Schema.decodeUnknownResult(schema, strict)(value));

  const throughJson = (place: StepPlace): Schema.Json => {
    const sent = JSON.stringify(place);
    return Schema.decodeUnknownSync(Schema.Json)(JSON.parse(sent));
  };

  it("are data a Message can carry", () => {
    for (const place of [after("a"), firstIn("a"), newPath("a"), firstInMain, firstInFinally]) {
      expect([place._tag, takes(StepPlace, throughJson(place))]).toEqual([place._tag, true]);
    }
    expect(takes(StepPlace, { _tag: "After" })).toBe(false);
    expect(takes(StepPlace, { _tag: "After", step: "not an id" })).toBe(false);
    expect(takes(StepPlace, { _tag: "FirstInFailurePath" })).toBe(false);
    expect(takes(StepPlace, { _tag: "NewFailurePath" })).toBe(false);
    expect(takes(StepPlace, { _tag: "Last" })).toBe(false);
    for (const target of [
      { _tag: "Default" },
      { _tag: "EndFailed", undo: "Run" },
      { _tag: "EndFailed", undo: "Skip" },
      { _tag: "EndSucceeded" },
      { _tag: "Path", head: "a" },
    ]) {
      expect([target, takes(FailureTarget, target)]).toEqual([target, true]);
    }
    expect(takes(FailureTarget, { _tag: "EndFailed", undo: "Maybe" })).toBe(false);
    expect(takes(FailureTarget, { _tag: "Path" })).toBe(false);
    expect(takes(FailureTarget, { _tag: "End" })).toBe(false);
  });
});
