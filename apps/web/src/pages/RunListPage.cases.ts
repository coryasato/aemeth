import { Router, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Case } from "@effect/ui/testing";
import { Layer, Schema } from "effect";
import { Api } from "#services/Api";
import { AppRoute } from "../routes";
import { engineState, fakeEngine } from "../testing/fakeEngine";
import { attention, failed, failedLog, page, recipes } from "../testing/runs";
import { RunListPage } from "./RunListPage";

// The run list with its preview open, for the workbench: a run that failed is selected, and the
// list beside it has two lines a row (design decisions 62 and 63).

const RunsRoute = AppRoute.subset(["Runs"]);

const RoutedRunListMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } });

/**
 * The run list as `App` holds it, without the frame: the route follows the URL, so a selection
 * the list writes comes back to it, and a run it opens is named. Only for the workbench.
 */
const RoutedRunList = Html.component({
  name: "RoutedRunList",
  props: Schema.Struct({ route: RunsRoute, timeZone: Schema.String }),
  model: Schema.Struct({ route: AppRoute }),
  message: RoutedRunListMessage,
}).make({
  init: ($) => ({ route: $.props.route }),
  update: { ChangedRoute: ($, { route }) => $.evolve({ route }) },
  subscriptions: ($) => [
    Router.subscription(AppRoute, $.model.route, (route) =>
      RoutedRunListMessage.ChangedRoute({ route }),
    ),
  ],
  view: (h, { route }) =>
    route._tag === "Runs"
      ? RunListPage(h, {
          props: { route, timeZone: h.props.timeZone, theme: "System", initialPreview: true },
          onEmit: { RequestedTheme: () => undefined },
        })
      : h.p.class("prose").children(`Opened ${AppRoute.print(route)}`),
});

const route = AppRoute.Runs({ search: { run: failed.runId } });
const state = engineState({
  runs: [...page],
  attention: [...attention],
  recipes,
  events: new Map([[failed.runId, failedLog]]),
});

/** The list's cases, written in `zone`. */
export const runListPageCases = (zone: string) =>
  Case.make(RoutedRunList, {
    previewOfAFailure: {
      props: { route, timeZone: zone },
      layer: Layer.mergeAll(
        Router.memory({ routes: AppRoute, url: AppRoute.print(route) }),
        Api.layer.pipe(Layer.provide(fakeEngine(state))),
      ),
    },
  });

/** The cases the workbench shows, in the browser's zone. */
export const RunListPageCases = runListPageCases(Intl.DateTimeFormat().resolvedOptions().timeZone);
