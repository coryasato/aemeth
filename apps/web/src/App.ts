import { Shell } from "#components/Shell";
import { ThemeButton } from "#components/ThemeButton";
import { nextTheme, Theme } from "#domain/theme";
import type { Section } from "#components/Shell";
import { wordsOf } from "#domain/wording";
import { GetMe } from "#queries/GetMe";
import { ListAttention } from "#queries/ListAttention";
import { Api } from "#services/Api";
import { Command, Component, Head, Router, Subscription, UiSchema } from "@effect/ui";
import { Html, HtmlHead } from "@effect/ui/html";
import { Effect, Layer, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { NotFoundPage } from "./pages/NotFoundPage";
import { Placeholder } from "./pages/Placeholder";
import { RecipePage } from "./pages/recipes/RecipePage";
import { RunListPage } from "./pages/RunListPage";
import { RunPage } from "./pages/runs/RunPage";
import { AppRoute } from "./routes";

const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ToggledNavigation: {},
  EndedSession: {},
  ClickedReload: {},
  ClickedTheme: {},
  RequestedThemeRunListPage: { theme: Theme },
  RequestedThemeRunPage: { theme: Theme },
  RequestedThemeRecipePage: { theme: Theme },
});

/**
 * Keeps the theme for the next visit, in the browser's storage. Silent: the theme already shows,
 * and a browser that keeps nothing shows the system's next time.
 */
class SaveTheme extends Command.Service<SaveTheme>()("app/SaveTheme", {
  args: { theme: Theme },
}) {
  static readonly layer = this.toLayer(({ theme }) =>
    Effect.sync(() => {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(themeKey, theme);
      }
    }),
  );
}

/** Where the theme is kept between visits. */
export const themeKey = "aemeth.theme";

/** The route with the start panel opened over it; the not-found page opens it over the runs. */
const withStart = (route: AppRoute): AppRoute =>
  AppRoute.match(route, {
    Runs: (r) => ({ ...r, search: { ...r.search, start: "" } }),
    Run: (r) => ({ ...r, search: { ...r.search, start: "" } }),
    Recipes: (r) => ({ ...r, search: { ...r.search, start: "" } }),
    Recipe: (r) => ({ ...r, search: { ...r.search, start: "" } }),
    NotFound: () => AppRoute.Runs({ search: { start: "" } }),
  });

/** The route with the start panel closed. */
const withoutStart = (route: AppRoute): AppRoute =>
  AppRoute.match(route, {
    Runs: (r) => ({ ...r, search: { ...r.search, start: undefined } }),
    Run: (r) => ({ ...r, search: { ...r.search, start: undefined } }),
    Recipes: (r) => ({ ...r, search: { ...r.search, start: undefined } }),
    Recipe: (r) => ({ ...r, search: { ...r.search, start: undefined } }),
    NotFound: (r) => r,
  });

const sectionOf = (route: AppRoute): Section =>
  route._tag === "Runs" || route._tag === "Run"
    ? "Runs"
    : route._tag === "Recipes" || route._tag === "Recipe"
      ? "Recipes"
      : null;

/** Reloads the page, which sends the browser through Access's sign-in again. */
const ReloadPage = Command.make("ReloadPage", {}, () =>
  Effect.sync(() => globalThis.location.reload()).pipe(Effect.as(Component.noop)),
);

/**
 * The root. It holds the route, whether the navigation is folded, and whether the session has
 * ended; who is signed in and how many runs need someone are queries (design spec,
 * "Components"). A refusal for lack of identity anywhere puts the whole app in its signed-out
 * state, whatever page was open ("Identity").
 */
