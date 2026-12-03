import { recipeFiles } from "@aemeth/recipes";
import { cancelKey, layoutOf } from "@aemeth/spine";
import { describe, expect, it } from "@effect/vitest";
import { catalog, validOf } from "../testing/logs";
import { checksOf, choicesOf, endsOf, marksOf, shownMarksOf, touchesOf } from "./spine";

const valids = recipeFiles.map((file) => validOf(file.id));

describe("the path chooser's choices", () => {
  it("put each of the validator's paths in exactly one choice, for all seven recipe files", () => {
    let paths = 0;
    for (const valid of valids) {
      const choices = choicesOf(valid);
      const held = choices.flatMap((choice) => choice.paths);
      expect(held.toSorted((a, b) => a - b)).toEqual(valid.paths.map((_, index) => index));
      expect(choices.reduce((sum, choice) => sum + choice.paths.length, 0)).toBe(
        valid.paths.length,
      );
      // Every step going well comes first, and the cancel last.
      expect(choices[0]?.key).toBe("all");
      expect(choices.at(-1)?.key).toBe("canceled");
      expect(new Set(choices.map((choice) => choice.key)).size).toBe(choices.length);
      paths += valid.paths.length;
    }
    expect(paths).toBe(269);
  });

  it("stand for the drill's 27 paths as 3, 3, 3, 3, 3 and 12", () => {
    const choices = choicesOf(validOf("restore-drill"));
    expect(choices.map((choice) => [choice.label, choice.paths.length])).toEqual([
      ["All succeed", 3],
      ["export fails", 3],
      ["createTemp fails", 3],
      ["restore fails", 3],
      ["verify fails", 3],
      ["Canceled", 12],
    ]);
  });

  it("name a gate's denial, and a step's failure by the first step that fails", () => {
    const release = validOf("gradual-release");
    const labels = choicesOf(release).map((choice) => choice.label);
    expect(labels).toContain("approve denied");
    expect(labels).toContain("check50 fails");
    // The shared handler never heads a choice: a path on which it fails began with another failure.
    expect(labels).not.toContain("rollBack fails");
  });

  it("draw the path on which everything after the choice goes well", () => {
    for (const valid of valids) {
      for (const choice of choicesOf(valid)) {
        const shown = valid.paths[choice.shown];
        const cleanups = shown?.entries.filter((entry) => entry.phase !== "Main") ?? [];
        expect(cleanups.every((entry) => entry.outcome === "Succeeded")).toBe(true);
        expect(shown?.result).toBe(shown?.main.result);
      }
    }
  });

  it("say how a choice's paths end, and how many end otherwise", () => {
    const valid = validOf("restore-drill");
    const fails = choicesOf(valid).find((choice) => choice.key === "fails:restore");
    expect(fails).toBeDefined();
    if (fails !== undefined) {
      expect(endsOf(valid, fails)).toEqual({
        result: "Failed",
        total: 3,
        others: [{ result: "NeedsAttention", count: 2, when: "if a Finally step fails" }],
      });
    }
    // A choice's counts by result add up to its paths.
    for (const each of valids) {
      for (const choice of choicesOf(each)) {
        const ends = endsOf(each, choice);
        const same = choice.paths.filter((index) => each.paths[index]?.result === ends.result);
        expect(same.length + ends.others.reduce((sum, other) => sum + other.count, 0)).toBe(
          ends.total,
        );
      }
    }
    const rotation = validOf("secret-rotation");
    const whens = choicesOf(rotation).flatMap((choice) =>
      endsOf(rotation, choice).others.map((other) => other.when),
    );
    // It has no `finally`: only an undo can leave it needing attention.
    expect(new Set(whens)).toEqual(new Set(["if an undo fails"]));
  });
});

