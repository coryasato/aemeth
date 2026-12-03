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
//
// In Vite's `fake` mode (`bun run dev:fake`) the HTTP client is the fake engine, holding every
// run and recipe the workbench draws, and nothing is deployed (M3 Part G0). It is imported only
// in that mode: Vite replaces `import.meta.env.MODE`, so a build leaves the fixtures out.
const client =
  import.meta.env.MODE === "fake"
    ? Layer.unwrap(
        Effect.map(
          Effect.promise(() => import("./testing/fakeApp")),
          ({ fakeAppClient }) => fakeAppClient(Date.now()),
        ),
      )
    : FetchHttpClient.layer;

const root = document.getElementById("app");
if (root !== null) {
  const props = Effect.map(Router.props(AppRoute), ({ route }) => ({
    route,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    initialTheme: savedTheme(localStorage.getItem(themeKey)),
  }));
  const main = BrowserHost.mount(App, props, root).pipe(
    Layer.provide([BrowserRouter.layer({ routes: AppRoute }), client]),
  );
  Layer.launch(main).pipe(Effect.runFork);
}
