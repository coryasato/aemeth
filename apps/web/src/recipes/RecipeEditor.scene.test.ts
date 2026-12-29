import { renameStep, StepId } from "@aemeth/core";
import type { Recipe } from "@aemeth/core";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { AppRoute } from "../routes";
import {
  draftOf,
  drillRejoining,
  drillWithCheck,
  releaseUnreached,
  publishedOf,
} from "../testing/editorPages";
import { catalog, recipeIdOf, validOf } from "../testing/logs";
import { now } from "../testing/runs";
import { RecipeEditorNoDeps } from "./RecipeEditor";

// The editor's view, a Scene for each board of Part D (the design board's "Builder (M4)" page):
// the draft, a step selected, wiring an input, adding a step, ten steps, for each and read-only.

const stepIdOf = Schema.decodeUnknownSync(StepId);

const propsOf = (recipe: Recipe, step?: string) => ({
  route: AppRoute.RecipeEdit({
    params: { recipeId: recipeIdOf(recipe.id) },
    search: step === undefined ? { tab: "steps" } : { tab: "steps", step: stepIdOf(step) },
  }),
  initial: draftOf(recipe, now),
  published: publishedOf(draftOf(recipe, now)),
  catalog: { blocks: catalog.map((spec) => ({ spec, implemented: true })) },
  timeZone: "UTC",
  theme: "System" as const,
});

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });
const steps = HtmlLocator.role("list", { name: "Steps" });
const items = Locator.inside(steps, HtmlLocator.role("listitem"));
const drawer = (step: string) => HtmlLocator.role("complementary", { name: `Step ${step}` });
const within = (text: string) => Locator.text(text, { exact: false });