describe("a path's marks on the spine", () => {
  it("light, for every path of every recipe file, the one terminal the path ends at", () => {
    let walked = 0;
    for (const valid of valids) {
      const layout = layoutOf(valid.recipe, catalog);
      for (const [index, path] of valid.paths.entries()) {
        const marks = marksOf(valid, index, null);
        const reached = layout.terminals.filter((terminal) =>
          terminal.key === cancelKey
            ? marks.canceled
            : !marks.canceled &&
              layout.ways.some(
                (way) =>
                  marks.ways.has(way.key) &&
                  way.to._tag === "Terminal" &&
                  way.to.key === terminal.key,
              ),
        );
        expect(reached.map((terminal) => terminal.ending)).toEqual([path.main]);
        // Every way it takes is one the layout drew, and every card has its mark.
        for (const key of marks.ways) {
          expect(layout.ways.some((way) => way.key === key)).toBe(true);
        }
        expect([...marks.cards.keys()].toSorted()).toEqual(
          layout.cards.map((card) => card.step).toSorted(),
        );
        walked += 1;
      }
    }
    expect(walked).toBe(269);
  });

  it("step through every path one entry at a time: what is done, the step reached, what is not reached", () => {
    let stood = 0;
    for (const valid of valids) {
      for (const [index, path] of valid.paths.entries()) {
        for (const [at, entry] of path.entries.entries()) {
          const marks = marksOf(valid, index, at);
          expect(marks.steps).toBe(path.entries.length);
          const reached = [...marks.cards].filter(([, mark]) => mark.state === "Reached");
          expect(reached.map(([step]) => step)).toEqual([entry.step]);
          expect(reached[0]?.[1].note.startsWith(`Step ${at + 1} of ${path.entries.length}.`)).toBe(
            true,
          );
          const before = new Set<string>(path.entries.slice(0, at).map((each) => each.step));
          const on = new Set<string>(path.entries.map((each) => each.step));
          for (const [step, mark] of marks.cards) {
            if (step !== entry.step) {
              // A step behind is done, or keeps its mark if the path stopped at it.
              expect(mark.state === "Done" || mark.state === "StopsHere").toBe(before.has(step));
              expect(mark.state === "NotReached").toBe(!on.has(step));
            }
          }
          stood += 1;
        }
      }
    }
    expect(stood).toBeGreaterThan(1000);
  });

  it("say where the drill's restore fails, what is not reached, and what the step reached does", () => {
    const valid = validOf("restore-drill");
    const choice = choicesOf(valid).find((each) => each.key === "fails:restore");
    const shown = choice?.shown ?? -1;
    const still = marksOf(valid, shown, null);
    expect(still.cards.get("restore")).toEqual({ state: "StopsHere", note: "fails here" });
    expect(still.cards.get("verify")).toEqual({ state: "NotReached", note: "not reached" });
    expect(still.cards.get("export")).toEqual({ state: "Plain", note: "" });
    expect([...still.ways]).toEqual(["export/Succeeded", "createTemp/Succeeded", "restore/Failed"]);
    expect(still.steps).toBe(5);

    const second = marksOf(valid, shown, 1);
    expect(second.cards.get("export")).toEqual({ state: "Done", note: "1 · done" });
    // The sentence is the declaration's own, with the reason it gives for having no undo.
    expect(second.cards.get("createTemp")?.note).toMatch(
      /^Step 2 of 5\. Creates database, which this run must destroy\. It cannot be undone\. \S.*\.$/u,
    );
    expect(second.cards.get("restore")).toEqual({
      state: "Next",
      note: "next · fails on this path",
    });
    expect(second.cards.get("destroyTemp")).toEqual({ state: "Ahead", note: "" });
    expect(
      marksOf(valid, shown, 2)
        .cards.get("restore")
        ?.note.endsWith("On this path: fails on this path."),
    ).toBe(true);
  });

  it("say where the cancel that is shown lands", () => {
    const valid = validOf("restore-drill");
    const lands = (index: number) =>
      [...marksOf(valid, index, null).cards].flatMap(([step, mark]) =>
        mark.note.endsWith("the cancel shown lands before it") ? [step] : [],
      );
    const canceled = valid.paths.flatMap((path, index) =>
      path.main.result === "Cancelled" ? [{ path, index }] : [],
    );
    expect(canceled).toHaveLength(12);
    for (const { path, index } of canceled) {
      const ran = path.entries.filter((entry) => entry.phase === "Main").length;
      expect(lands(index)).toEqual([valid.recipe.nodes[ran]?.id]);
    }
    // A path that is not canceled says so of no step.
    expect(lands(valid.paths.findIndex((path) => path.main.result === "Succeeded"))).toEqual([]);
  });

  it("keep a step that failed or was denied marked once the stepping is past it", () => {
    let past = 0;
    for (const valid of valids) {
      for (const [index, path] of valid.paths.entries()) {
        for (const [place, entry] of path.entries.entries()) {
          const later = path.entries.findIndex(
            (each, at) => at > place && each.step !== entry.step,
          );
          const again = path.entries.some((each, at) => at > place && each.step === entry.step);
          if (later !== -1 && !again) {
            const mark = marksOf(valid, index, later).cards.get(entry.step);
            const went = entry.outcome === "Succeeded" || entry.outcome === "Approved";
            expect(mark?.state).toBe(went ? "Done" : "StopsHere");
            expect(mark?.note.endsWith(" · done") || mark?.note.endsWith(" · undone")).toBe(went);
            past += went ? 0 : 1;
          }
        }
      }
    }
    expect(past).toBeGreaterThan(100);
    const cleanup = validOf("environment-cleanup");
    const fails = choicesOf(cleanup).find((choice) => choice.key === "fails:destroyStacks");
    expect(marksOf(cleanup, fails?.shown ?? -1, 3).cards.get("destroyStacks")).toEqual({
      state: "StopsHere",
      note: "3 · failed",
    });
    const denied = choicesOf(cleanup).find((choice) => choice.key === "denied:approve");
    expect(marksOf(cleanup, denied?.shown ?? -1, 2).cards.get("approve")?.note).toBe("2 · denied");
  });

  it("say that a step's undo is next, when it is", () => {
    let said = 0;
    for (const valid of valids) {
      for (const [index, path] of valid.paths.entries()) {
        for (const [at, entry] of path.entries.entries()) {
          const next = path.entries[at + 1];
          if (next?.phase === "Undo" && next.step !== entry.step) {
            expect(marksOf(valid, index, at).cards.get(next.step)?.note).toContain(
              "its undo is next",
            );
            said += 1;
          }
        }
      }
    }
    expect(said).toBeGreaterThan(10);
  });

  it("order the choices as the spine does, whatever order the file lists its nodes in", () => {
    const valid = validOf("restore-drill");
    const shuffled = {
      ...valid,
      recipe: { ...valid.recipe, nodes: valid.recipe.nodes.toReversed() },
    };
    expect(choicesOf(shuffled).map((choice) => choice.label)).toEqual(
      choicesOf(valid).map((choice) => choice.label),
    );
  });

  it("say that a step is undone, and step through its undo", () => {
    const valid = validOf("secret-rotation");
    // A path on which a step is undone at least two entries after it ran.
    const places = (path: (typeof valid.paths)[number]) => {
      const undo = path.entries.findIndex((entry) => entry.phase === "Undo");
      const ran = path.entries.findIndex(
        (entry) => entry.phase === "Main" && entry.step === path.entries[undo]?.step,
      );
      return { undo, ran };
    };
    const index = valid.paths.findIndex((path) => {
      const { undo, ran } = places(path);
      return undo > ran + 1 && ran >= 0;
    });
    const path = valid.paths[index];
    const { undo, ran } = path === undefined ? { undo: -1, ran: -1 } : places(path);
    const step = path?.entries[undo]?.step ?? "";
    expect(marksOf(valid, index, null).cards.get(step)?.note).toContain("then undone");
    expect(marksOf(valid, index, ran + 1).cards.get(step)?.note).toBe(
      `${ran + 1} · done · ${undo === ran + 2 ? "its undo is next" : `undone at step ${undo + 1}`}`,
    );
    expect(marksOf(valid, index, undo).cards.get(step)?.note).toContain(`The undo of ${step}`);
  });
});

