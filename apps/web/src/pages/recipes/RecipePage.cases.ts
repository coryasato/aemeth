import { Router } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Case } from "@effect/ui/testing";
import { Layer, Schema } from "effect";
import { AppRoute } from "../../routes";
import { fakeEngine } from "../../testing/fakeEngine";
import { recipeIdOf } from "../../testing/logs";
import { engineWithRecipes } from "../../testing/recipePages";
import { RecipePage } from "./RecipePage";

// A recipe's page for each of the seven recipe files, and the drill with a path chosen and
// stepped through, for the workbench (`bun run dev`, then `/__workbench/`) and for the tests
// that mount them. Each is the real file, answered by the fake engine with its blocks.

const Seed = Schema.Struct({
  choice: Schema.NullOr(Schema.String),
  at: Schema.NullOr(Schema.Finite),
});

/** A recipe's page as `App` holds it, without the frame. Only for the workbench and its tests. */
const UnframedRecipePage = Html.component({
  name: "UnframedRecipePage",
  props: Schema.Struct({
    route: AppRoute.subset(["Recipe"]),
    timeZone: Schema.String,
    initialPath: Schema.optional(Seed),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div.class("unframed").children(
      RecipePage(h, {
        key: h.props.route.params.recipeId,
        props: {
          route: h.props.route,
          timeZone: h.props.timeZone,
          theme: "System",
          initialPath: h.props.initialPath,
        },
        onEmit: { RequestedTheme: () => undefined },
      }),
    ),
});

/** The cases, with the drill's last runs started before `at`, drawn in `zone`. */
export const recipePageCases = (at: number, zone: string) => {
  const of = (id: string, initialPath?: typeof Seed.Type) => {
    const route = AppRoute.Recipe({
      params: { recipeId: recipeIdOf(id) },
      search: {},
    });
    return {
      props: { route, timeZone: zone, initialPath },
      layer: Layer.mergeAll(
        Router.memory({ routes: AppRoute, url: AppRoute.print(route) }),
        fakeEngine(engineWithRecipes(at)),
      ),
    };
  };
  return Case.make(UnframedRecipePage, {
    restoreDrill: of("restore-drill"),
    aPathChosen: of("restore-drill", { choice: "fails:restore", at: null }),
    steppedThrough: of("restore-drill", { choice: "fails:restore", at: 1 }),
    canceled: of("restore-drill", { choice: "canceled", at: null }),
    aSharedFailurePath: of("gradual-release", { choice: "fails:check50", at: null }),
    elevenSteps: of("schema-migration"),
    aGateAndForEach: of("environment-cleanup"),
    aGateDenied: of("environment-cleanup", { choice: "denied:approve", at: null }),
    noFinally: of("secret-rotation"),
    artifactsPipeline: of("artifacts-pipeline"),
    aemethRestoreDrill: of("aemeth-restore-drill"),
    noSuchRecipe: of("no-such-recipe"),
  });
};

/** The cases the workbench shows: now, in the browser's zone. */
export const RecipePageCases = recipePageCases(
  Date.now(),
  Intl.DateTimeFormat().resolvedOptions().timeZone,
);
