import { StepId } from "@aemeth/core";
import { Router } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Case } from "@effect/ui/testing";
import { Layer, Schema } from "effect";
import { AppRoute } from "../../routes";
import { engineWithDrafts } from "../../testing/editorPages";
import { fakeEngine } from "../../testing/fakeEngine";
import { recipeIdOf } from "../../testing/logs";
import { RecipeEditorPage } from "./RecipeEditorPage";

// The editor for each state Part D draws, for the workbench (`bun run dev`, then
// `/__workbench/`) and for the tests that mount them. Each draft is made from a recipe file by
// core's own edits, and answered by the fake engine with the block catalog.

const stepIdOf = Schema.decodeUnknownSync(StepId);

/** The editor's page as `App` holds it, without the frame. Only for the workbench and its tests. */
const UnframedRecipeEditorPage = Html.component({
  name: "UnframedRecipeEditorPage",
  props: Schema.Struct({ route: AppRoute.subset(["RecipeEdit"]), timeZone: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div.class("unframed").children(
      RecipeEditorPage(h, {
        key: h.props.route.params.recipeId,
        props: { route: h.props.route, timeZone: h.props.timeZone, theme: "System" },
        onEmit: { RequestedTheme: () => undefined },
      }),
    ),
});

/** The cases, with each draft saved a minute before `at`, drawn in `zone`. */
export const recipeEditorPageCases = (at: number, zone: string) => {
  const of = (id: string, step?: string) => {
    const route = AppRoute.RecipeEdit({
      params: { recipeId: recipeIdOf(id) },
      search:
        step === undefined
          ? { tab: "steps" }
          : { tab: "steps", step: stepIdOf(step), drawer: "step" },
    });
    return {
      props: { route, timeZone: zone },
      layer: Layer.mergeAll(
        Router.memory({ routes: AppRoute, url: AppRoute.print(route) }),
        fakeEngine(engineWithDrafts(at)),
      ),
    };
  };
  return Case.make(UnframedRecipeEditorPage, {
    theDraft: of("restore-drill"),
    aStepSelected: of("restore-drill", "restore"),
    anInputNotWired: of("restore-drill", "checkArchive"),
    tenSteps: of("gradual-release"),
    aFailurePathStep: of("gradual-release", "rollBack"),
    aFailurePathNothingLeadsTo: of("release-unreached", "rollBack"),
    forEach: of("environment-cleanup", "destroyStacks"),
    aGate: of("environment-cleanup", "approve"),
    elevenSteps: of("schema-migration"),
    readOnly: of("nightly-restore"),
    noStepsYet: of("nightly-export"),
    noDraft: of("secret-rotation"),
  });
};

/** The cases the workbench shows: now, in the browser's zone. */
export const RecipeEditorPageCases = recipeEditorPageCases(
  Date.now(),
  Intl.DateTimeFormat().resolvedOptions().timeZone,
);
