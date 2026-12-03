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

// The editor for each state Parts D and E draw, for the workbench (`bun run dev`, then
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
  const of = (
    id: string,
    step?: string,
    more: Partial<Parameters<typeof AppRoute.RecipeEdit>[0]["search"]> = {},
  ) => {
    const route = AppRoute.RecipeEdit({
      params: { recipeId: recipeIdOf(id) },
      search: {
        ...(step === undefined
          ? { tab: "steps" as const }
          : { tab: "steps" as const, step: stepIdOf(step), drawer: "step" as const }),
        ...more,
      },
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
    // Part E
    checksHold: of("drill-holding", undefined, { drawer: "checks" }),
    checksFail: of("drill-leaving-temp", undefined, { drawer: "checks" }),
    wiringProblems: of("restore-drill", undefined, { drawer: "checks" }),
    structureProblem: of("drill-unknown-input", undefined, { drawer: "checks" }),
    readOnlyChecks: of("nightly-restore", undefined, { drawer: "checks" }),
    values: of("drill-holding", undefined, { lane: "values" }),
    details: of("restore-drill", undefined, { tab: "details" }),
    detailsFailing: of("drill-leaving-temp", undefined, { tab: "details" }),
  });
};

/** The cases the workbench shows: now, in the browser's zone. */
export const RecipeEditorPageCases = recipeEditorPageCases(
  Date.now(),
  Intl.DateTimeFormat().resolvedOptions().timeZone,
);
