import { defineConfig } from "vitest/config";

// The web app's tests: Stories, Scenes and Plays run in Node with no DOM (M3 Part A), and the
// pure functions beside them. Its own config, so that the dev server's plugins in
// `vite.config.ts` do not run under Vitest.
export default defineConfig({
  test: { name: "web", include: ["src/**/*.test.ts"] },
});
