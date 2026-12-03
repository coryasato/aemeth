import { DevToolsVite } from "@effect/ui-devtools/node";
import { Base64 } from "effect/encoding";
import type { Plugin } from "vite";
import { defineConfig } from "vite";

/** What each kind of file the UI is built into is served as, by its extension. */
const types = new Map([
  ["html", "text/html; charset=utf-8"],
  ["js", "text/javascript; charset=utf-8"],
  ["css", "text/css; charset=utf-8"],
  ["json", "application/json"],
  ["svg", "image/svg+xml"],
  ["png", "image/png"],
  ["ico", "image/x-icon"],
  ["woff2", "font/woff2"],
  ["txt", "text/plain; charset=utf-8"],
]);

const typeOf = (fileName: string): string =>
  types.get(fileName.split(".").at(-1) ?? "") ?? "application/octet-stream";

/**
 * Writes every file of the build into one more file, `files.json`: its path, its type and its
 * bytes. The engine's Worker bundles it and serves the UI from its own code (M3 decision 1, as
 * changed in Part C): a Worker with static assets is not given `ctx.access`, by which the engine
 * knows who is calling.
 */
const filesForTheWorker = (): Plugin => ({
  name: "aemeth:files-for-the-worker",
  enforce: "post",
  generateBundle(_options, bundle) {
    const files = Object.values(bundle)
      .map((output) => ({
        path: `/${output.fileName}`,
        type: typeOf(output.fileName),
        base64: Base64.encode(output.type === "chunk" ? output.code : output.source),
      }))
      .toSorted((a, b) => (a.path < b.path ? -1 : 1));
    this.emitFile({ type: "asset", fileName: "files.json", source: JSON.stringify({ files }) });
  },
});

// The UI's build: `index.html` and one bundle with `packages/core` in it, under `assets/` with a
// hash in every name, then all of it as `files.json` for the engine's Worker. Written to
// `dist/ui`, as TypeScript's declarations go to `dist`.
//
// `vite` (`bun run dev`) serves the app with Effect UI's DevTools and its workbench of cases at
// `/__workbench/`, and passes `/api` to the engine at `AEMETH_DEV_ENGINE`, such as the Worker
// that `alchemy dev` runs (M3 decision 19). `vite --mode fake` (`bun run dev:fake`) serves the
// whole app against the fake engine instead, with nothing deployed (`src/main.ts`).
export default defineConfig({
  plugins: [
    filesForTheWorker(),
    DevToolsVite.plugin({
      workbench: { cases: "/src/**/*.cases.ts", setup: "/src/styles/app.css" },
      // Over the seal, where it hides no control: the page's bars and footer have them all.
      overlay: { position: "TopLeft" },
    }),
  ],
  server: {
    proxy:
      process.env["AEMETH_DEV_ENGINE"] === undefined
        ? {}
        : { "/api": { target: process.env["AEMETH_DEV_ENGINE"], changeOrigin: true } },
  },
  build: { outDir: "dist/ui", emptyOutDir: true },
  // Vite copies `public/` after the bundle is written, where `files.json` would not see it. A
  // file the Worker is to serve is imported instead, so that it is in the bundle and hashed.
  publicDir: false,
});
