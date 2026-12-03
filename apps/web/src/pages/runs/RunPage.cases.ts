import { Router, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Case } from "@effect/ui/testing";
import { Layer, Schema } from "effect";
import { AppRoute } from "../../routes";
import { fakeEngine } from "../../testing/fakeEngine";
import type { EngineState } from "../../testing/fakeEngine";
import { engineWith, ownOf, runPages } from "../../testing/runPages";
import type { RunFixture } from "../../testing/runPages";
import { RunPage } from "./RunPage";

// A run's page in each of the nine states of a run, and in the others the board draws, for the
// workbench (`bun run dev`, then `/__workbench/`) and for the tests that mount them. Each is a
// real recipe file played by core along one of its own paths, served by the fake engine.

const RoutedRunPageMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } });

/**
 * A run's page as `App` holds it, without the frame: the route follows the URL, so a tab, a
 * step or an event the page selects comes back to it. Only for the workbench and its tests.
 */
const RoutedRunPage = Html.component({
  name: "RoutedRunPage",
  props: Schema.Struct({ route: AppRoute, timeZone: Schema.String }),
  model: Schema.Struct({ route: AppRoute }),
  message: RoutedRunPageMessage,
}).make({
  init: ($) => ({ route: $.props.route }),
  update: { ChangedRoute: ($, { route }) => $.evolve({ route }) },
  subscriptions: ($) => [
    Router.subscription(AppRoute, $.model.route, (route) =>
      RoutedRunPageMessage.ChangedRoute({ route }),
    ),
  ],
  view: (h, { route }) =>
    h.div.class("unframed").children(
      route._tag === "Run"
        ? RunPage(h, {
            key: route.params.runId,
            props: { route, timeZone: h.props.timeZone, theme: "System" },
            onEmit: { RequestedTheme: () => undefined },
          })
        : h.p.class("prose state-line").children(`Opened ${AppRoute.print(route)}`),
    ),
});

type View = "timeline" | "log" | "resources";

/** The cases, with the runs started 4 minutes before `at`, drawn in `zone`. */
export const runPageCases = (at: number, zone: string) => {
  const runs = runPages(at - 4 * 60_000);
  const of = (run: RunFixture, view: View = "timeline", overrides: Partial<EngineState> = {}) => {
    const route = AppRoute.Run({ params: { runId: run.runId }, search: { view } });
    return {
      props: { route, timeZone: zone },
      layer: Layer.mergeAll(
        Router.memory({ routes: AppRoute, url: AppRoute.print(route) }),
        fakeEngine(engineWith(run, overrides)),
      ),
    };
  };
  return Case.make(RoutedRunPage, {
    notStarted: of(runs.notStarted),
    running: of(runs.running),
    waitingForApproval: of(runs.waiting),
    undoing: of(runs.undoing),
    finishing: of(runs.finishing),
    succeeded: of(runs.succeeded),
    failed: of(runs.failed),
    canceled: of(runs.canceled),
    needsAttention: of(runs.needsAttention),
    acknowledged: of(runs.acknowledged),
    overManyItems: of(runs.overItems),
    handlingAFailure: of(runs.handling),
    failedUndoSkipped: of(runs.undoSkipped),
    asItsEventLog: of(runs.succeeded, "log"),
    byItsResources: of(runs.needsAttention, "resources"),
    // Production's engine runs the drill of staging's index: its inputs carry the mark.
    ofAemethsOwn: of(runs.ownDrill, "resources", {
      me: { actor: "cory@example.com", kind: "Person", own: ownOf(runs.ownDrill, "staging") },
    }),
  });
};

/** The cases the workbench shows: now, in the browser's zone. */
export const RunPageCases = runPageCases(
  Date.now(),
  Intl.DateTimeFormat().resolvedOptions().timeZone,
);
