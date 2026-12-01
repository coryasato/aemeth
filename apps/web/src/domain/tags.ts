import { Query } from "@effect/ui";

/** Every query of runs: a Command that changes a run invalidates it, and they read again. */
export const RunsTag = Query.Tag("runs");
