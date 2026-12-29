import type { Recipe } from "@aemeth/core";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { AppRoute } from "../routes";
import {
  draftOf,
  drillHolding,
  drillLeavingTemp,
  drillLooping,
  drillManyPaths,
  drillTooLarge,
  drillUnknownInput,
  drillWithCheck,
  publishedOf,
} from "../testing/editorPages";
import { catalog, recipeIdOf } from "../testing/logs";
import { now } from "../testing/runs";
import { checksOf } from "#domain/spine";
import { RecipeEditorNoDeps } from "./RecipeEditor";

// The checks in the editor (M4 Part E, E1; the boards "a check fails" and "wrong wiring"): a
// Scene for each stage of the validator, each with a draft that stops there, and the path of a
// failing check lit on the cards.

const propsOf = (recipe: Recipe, drawer: "checks" | null = "checks") => ({
  route: AppRoute.RecipeEdit({
    params: { recipeId: recipeIdOf(recipe.id) },
    search: drawer === null ? { tab: "steps" } : { tab: "steps", drawer },
  }),
  initial: draftOf(recipe, now),
  published: publishedOf(draftOf(recipe, now)),
  catalog: { blocks: catalog.map((spec) => ({ spec, implemented: true })) },
  timeZone: "UTC",
  theme: "System" as const,
});

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });
const drawer = HtmlLocator.role("complementary", { name: "Checks" });
const inDrawer = (locator: Parameters<typeof Locator.inside>[1]) => Locator.inside(drawer, locator);
const within = (text: string) => Locator.text(text, { exact: false });
const steps = HtmlLocator.role("list", { name: "Steps" });
const onCards = (text: string) => Locator.inside(steps, within(text));
const pathShown = HtmlLocator.role("status", { name: "Path shown" });
const holds = HtmlLocator.role("img", { name: "Holds" });

describe("RecipeEditor's checks", () => {
  it.effect("the checks' button opens the drawer, which it is pressed for", () =>
    Effect.gen(function* () {
      const closed = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillHolding(), null));
      closed
        .expect(button(/checks hold/u))
        .toHaveAttribute("aria-pressed", "false")
        .expect(drawer)
        .toBeAbsent();
      const open = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillHolding()));
      open
        .expect(button(/checks hold/u))
        .toHaveAttribute("aria-pressed", "true")
        .expect(inDrawer(button("Close the checks")))
        .toExist();
    }),
  );

  it.effect("they hold: every check marked as holding, and the path chooser over the spine", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillHolding()));
      const count = checksOf(drillHolding()).length;
      s.expect(inDrawer(within(`${count} checks hold`)))
        .toExist()
        .expect(inDrawer(holds))
        .toHaveCount(count)
        .expect(inDrawer(within("Checked as you edit, and again by the engine when you publish.")))
        .toExist()
        .expect(HtmlLocator.role("group", { name: "Path" }))
        .toExist()
        .expect(Locator.text("Path · 27 in all"))
        .toExist();
    }),
  );

  it.effect(
    "Invariants: a row per failing rule with its paths, and Show path lights the shortest",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillLeavingTemp()));
        s.expect(button(/^2 checks fail/u))
          .toExist()
          .expect(inDrawer(within("2 fail")))
          .toExist()
          .expect(
            inDrawer(
              within(
                `${checksOf(drillLeavingTemp()).filter((check) => !["TemporaryCleanedUp", "CleanedUp"].includes(check.rule)).length} hold`,
              ),
            ),
          )
          .toExist()
          .expect(inDrawer(Locator.text("TemporaryCleanedUp")))
          .toExist()
          .expect(inDrawer(Locator.text("CleanedUp")))
          .toExist()
          .expect(inDrawer(within("always on · 10 paths")))
          .toExist()
          .expect(inDrawer(within("this recipe · 10 paths")))
          .toExist()
          .expect(inDrawer(button(/^Show the path of /u)))
          .toHaveCount(2)
          // Nothing is lit until a path is asked for; the chooser is not there, since the
          // draft does not hold.
          .expect(Locator.text("Showing a failing path", { exact: false }))
          .toBeAbsent()
          .expect(HtmlLocator.role("group", { name: "Path" }))
          .toBeAbsent()
          .click(inDrawer(button("Show the path of TemporaryCleanedUp")))
          .expect(inDrawer(button("Showing the path of TemporaryCleanedUp")))
          .toHaveAttribute("aria-pressed", "true")
          .expect(pathShown)
          .toHaveText(/Showing a failing path/u)
          .expect(onCards("breaks TemporaryCleanedUp"))
          .toExist()
          .expect(onCards("not reached"))
          .toExist()
          .click(button("Stop showing"))
          .expect(Locator.text("Showing a failing path", { exact: false }))
          .toBeAbsent();
      }),
  );

  it.effect(
    "Wiring: the problems with Go to, the checks have not run, and none marked as holding",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillWithCheck()));
        s.expect(inDrawer(within("1 problem with the wiring")))
          .toExist()
          .expect(inDrawer(Locator.text("Input not set")))
          .toExist()
          .expect(inDrawer(within("checkArchive needs archive and nothing is given to it.")))
          .toExist()
          .expect(inDrawer(button("Go to input")))
          .toExist()
          .expect(
            inDrawer(
              within(
                `The ${checksOf(drillWithCheck()).length} checks have not run, since the wiring has problems.`,
              ),
            ),
          )
          .toExist()
          .expect(holds)
          .toBeAbsent()
          .expect(onCards("archive: not set"))
          .toExist();
      }),
  );

  it.effect("Structure: what is named and is not there, on the card at fault", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillUnknownInput()));
      s.expect(button(/in its structure · the checks have not run/u))
        .toExist()
        .expect(inDrawer(Locator.text("No such input")))
        .toExist()
        .expect(
          inDrawer(
            within(
              "export's database takes the recipe input replica, which the recipe does not have.",
            ),
          ),
        )
        .toExist()
        .expect(inDrawer(within("since its structure has problems")))
        .toExist()
        .expect(onCards("replica: no such input"))
        .toExist()
        .expect(holds)
        .toBeAbsent();
    }),
  );

  it.effect("Size: too many steps", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillTooLarge()));
      s.expect(button(/Too large · the checks have not run/u))
        .toExist()
        .expect(inDrawer(Locator.text("Too many steps")))
        .toExist()
        .expect(
          inDrawer(
            within(`It has ${drillTooLarge().nodes.length} steps, and a recipe has at most 64.`),
          ),
        )
        .toExist()
        .expect(inDrawer(within("since the recipe is too large")))
        .toExist();
    }),
  );

  it.effect("Cycle: read-only here, and its checks still run in the drawer", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillLooping()));
      s.expect(within("This recipe can be read here, and not edited."))
        .toExist()
        .expect(inDrawer(Locator.text("Its steps loop")))
        .toExist()
        .expect(inDrawer(within("A run could go round for ever:")))
        .toExist()
        .expect(inDrawer(within("since its steps loop")))
        .toExist()
        // No spine is drawn, so there is nothing to go to.
        .expect(inDrawer(button(/^Go to /u)))
        .toBeAbsent();
    }),
  );

  it.effect("TooManyPaths: more paths than the checks walk", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillManyPaths()));
      s.expect(button(/Too many paths to walk · the checks have not run/u))
        .toExist()
        .expect(inDrawer(Locator.text("Too many paths")))
        .toExist()
        .expect(
          inDrawer(within("It has more than 10000 paths, which is more than the checks walk.")),
        )
        .toExist();
    }),
  );
});
