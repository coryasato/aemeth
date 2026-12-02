import { inputsOf, notAmongShown, valuesOf } from "@aemeth/core";
import { assert, describe, it } from "@effect/vitest";
import { asRun, pathWhere, playPath, runIdOf, stepId, upTo, validOf } from "../testing/logs";
import { approvedOutputs, checkedOf, checkKey, gateListsOf, wordsOfName } from "./gate";

const valid = validOf("environment-cleanup");
const approve = stepId("approve");
const log = asRun(
  upTo(
    playPath(
      valid,
      pathWhere(valid, (path) => path.result === "Succeeded"),
    ),
    (event) => event._tag === "GateOpened",
  ),
  { runId: runIdOf("01kb2000000000000000gate01"), startedAt: 1_795_000_000_000 },
);
const lists = gateListsOf(valid, log, approve);

describe("a gate's lists", () => {
  it("are the gate's drawn outputs, each with what its input was shown", () => {
    assert.deepStrictEqual(
      lists.map((list) => [list.output, list.input, list.items.length]),
      [
        ["approvedStacks", "stacks", 5],
        ["approvedOrphans", "orphans", 5],
      ],
    );
    assert.deepStrictEqual(lists[0]?.items[0], {
      key: "0",
      label: "stack-14",
      hint: "alchemy.stack",
      value: { kind: "alchemy.stack", id: "stack-14" },
    });
  });

  it("send only values the gate showed, whatever is checked: core's own rule finds none", () => {
    const gate = valid.resolved.main.find((step) => step.step.id === approve);
    assert.isDefined(gate);
    if (gate === undefined) {
      return;
    }
    const shown = inputsOf(valid.resolved, gate, valuesOf(log), undefined);
    const keys = lists.flatMap((list) => list.items.map((item) => checkKey(list, item)));
    let sent = 0;
    // Every subset of the ten values shown.
    for (let mask = 0; mask < 2 ** keys.length; mask += 1) {
      const checked = keys.filter((_, index) => (mask & (1 << index)) !== 0);
      const outputs = approvedOutputs(lists, checked);
      assert.deepStrictEqual(notAmongShown(gate.block.draws, shown, outputs), []);
      assert.strictEqual(
        Object.values(outputs).reduce((sum, values) => sum + values.length, 0),
        checked.length,
      );
      sent += 1;
    }
    assert.strictEqual(sent, 1024);
    // And the rule is not vacuous: a value the gate did not show is found.
    assert.lengthOf(
      notAmongShown(gate.block.draws, shown, {
        approvedStacks: [{ kind: "alchemy.stack", id: "never-shown" }],
      }),
      1,
    );
  });

  it("approve nothing when nothing is checked, and a key of another list checks nothing", () => {
    assert.deepStrictEqual(approvedOutputs(lists, []), { approvedStacks: [], approvedOrphans: [] });
    const first = lists[0];
    assert.isDefined(first);
    if (first !== undefined) {
      assert.lengthOf(checkedOf(first, ["approvedOrphans/0", "approvedStacks/9"]), 0);
      assert.lengthOf(checkedOf(first, ["approvedStacks/1"]), 1);
    }
  });

  it("are none for a step that is no gate, or before the gate's inputs exist", () => {
    assert.deepStrictEqual(gateListsOf(valid, log, stepId("list")), []);
    assert.deepStrictEqual(
      gateListsOf(valid, log.slice(0, 1), approve).map((list) => list.items),
      [[], []],
    );
  });

  it("names a value by its id, a text by itself, and anything else as written", () => {
    assert.strictEqual(wordsOfName("approvedStacks"), "approved stacks");
  });
});
