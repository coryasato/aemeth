import { Router } from "@effect/ui";
import { BrowserHost, BrowserRouter } from "@effect/ui/html";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { savedTheme } from "#domain/theme";
import { App, themeKey } from "./App";
import { AppRoute } from "./routes";
import "./styles/app.css";

// The browser's entry: the Router over the window's history, and the HTTP client. Everything
// else is provided by the components that use it.
const root = document.getElementById("app");
if (root !== null) {
  const props = Effect.map(Router.props(AppRoute), ({ route }) => ({
    route,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    initialTheme: savedTheme(localStorage.getItem(themeKey)),
  }));
  const main = BrowserHost.mount(App, props, root).pipe(
    Layer.provide([BrowserRouter.layer({ routes: AppRoute }), FetchHttpClient.layer]),
  );
  Layer.launch(main).pipe(Effect.runFork);
}
