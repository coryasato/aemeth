import { Query } from "@effect/ui";

/** Every query of runs: a Command that changes a run invalidates it, and they read again. */
export const RunsTag = Query.Tag("runs");

/** A recipe's draft as the engine holds it: read again when the editor asks for theirs. */
export const DraftTag = Query.Tag("draft");

/**
 * What the engine holds of recipes: the list, a recipe, its versions. A publish, a discard or a
 * new draft invalidates it, and they read again.
 */
export const RecipesTag = Query.Tag("recipes");