describe("what a card says", () => {
  it("names each value by what the recipe binds it to, with the plan's symbols", () => {
    const valid = validOf("restore-drill");
    const said = Object.fromEntries(
      [...valid.resolved.main, ...valid.resolved.finally].map((step) => [
        step.step.id,
        touchesOf(step.step, step.block),
      ]),
    );
    expect(said).toEqual({
      export: ["○ read production", "+ create export (expiring)"],
      createTemp: ["+ create database (temporary)"],
      restore: ["○ read export.export", "~ write createTemp.database"],
      verify: ["○ read createTemp.database"],
      destroyTemp: ["− destroy createTemp.database"],
      record: ["▪ record the run, in Aemeth"],
    });
    const cleanup = validOf("environment-cleanup");
    const gate = cleanup.resolved.main.find((step) => step.block.kind === "Gate");
    expect(gate === undefined ? [] : touchesOf(gate.step, gate.block)).toEqual([
      "shows its inputs and waits",
    ]);
    const each = cleanup.resolved.main.find((step) => step.step.id === "destroyStacks");
    expect(each === undefined ? [] : touchesOf(each.step, each.block)).toEqual([
      "− destroy each item",
    ]);
    expect(touchesOf(valid.resolved.start.step, undefined)).toEqual(["no such block here"]);
  });

  it("lists a recipe's checks: its own, then the two every recipe has", () => {
    const checks = checksOf(validOf("restore-drill").recipe);
    expect(checks.map((check) => [check.rule, check.alwaysOn])).toEqual([
      ["NeverWritten", false],
      ["CleanedUp", false],
      ["RequiredForSuccess", false],
      ["TemporaryCleanedUp", true],
      ["IrreversibleOnlyAfterApproval", true],
    ]);
    // Every rule a recipe file asserts has its sentence, ending in a full stop.
    for (const valid of valids) {
      for (const check of checksOf(valid.recipe)) {
        const words = check.says.map((part) => ("code" in part ? part.code : part.text)).join("");
        expect(words).toMatch(/^[A-Za-z].*\.$/u);
      }
    }
  });

  it("place a shown cancel as the chooser's marks do: never past a step that failed", () => {
    const { recipe } = validOf("gradual-release");
    const failing = recipe.edges.find((edge) => edge.on === "Failed" && edge.to._tag === "Step");
    expect(failing).toBeDefined();
    if (failing === undefined || failing.to._tag !== "Step") {
      return;
    }
    // Built by hand: the validator walks no cancel right after a failure, and the marks must not
    // follow the failure's edge if one is shown.
    const marks = shownMarksOf(recipe, {
      entries: [{ phase: "Main", step: failing.from, outcome: "Failed" }],
      main: { result: "Cancelled" },
      result: "Cancelled",
    });
    expect(marks.cards.get(failing.to.id)?.note).toBe("not reached");
  });
});
