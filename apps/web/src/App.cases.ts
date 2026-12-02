import type { RunSummary } from "@aemeth/core";
import { Router } from "@effect/ui";
import { Case } from "@effect/ui/testing";
import { Layer } from "effect";
import { App } from "./App";
import { AppRoute } from "./routes";
import { engineState, fakeEngine } from "./testing/fakeEngine";
import type { EngineState } from "./testing/fakeEngine";
import { engineWithAllRecipes } from "./testing/recipePages";
import { attention, history, now, page, recipes, twelve } from "./testing/runs";

// The app's states for the workbench (`bun run dev`, then `/__workbench/`) and for its tests:
// the whole frame against a fake engine. `appCases` takes the moment and the zone to draw them
// at: the workbench gives the present and the browser's zone, a test fixed ones.

const day = 86_400_000;

/** The runs moved by whole days to the day of `at`, so that their times of day stay as written. */
const shifted = (runs: ReadonlyArray<RunSummary>, at: number): Array<RunSummary> => {
  const by = Math.floor(at / day) * day - Math.floor(now / day) * day;
  return runs.map((run): RunSummary => {
    const startedAt = run.startedAt + by;
    switch (run.state) {
      case "Running":
        return { ...run, startedAt };
      case "WaitingForApproval":
        return { ...run, startedAt, waitingSince: run.waitingSince + by };
      default:
        return { ...run, startedAt, endedAt: run.endedAt + by };
    }
  });
};

const engineAt = (url: string, state: EngineState) =>
  Layer.mergeAll(Router.memory({ routes: AppRoute, url }), fakeEngine(state));

const runs = AppRoute.Runs({ search: {} });

/** The app at an address, against an engine with every recipe file and the drill's last runs. */
const withRecipes = (url: string, at: number, zone: string) => {
  const route = AppRoute.parse(url);
  return {
    props: {
      route: route._tag === "Some" ? route.value : runs,
      timeZone: zone,
      initialTheme: "System" as const,
    },
    layer: engineAt(url, engineWithAllRecipes(at)),
  };
};

/** The app's cases, drawn on the day of `at` and in `zone`. */
export const appCases = (at: number, zone: string) =>
  Case.make(App, {
    // The recipe list, and the start panel's two steps (design decisions 46, 64 and 83).
    recipeList: withRecipes("/recipes", at, zone),
    recipeListSelected: withRecipes("/recipes?recipe=restore-drill", at, zone),
    startChooser: withRecipes("/?start=", at, zone),
    startForm: withRecipes("/?start=restore-drill", at, zone),
    startFormFromItsPage: withRecipes("/recipes/restore-drill?start=restore-drill", at, zone),
    startFormGateAndDuration: withRecipes("/?start=environment-cleanup", at, zone),
    startFormList: withRecipes("/?start=secret-rotation", at, zone),
    startFormNotBuilt: withRecipes("/recipes?start=artifacts-pipeline", at, zone),
    startFormNoSuchRecipe: withRecipes("/?start=no-such-recipe", at, zone),
    runList: {
      props: { route: runs, timeZone: zone, initialTheme: "System" },
      layer: engineAt(
        "/",
        engineState({ runs: shifted(page, at), attention: shifted(attention, at), recipes }),
      ),
    },
    twelveNeedYou: {
      props: { route: runs, timeZone: zone, initialTheme: "System" },
      layer: engineAt(
        "/",
        engineState({ runs: shifted(page, at), attention: shifted(twelve, at), recipes }),
      ),
    },
    manyRuns: {
      props: { route: runs, timeZone: zone, initialTheme: "System" },
      layer: engineAt(
        "/",
        engineState({
          runs: shifted(history(130), at),
          attention: shifted(attention, at),
          recipes,
        }),
      ),
    },
    noRunsYet: {
      props: { route: runs, timeZone: zone, initialTheme: "System" },
      layer: engineAt("/", engineState({ recipes })),
    },
    indexUnavailable: {
      props: { route: runs, timeZone: zone, initialTheme: "System" },
      layer: engineAt(
        "/",
        engineState({ refuse: { status: 503, body: { error: "IndexUnavailable" } } }),
      ),
    },
    navigationFolded: {
      props: { route: runs, timeZone: zone, initialTheme: "System" },
      model: { route: runs, folded: true, session: "Active", theme: "System" },
      layer: engineAt(
        "/",
        engineState({ runs: shifted(page, at), attention: shifted(attention, at), recipes }),
      ),
    },
    signedOut: {
      props: { route: runs, timeZone: zone, initialTheme: "System" },
      model: { route: runs, folded: false, session: "Ended", theme: "System" },
      layer: engineAt("/", engineState({ refuse: { status: 403, body: { error: "NoIdentity" } } })),
    },
    notFound: {
      props: {
        route: AppRoute.NotFound({ params: { "*": "no/such/page" } }),
        timeZone: zone,
        initialTheme: "System",
      },
      layer: engineAt("/no/such/page", engineState({ recipes })),
    },
  });

/** The cases the workbench shows: today, in the browser's zone. */
export const AppCases = appCases(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);