const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({
    route: AppRoute,
    /** The time zone days and times are written in: the browser's own. */
    timeZone: Schema.String,
    /** The theme kept from the last visit, read once. */
    initialTheme: Theme,
  }),
  model: Schema.Struct({
    route: AppRoute,
    folded: Schema.Boolean,
    session: Schema.Literals(["Active", "Ended"]),
    theme: Theme,
  }),
  message: AppMessage,
  queries: {
    me: { query: GetMe, args: () => ({}) },
    attention: { query: ListAttention, args: () => ({}) },
  },
}).make({
  init: ($) => ({
    route: $.props.route,
    folded: false,
    session: "Active" as const,
    theme: $.props.initialTheme,
  }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
    ToggledNavigation: ($) => $.evolve({ folded: (folded) => !folded }),
    EndedSession: ($) => $.evolve({ session: "Ended" as const }),
    ClickedReload: ($) => $.run(ReloadPage.make()),
    ClickedTheme: ($) => {
      const theme = nextTheme($.model.theme);
      return $.evolve({ theme }).run(SaveTheme.make({ theme }));
    },
    RequestedThemeRunListPage: ($, { theme }) => $.evolve({ theme }).run(SaveTheme.make({ theme })),
    RequestedThemeRunPage: ($, { theme }) => $.evolve({ theme }).run(SaveTheme.make({ theme })),
    RequestedThemeRecipePage: ($, { theme }) => $.evolve({ theme }).run(SaveTheme.make({ theme })),
  },
  subscriptions: ($) => [
    Router.subscription(AppRoute, $.model.route, (route) => AppMessage.ChangedRoute({ route })),
    $.model.session === "Active" &&
      Subscription.make(
        "session",
        Stream.unwrap(
          Effect.gen(function* () {
            return (yield* Api).sessionEnded;
          }),
        ).pipe(Stream.map(() => AppMessage.EndedSession())),
      ),
  ],
  head: ($) => {
    const needs = AsyncResult.isSuccess($.queries.attention)
      ? $.queries.attention.value.runs.length
      : 0;
    return [
      // The count of runs that need someone is in the tab's title too (design decision 18).
      Head.titleTemplate((title) => `${needs > 0 ? `(${needs}) ` : ""}${title} · Aemeth`),
      HtmlHead.lang("en"),
      // The system's theme is the stylesheet's own; a chosen one is set on the page.
      ...($.model.theme === "System"
        ? []
        : [HtmlHead.htmlData("data-theme", $.model.theme.toLowerCase())]),
    ];
  },
  view: (h, model) => {
    if (model.session === "Ended") {
      const words = wordsOf({ error: "NoIdentity" });
      return h.main
        .class("signedout")
        .children(
          h.h1.class("h1").children(words.says),
          h.p.class("prose").children(words.next),
          h.button
            .class("btn btn-primary")
            .attr("type", "button")
            .on("click", AppMessage.ClickedReload())
            .children("Reload to sign in"),
        );
    }
    const { route } = model;
    const attention = h.queries.attention;
    const me = h.queries.me;
    return Shell(h, {
      section: sectionOf(route),
      folded: model.folded,
      needs: AsyncResult.isSuccess(attention) ? attention.value.runs.length : undefined,
      me: AsyncResult.isSuccess(me) ? me.value.actor : null,
      toggleFold: AppMessage.ToggledNavigation(),
      links: {
        runs: AppRoute.Runs.href(),
        // The run list with the card in view (design decision 61).
        needs: `${AppRoute.Runs.href()}#needs-you`,
        recipes: AppRoute.Recipes.href(),
        start: AppRoute.print(withStart(route)),
      },
      children: [
        AppRoute.match(route, {
          Runs: (r) =>
            RunListPage(h, {
              key: AppRoute.printPath(r),
              props: { route: r, timeZone: h.props.timeZone, theme: model.theme },
              onEmit: {
                RequestedTheme: ({ theme }) => AppMessage.RequestedThemeRunListPage({ theme }),
              },
            }),
          Run: (r) =>
            RunPage(h, {
              // One instance a run: another run's page starts fresh.
              key: r.params.runId,
              props: { route: r, timeZone: h.props.timeZone, theme: model.theme },
              onEmit: {
                RequestedTheme: ({ theme }) => AppMessage.RequestedThemeRunPage({ theme }),
              },
            }),
          Recipes: () =>
            Placeholder(h, {
              tools: [ThemeButton(h, model.theme, AppMessage.ClickedTheme())],
              title: "Recipes",
              says: "The recipe list is built in M3 Part F.",
              back: AppRoute.Runs.href(),
            }),
          Recipe: (r) =>
            RecipePage(h, {
              // One instance a recipe: another recipe's page starts with no path chosen.
              key: r.params.recipeId,
              props: { route: r, timeZone: h.props.timeZone, theme: model.theme },
              onEmit: {
                RequestedTheme: ({ theme }) => AppMessage.RequestedThemeRecipePage({ theme }),
              },
            }),
          NotFound: () =>
            NotFoundPage(h, {
              back: AppRoute.Runs.href(),
              tools: [ThemeButton(h, model.theme, AppMessage.ClickedTheme())],
            }),
        }),
        route._tag !== "NotFound" && route.search.start !== undefined
          ? h.aside
              .class("panel")
              .attr("aria-label", "Start a run")
              .children(
                h.p.class("prose").children("Starting a run from here is built in M3 Part F."),
                h.a.attr("href", AppRoute.print(withoutStart(route))).children("Close"),
              )
          : null,
      ],
    });
  },
});

/** The root with its own Layers: the engine's API, and the two queries it reads. */
export const App = AppNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetMe.layer, ListAttention.layer, SaveTheme.layer).pipe(
      Layer.provideMerge(Api.layer),
    ),
  ),
);