describe("RecipeEditor's view", () => {
  it.effect(
    "the draft: every card with its grip, where a step is added, and what the checks say",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillWithCheck()));
        s.expect(HtmlLocator.role("heading", { name: /^Restore drill v4$/u }))
          .toExist()
          .expect(Locator.text("draft", { exact: true }))
          .toExist()
          .expect(items)
          .toHaveCount(7)
          .expect(Locator.inside(steps, button(/^Move /u)))
          .toHaveCount(7)
          .expect(button("Move checkArchive"))
          .toHaveAttribute("aria-pressed", "false")
          .expect(button("+ Add a step to the main path"))
          .toHaveAttribute("aria-expanded", "false")
          .expect(button("+ Add a step to Finally"))
          .toExist()
          .expect(Locator.text("Main path"))
          .toExist()
          .expect(Locator.text("always runs, after any ending, in this order"))
          .toExist()
          .expect(Locator.inside(steps, within("If it fails: ends, failed, then Undo · Finally.")))
          .toHaveCount(5)
          .expect(Locator.text("1 wiring problem · the checks have not run", { exact: false }))
          .toExist()
          .expect(HtmlLocator.role("status", { name: "Draft" }))
          .toHaveText(/based on v3/u)
          // No step is selected: the drawer is closed.
          .expect(HtmlLocator.role("complementary"))
          .toBeAbsent();
      }),
  );

  it.effect("a step selected: what it takes on its card, and its editor in the drawer", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillWithCheck(), "restore"));
      const editor = drawer("restore");
      s.expect(
        Locator.inside(steps, within("Takes export ← export.export · into ← createTemp.database")),
      )
        .toExist()
        .expect(Locator.inside(editor, HtmlLocator.role("textbox", { name: "Step id" })))
        .toHaveValue("restore")
        .expect(Locator.inside(editor, HtmlLocator.role("combobox", { name: "Block" })))
        .toHaveValue("d1.importExport@1")
        .expect(Locator.inside(editor, button("export: export.export")))
        .toHaveAttribute("aria-expanded", "false")
        .expect(Locator.inside(editor, button("into: createTemp.database")))
        .toExist()
        .expect(Locator.inside(editor, within("a cloudflare.d1.database · required")))
        .toExist()
        .expect(
          Locator.inside(editor, HtmlLocator.role("checkbox", { name: "for each item of a list" })),
        )
        .toBeChecked(false)
        .expect(Locator.inside(editor, HtmlLocator.role("combobox", { name: "If it fails" })))
        .toHaveValue("Default")
        .expect(Locator.inside(editor, Locator.text("What the block declares")))
        .toExist()
        .expect(Locator.inside(editor, button("Remove step")))
        .toExist()
        .expect(Locator.inside(editor, button("Close the step")))
        .toExist();
    }),
  );

  it.effect("wiring an input: every source, whether it fits and why not", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        RecipeEditorNoDeps,
        propsOf(drillWithCheck(), "checkArchive"),
      );
      const editor = drawer("checkArchive");
      const picker = HtmlLocator.role("group", { name: "Where archive comes from" });
      s.expect(Locator.inside(editor, button("index: createTemp.database")))
        .toExist()
        .click(Locator.inside(editor, button("archive: choose where it comes from")))
        .expect(Locator.inside(editor, button("archive: choose where it comes from")))
        .toHaveAttribute("aria-expanded", "true")
        .expect(Locator.inside(picker, Locator.text("Recipe inputs")))
        .toExist()
        .expect(Locator.inside(picker, Locator.text("Outputs of other steps")))
        .toExist()
        .expect(Locator.inside(picker, Locator.text("Other")))
        .toExist()
        // The one bucket fits. With it the draft's wiring is whole, and its checks hold.
        .expect(Locator.inside(picker, button(/^archive · cloudflare\.r2\.bucket\s*fits$/u)))
        .toExist()
        .expect(
          Locator.inside(
            picker,
            button(/^production · cloudflare\.d1\.database\s*not a cloudflare\.r2\.bucket$/u),
          ),
        )
        .toBeDisabled()
        .expect(
          Locator.inside(picker, button(/^export\.export · .*not a cloudflare\.r2\.bucket$/u)),
        )
        .toBeDisabled()
        .expect(
          Locator.inside(
            picker,
            button(/^A value written here\s*a resource cannot be written in$/u),
          ),
        )
        .toBeDisabled()
        .expect(
          Locator.inside(
            picker,
            button(/^The item of this for-each\s*this step is not a for-each$/u),
          ),
        )
        .toBeDisabled()
        // The filter narrows the list by name.
        .type(
          Locator.inside(picker, HtmlLocator.role("searchbox", { name: "Filter" })),
          "createTemp",
        )
        .expect(Locator.inside(picker, HtmlLocator.role("button")))
        .toHaveCount(1);
    }),
  );

  it.effect("wiring an input: a source the checks would fail says which", () =>
    Effect.gen(function* () {
      const drill = { ...validOf("restore-drill").recipe };
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drill, "restore"));
      const picker = HtmlLocator.role("group", { name: "Where into comes from" });
      s.click(Locator.inside(drawer("restore"), button("into: createTemp.database")))
        .expect(
          Locator.inside(
            picker,
            button(
              /^production · cloudflare\.d1\.database\s*fits · 2 checks would fail: IrreversibleOnlyAfterApproval, NeverWritten$/u,
            ),
          ),
        )
        .toExist()
        .expect(
          Locator.inside(
            picker,
            button(/^createTemp\.database · cloudflare\.d1\.database\s*fits$/u),
          ),
        )
        .toExist();
    }),
  );

  it.effect("adding a step: the blocks that fit first, then the rest with what they lack", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(validOf("restore-drill").recipe));
      const picker = HtmlLocator.role("dialog", { name: "Add a step after verify" });
      s.click(button("+ Add a step to the main path"))
        .expect(button("+ Add a step to the main path"))
        .toHaveAttribute("aria-expanded", "true")
        .expect(Locator.inside(picker, within("Fits here: every input it needs can be fed")))
        .toExist()
        .expect(Locator.inside(picker, within("Needs something this recipe does not have yet")))
        .toExist()
        .expect(Locator.inside(picker, button(/^d1\.destroyDatabase v2.*fits$/u)))
        .toExist()
        .expect(
          Locator.inside(
            picker,
            button(/^archive\.checkReplay v1.*nothing here gives a cloudflare\.r2\.bucket$/u),
          ),
        )
        .toExist()
        .type(
          Locator.inside(picker, HtmlLocator.role("searchbox", { name: "Find a block" })),
          "no such block",
        )
        .expect(Locator.inside(picker, Locator.text("No block matches.")))
        .toExist()
        // Pressing what opened it closes it.
        .click(button("+ Add a step to the main path"))
        .expect(HtmlLocator.role("dialog"))
        .toBeAbsent();
    }),
  );

  it.effect("ten steps: a shared failure path as a list of its own, with what leads to it", () =>
    Effect.gen(function* () {
      const release = validOf("gradual-release").recipe;
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(release, "rollBack"));
      const path = HtmlLocator.role("list", { name: "Failure path at rollBack" });
      s.expect(items)
        .toHaveCount(9)
        .expect(Locator.inside(path, HtmlLocator.role("listitem")))
        .toHaveCount(1)
        .expect(Locator.inside(path, button("Move rollBack")))
        .toExist()
        .expect(Locator.inside(path, Locator.text("← 6 steps")))
        .toExist()
        .expect(
          Locator.inside(
            drawer("rollBack"),
            within("shift10, check10, shift50, check50, shift100, check100 lead here."),
          ),
        )
        .toExist()
        .expect(
          Locator.inside(
            drawer("rollBack"),
            HtmlLocator.role("combobox", { name: "After this failure path" }),
          ),
        )
        .toExist()
        // A gate is denied, not failed.
        .expect(Locator.inside(steps, within("If it is denied: ends, failed")))
        .toExist();
    }),
  );

  it.effect(
    "a failure path whose first step is named main is a list apart from the main path",
    () =>
      Effect.gen(function* () {
        const release = renameStep(
          validOf("gradual-release").recipe,
          stepIdOf("rollBack"),
          stepIdOf("main"),
        );
        const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(release));
        s.expect(items)
          .toHaveCount(9)
          .expect(
            Locator.inside(
              HtmlLocator.role("list", { name: "Failure path at main" }),
              HtmlLocator.role("listitem"),
            ),
          )
          .toHaveCount(1)
          .expect(button(/^Move /u))
          .toHaveCount(10);
      }),
  );

  it.effect("a failure path nothing leads to is drawn as one, and says so", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(releaseUnreached(), "rollBack"));
      s.expect(Locator.text("Nothing leads here"))
        .toExist()
        .expect(Locator.text("unreachable, by the checks"))
        .toExist()
        .expect(
          Locator.inside(
            HtmlLocator.role("list", { name: "Failure path at rollBack" }),
            HtmlLocator.role("listitem"),
          ),
        )
        .toHaveCount(1)
        .expect(
          Locator.inside(drawer("rollBack"), within("Nothing leads to this failure path yet")),
        )
        .toExist()
        .expect(within("in its structure · the checks have not run"))
        .toExist();
    }),
  );

  it.effect("for each: the list it runs over, and what happens when an item fails", () =>
    Effect.gen(function* () {
      const cleanup = validOf("environment-cleanup").recipe;
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(cleanup, "destroyStacks"));
      const editor = drawer("destroyStacks");
      s.expect(
        Locator.inside(editor, HtmlLocator.role("checkbox", { name: "for each item of a list" })),
      )
        .toBeChecked(true)
        .expect(Locator.inside(editor, button("The list: approve.approvedStacks")))
        .toExist()
        .expect(Locator.inside(editor, button("stack: the item of this for-each")))
        .toExist()
        .expect(Locator.inside(editor, HtmlLocator.role("combobox", { name: "If an item fails" })))
        .toHaveValue("Continue")
        .click(Locator.inside(editor, button("The list: approve.approvedStacks")))
        .expect(
          Locator.inside(
            HtmlLocator.role("group", { name: "Where the list comes from" }),
            button(/^approve\.approvedStacks · list of .*fits$/u),
          ),
        )
        .toExist();
    }),
  );

  it.effect("read-only: the reason, and the steps as the document has them", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(RecipeEditorNoDeps, propsOf(drillRejoining()));
      s.expect(Locator.text("read-only here"))
        .toExist()
        .expect(Locator.text("This recipe can be read here, and not edited."))
        .toExist()
        .expect(
          within(
            "exportFromReplica is on a failure path and leads back into the main path at createTemp.",
          ),
        )
        .toExist()
        .expect(items)
        .toHaveCount(7)
        .expect(Locator.inside(steps, within("fails → exportFromReplica")))
        .toExist()
        .expect(Locator.inside(steps, within("in Finally")))
        .toHaveCount(2)
        .expect(button(/^Move /u))
        .toBeAbsent();
    }),
  );
});
