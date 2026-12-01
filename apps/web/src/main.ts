import { stepHeading } from "./index";
import { StepId } from "@aemeth/core";
import { Schema } from "effect";

// A placeholder until M3 Part D builds the app: one page, served by the engine's Worker as its
// static assets, with `packages/core` in its bundle. It says only that the page loaded.
const app = document.querySelector("#app");
if (app !== null) {
  app.setAttribute("data-loaded", stepHeading(Schema.decodeSync(StepId)("ready")));
}
