import { listShape, validate } from "@aemeth/core";
import type { Recipe } from "@aemeth/core";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { choicesOf } from "#domain/spine";
import { valueColumnsOf } from "#domain/values";
import { AppRoute } from "../routes";
import { draftOf, drillHolding, publishedOf } from "../testing/editorPages";
import { catalog, recipeIdOf } from "../testing/logs";
import { now } from "../testing/runs";
import { RecipeEditorNoDeps } from "./RecipeEditor";

// The path chooser and the values lane in the editor (M4 Part E, E2; the boards "a path chosen"
// and "values").

const propsOf = (recipe: Recipe, lane?: "values") => ({
  route: AppRoute.RecipeEdit({
    params: { recipeId: recipeIdOf(recipe.id) },
    search: lane === undefined ? { tab: "steps" } : { tab: "steps", lane },
  }),
  initial: draftOf(recipe, now),
  published: publishedOf(draftOf(recipe, now)),
  catalog: { blocks: catalog.map((spec) => ({ spec, implemented: true })) },
  timeZone: "UTC",
  theme: "System" as const,
});

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });
const chooser = HtmlLocator.role("group", { name: "Path" });
const steps = HtmlLocator.role("list", { name: "Steps" });
const within = (text: string) => Locator.text(text, { exact: false });

describe("RecipeEditor's path chooser and values lane", () => {
  it.effect("the chooser's choices and counts are validate's, and a choice lights its path", () =>
    Effect.gen(function* () {
      const draft = drillHolding();
      const valid = validate(draft, catalog);
      if (Result.isFailure(valid)) {
        return yield* Effect.die("the drill does not hold");
      }
      const choices = choicesOf(valid.success);
      // Each of the validator's paths is in exactly one choice.
      expect(choices.reduce((sum, choice) => sum + choice.paths.length, 0)).toBe(
        valid.success.paths.length,
      );
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(draft));
      s.expect(Locator.text(`Path · ${valid.success.paths.length} in all`))
        .toExist()
        .expect(Locator.inside(chooser, HtmlLocator.role("button")))
        .toHaveCount(choices.length);
      for (const choice of choices) {
        s.expect(
          Locator.inside(chooser, button(`${choice.label} ${choice.paths.length}`)),
        ).toExist();
      }
      s.expect(within("Choose a path to see where it leads."))
        .toExist()
        .click(Locator.inside(chooser, button(/^restore fails /u)))
        .expect(Locator.inside(chooser, button(/^restore fails /u)))
        .toHaveAttribute("aria-pressed", "true")
        .expect(within("ends as"))
        .toExist()
        .expect(Locator.inside(steps, within("fails here")))
        .toExist()
        .expect(Locator.inside(steps, within("not reached")))
        .toHaveCount(1)
        .click(Locator.inside(chooser, button(/^restore fails /u)))
        .expect(within("Choose a path to see where it leads."))
        .toExist();
    }),
  );

  it.effect("the lane switched to values: a column a value, giver to the last taker", () =>
    Effect.gen(function* () {
      const draft = drillHolding();
      const shape = listShape(draft);
      const columns = Result.isSuccess(shape) ? valueColumnsOf(draft, shape.success) : [];
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(draft, "values"));
      s.expect(button("Values"))
        .toHaveAttribute("aria-pressed", "true")
        .expect(button("Failure paths"))
        .toHaveAttribute("aria-pressed", "false")
        .expect(HtmlLocator.role("group", { name: "Input production: taken by export" }))
        .toExist()
        .expect(
          HtmlLocator.role("group", {
            name: "createTemp database: taken by restore, verify, destroyTemp",
          }),
        )
        .toExist()
        .expect(HtmlLocator.role("group", { name: "verify rowsCompared: taken by record" }))
        .toExist()
        .expect(Locator.className("vcol"))
        .toHaveCount(columns.length)
        .expect(Locator.and(Locator.className("vcell"), Locator.className("gives")))
        .toHaveCount(columns.filter((column) => column._tag === "Output").length)
        // What a Finally step takes only if it was made: destroyTemp, and record twice.
        .expect(Locator.text("if made"))
        .toHaveCount(3)
        .expect(within("A dashed line is a value a Finally step takes only if it was made."))
        .toExist();
    }),
  );

  it.effect("the lane is the failure paths' unless switched", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillHolding()));
      s.expect(button("Failure paths"))
        .toHaveAttribute("aria-pressed", "true")
        .expect(Locator.text("gives", { exact: false }))
        .toBeAbsent();
    }),
  );
});
