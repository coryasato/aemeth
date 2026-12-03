import type { Schema } from "effect";
import { Effect, Equal } from "effect";
import { emptyRecipe } from "../edit/edits";
import type { Recipe } from "../Recipe";

// The builder's routes as one script of requests and the answers they must get (M4 Part C, C2).
// The engine's API and the app's fake engine are both played it, so the fake answers as the
// engine does: a recipe made, saved, published twice, with each refusal on the way.

/** One request, and what must come back: the status, and each field of `answer` in the body. */
export type Asked = {
  readonly name: string;
  readonly method: "GET" | "POST" | "PUT" | "DELETE";
  readonly path: string;
  readonly body?: unknown;
  readonly status: number;
  readonly answer?: { readonly [field: string]: Schema.Json | Recipe | ReadonlyArray<object> };
};

/** What came back: the status, and the body as JSON, `null` for none. */
export type Answered = { readonly status: number; readonly body: unknown };

/**
 * The script, for an engine that holds no recipe of `recipe`'s id, has a clock standing at `at`
 * and names its caller `by`. `recipe` holds against the engine's blocks; its `version` is
 * written by the engine whatever it says.
 */
export const builderScript = ({
  at,
  by,
  recipe,
}: {
  readonly at: number;
  readonly by: string;
  readonly recipe: Recipe;
}): ReadonlyArray<Asked> => {
  const id = recipe.id;
  const title = "A recipe made in the builder";
  const page = `/api/recipes/${id}`;
  const draft = `${page}/draft`;
  const publish = `${page}/publish`;
  const versions = `${page}/versions`;
  const numbered = (version: number) => ({ ...recipe, version });
  const saved = { savedBy: by, savedAt: at };
  const noDraft = { status: 404, answer: { error: "NoDraft", id } };
  const noRecipe = { status: 404, answer: { error: "RecipeNotFound", id } };
  const badRequest = { status: 400, answer: { error: "BadRequest" } };
  const changed = (revision: number) => ({
    status: 409,
    answer: { error: "DraftChanged", revision, savedBy: by },
  });
  const exists = { status: 409, answer: { error: "RecipeExists", id } };
  const create = { method: "POST", path: "/api/recipes", body: { id, title } } as const;
  const first = { version: 1, publishedBy: by, publishedAt: at };
  return [
    { name: "no draft of a recipe that is not there", method: "GET", path: draft, ...noDraft },
    { name: "no versions of it", method: "GET", path: versions, ...noRecipe },
    { name: "nothing to edit", method: "POST", path: draft, ...noRecipe },
    {
      name: "nothing to save to",
      method: "PUT",
      path: draft,
      body: { recipe, revision: 0 },
      ...noDraft,
    },
    {
      name: "nothing to publish",
      method: "POST",
      path: publish,
      body: { revision: 0 },
      ...noDraft,
    },
    {
      name: "a recipe needs a title",
      method: "POST",
      path: "/api/recipes",
      body: { id },
      ...badRequest,
    },
    {
      name: "a new recipe is a draft with no steps",
      ...create,
      status: 201,
      answer: { recipe: emptyRecipe(id, title), revision: 0, basedOn: null, ...saved },
    },
    { name: "its id is taken", ...create, ...exists },
    {
      name: "the draft is held",
      method: "GET",
      path: draft,
      status: 200,
      answer: { recipe: emptyRecipe(id, title), revision: 0, basedOn: null, ...saved },
    },
    {
      name: "a draft has no versions",
      method: "GET",
      path: versions,
      status: 200,
      answer: { versions: [] },
    },
    {
      name: "nor a first one",
      method: "GET",
      path: `${versions}/1`,
      status: 404,
      answer: { error: "VersionNotFound", id, version: 1 },
    },
    { name: "nor a page", method: "GET", path: page, status: 404, answer: { error: "NotFound" } },
    {
      name: "a draft with no steps is not published",
      method: "POST",
      path: publish,
      body: { revision: 0 },
      status: 422,
      answer: { error: "PublishRefused", stage: "Structure" },
    },
    {
      name: "a save at the revision held",
      method: "PUT",
      path: draft,
      body: { recipe: numbered(7), revision: 0 },
      status: 200,
      answer: { revision: 1, savedAt: at },
    },
    {
      name: "a stale save",
      method: "PUT",
      path: draft,
      body: { recipe, revision: 0 },
      ...changed(1),
    },
    {
      name: "a save of another recipe",
      method: "PUT",
      path: draft,
      body: { recipe: { ...recipe, id: "another-recipe" }, revision: 1 },
      ...badRequest,
    },
    {
      name: "a save of no recipe",
      method: "PUT",
      path: draft,
      body: { recipe: 9, revision: 1 },
      ...badRequest,
    },
    {
      name: "the draft as saved, numbered as the version it would be",
      method: "GET",
      path: draft,
      status: 200,
      answer: { recipe: numbered(1), revision: 1, basedOn: null, ...saved },
    },
    {
      name: "a publish of a stale copy",
      method: "POST",
      path: publish,
      body: { revision: 0 },
      ...changed(1),
    },
    { name: "a publish of no revision", method: "POST", path: publish, body: {}, ...badRequest },
    {
      name: "the first version",
      method: "POST",
      path: publish,
      body: { revision: 1 },
      status: 201,
      answer: { version: 1 },
    },
    { name: "the draft is gone", method: "GET", path: draft, ...noDraft },
    {
      name: "and takes no save",
      method: "PUT",
      path: draft,
      body: { recipe, revision: 1 },
      ...noDraft,
    },
    {
      name: "and no second publish",
      method: "POST",
      path: publish,
      body: { revision: 1 },
      ...noDraft,
    },
    {
      name: "one version",
      method: "GET",
      path: versions,
      status: 200,
      answer: { versions: [first] },
    },
    {
      name: "the version, read",
      method: "GET",
      path: `${versions}/1`,
      status: 200,
      answer: { recipe: numbered(1) },
    },
    {
      name: "the recipe's page",
      method: "GET",
      path: page,
      status: 200,
      answer: { recipe: numbered(1) },
    },
    {
      name: "no second version yet",
      method: "GET",
      path: `${versions}/2`,
      status: 404,
      answer: { error: "VersionNotFound", id, version: 2 },
    },
    {
      name: "a version that is no number",
      method: "GET",
      path: `${versions}/latest`,
      ...badRequest,
    },
    { name: "a version before the first", method: "GET", path: `${versions}/0`, ...badRequest },
    { name: "its id is still taken", ...create, ...exists },
    {
      name: "a start on a version that is not the latest",
      method: "POST",
      path: "/api/runs",
      body: { recipe: id, version: 2 },
      status: 409,
      answer: { error: "RunRefused", reason: "VersionChanged", latest: 1 },
    },
    {
      name: "a draft of the latest version, at the recipe's next revision",
      method: "POST",
      path: draft,
      status: 201,
      answer: { recipe: numbered(2), revision: 2, basedOn: 1, ...saved },
    },
    {
      name: "one draft a recipe",
      method: "POST",
      path: draft,
      status: 409,
      answer: { error: "DraftExists", id },
    },
    {
      name: "a discard of a stale copy",
      method: "DELETE",
      path: `${draft}?revision=1`,
      ...changed(2),
    },
    { name: "a discard of no revision", method: "DELETE", path: draft, ...badRequest },
    { name: "a discard", method: "DELETE", path: `${draft}?revision=2`, status: 204 },
    { name: "nothing left to discard", method: "DELETE", path: `${draft}?revision=2`, ...noDraft },
    {
      name: "a draft again, its revision never one given before",
      method: "POST",
      path: draft,
      status: 201,
      answer: { recipe: numbered(2), revision: 3, basedOn: 1, ...saved },
    },
    {
      name: "a save that does not hold is still saved",
      method: "PUT",
      path: draft,
      body: { recipe: { ...recipe, start: "nowhere" }, revision: 3 },
      status: 200,
      answer: { revision: 4, savedAt: at },
    },
    {
      name: "and is not published",
      method: "POST",
      path: publish,
      body: { revision: 4 },
      status: 422,
      answer: { error: "PublishRefused", stage: "Structure" },
    },
    {
      name: "nothing was published",
      method: "GET",
      path: versions,
      status: 200,
      answer: { versions: [first] },
    },
    {
      name: "the draft is still held",
      method: "GET",
      path: draft,
      status: 200,
      answer: { recipe: { ...numbered(2), start: "nowhere" }, revision: 4, basedOn: 1, ...saved },
    },
    {
      name: "a save that holds",
      method: "PUT",
      path: draft,
      body: { recipe: { ...recipe, title }, revision: 4 },
      status: 200,
      answer: { revision: 5, savedAt: at },
    },
    {
      name: "the second version",
      method: "POST",
      path: publish,
      body: { revision: 5 },
      status: 201,
      answer: { version: 2 },
    },
    {
      name: "two versions, newest first",
      method: "GET",
      path: versions,
      status: 200,
      answer: { versions: [{ ...first, version: 2 }, first] },
    },
    {
      name: "the page reads the latest",
      method: "GET",
      path: page,
      status: 200,
      answer: { recipe: { ...numbered(2), title } },
    },
    {
      name: "the first version is as it was",
      method: "GET",
      path: `${versions}/1`,
      status: 200,
      answer: { recipe: numbered(1) },
    },
    { name: "the blocks", method: "GET", path: "/api/blocks", status: 200 },
    { name: "the list", method: "GET", path: "/api/recipes", status: 200 },
  ];
};

const fieldsOf = (body: unknown): ReadonlyMap<string, unknown> =>
  new Map(typeof body === "object" && body !== null ? Object.entries(body) : []);

/**
 * Plays a script against whatever `call` reaches, in order, and gives back every answer that
 * was not the one the script asks for, in words. None means the script was followed.
 */
export const playScript = <E, R>(
  script: ReadonlyArray<Asked>,
  call: (asked: Asked) => Effect.Effect<Answered, E, R>,
): Effect.Effect<ReadonlyArray<string>, E, R> =>
  Effect.map(
    Effect.forEach(script, (asked) =>
      Effect.map(call(asked), ({ body, status }) => {
        const fields = fieldsOf(body);
        const wrong = Object.entries(asked.answer ?? {}).filter(
          ([field, value]) => !Equal.equals(fields.get(field), value),
        );
        return status === asked.status && wrong.length === 0
          ? []
          : [
              `${asked.name} (${asked.method} ${asked.path}): wanted ${asked.status} ${JSON.stringify(asked.answer ?? {})}, got ${status} ${JSON.stringify(body)}`,
            ];
      }),
    ),
    (problems) => problems.flat(),
  );
