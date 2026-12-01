import { Result, Schema } from "effect";
import { Base64 } from "effect/encoding";

/**
 * What a request to the Worker is (M3, "Serving"). The Worker's code answers every request, the
 * UI's files included, which it is bundled with (decision 1), and acts on this answer:
 *
 * - `Api`: under `/api`, whoever is asking. The API refuses a caller with no identity itself,
 *   with a 403 as JSON.
 * - `Refused`: anything else with no verified identity: a 403 with a plain page from the Worker
 *   itself, and no file of the app (decision 2).
 * - `Fixture`: under `/test`, on a stage that is thrown away.
 * - `IndexPage`: `/index.html`, which is no address of the app: a redirect to `/`.
 * - `File`: a path whose last segment has an extension. No route of the app ends in one, so
 *   `/fonts/x.woff2`, `/favicon.ico` and a stale bundle's name are told from an app address by the
 *   path alone, and a file that is not there is a 404, not the app.
 * - `AppAddress`: anything else, answered with the app's page.
 * - `NotAllowed`: a method other than `GET` or `HEAD` outside `/api` and `/test`: the app's
 *   page and files are only read, and a write sent to an old path is no success (405).
 */
export type RequestKind =
  | { readonly _tag: "Refused" }
  | { readonly _tag: "NotAllowed" }
  | { readonly _tag: "Api" }
  | { readonly _tag: "Fixture" }
  | { readonly _tag: "IndexPage" }
  | { readonly _tag: "File" }
  | { readonly _tag: "AppAddress" };

const underApi = (path: string): boolean => path === "/api" || path.startsWith("/api/");

/** A path whose last segment has an extension is a file's: `/assets/app-1a2b.js`, `/favicon.ico`. */
const isFilePath = (path: string): boolean => /\.[A-Za-z0-9]+$/u.test(path.split("/").at(-1) ?? "");

/** What a request is, from its path, whether it has an identity, and whether fixtures are on. */
export const requestKind = (
  method: string,
  path: string,
  identified: boolean,
  fixtures: boolean,
): RequestKind => {
  if (underApi(path)) {
    return { _tag: "Api" };
  }
  if (!identified) {
    return { _tag: "Refused" };
  }
  if (fixtures && (path === "/test" || path.startsWith("/test/"))) {
    return { _tag: "Fixture" };
  }
  if (method !== "GET" && method !== "HEAD") {
    return { _tag: "NotAllowed" };
  }
  if (path === "/index.html") {
    return { _tag: "IndexPage" };
  }
  return isFilePath(path) ? { _tag: "File" } : { _tag: "AppAddress" };
};

/** A year: a file whose name carries its hash never changes under that name. */
export const hashedCache = "public, max-age=31536000, immutable";

/** The app's page, and any file whose name does not carry its hash: asked again every time. */
export const freshCache = "no-cache";

/** Vite's names for what it builds: `/assets/<name>-<hash>.<extension>`. */
const isHashed = (path: string): boolean =>
  /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/u.test(path);

/** One file of the UI: what it is served as, and its bytes. */
export type UiFile = { readonly type: string; readonly bytes: Uint8Array };

/** The UI's build as `apps/web` writes it for the Worker: each file's path, type and bytes. */
const UiBuild = Schema.Struct({
  files: Schema.Array(
    Schema.Struct({ path: Schema.String, type: Schema.String, base64: Schema.String }),
  ),
});
const decodeBuild = Schema.decodeUnknownResult(UiBuild);

/**
 * The UI's files by path, from the build the Worker is bundled with (M3 decision 1, as changed in
 * Part C). A build that does not read is the deploy's fault, and says why.
 */
export const filesOf = (build: unknown): Result.Result<ReadonlyMap<string, UiFile>, string> =>
  Result.flatMap(
    Result.mapError(
      decodeBuild(build),
      (issue) => `The UI's build does not read: ${String(issue)}`,
    ),
    ({ files }) => {
      const found = new Map<string, UiFile>();
      for (const { base64, path, type } of files) {
        const bytes = Base64.decode(base64);
        if (Result.isFailure(bytes)) {
          return Result.fail(`The UI's file ${path} is not Base64.`);
        }
        found.set(path, { type, bytes: bytes.success });
      }
      return Result.succeed(found);
    },
  );

/**
 * What a request for a file, or for an address of the app, is answered with (decision 3): the
 * file, cached for a year if its name carries its hash and asked for again otherwise, or a 404 if
 * the build has no such file. An address of the app is the app's page, `index.html`, never cached.
 */
export type FileAnswer =
  | { readonly _tag: "Missing" }
  | { readonly _tag: "Served"; readonly file: UiFile; readonly cacheControl: string };

export const fileAnswer = (files: ReadonlyMap<string, UiFile>, path: string): FileAnswer => {
  const file = files.get(path);
  return file === undefined
    ? { _tag: "Missing" }
    : { _tag: "Served", file, cacheControl: isHashed(path) ? hashedCache : freshCache };
};

/** The app's page, for any address of the app. */
export const appPage = (files: ReadonlyMap<string, UiFile>): FileAnswer => {
  const file = files.get("/index.html");
  return file === undefined
    ? { _tag: "Missing" }
    : { _tag: "Served", file, cacheControl: freshCache };
};

/** The page a person with no access gets: who to ask, and no script or link to a file of the app. */
export const refusedPage = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Aemeth: no access</title></head>
<body>
<h1>You do not have access to Aemeth</h1>
<p>Ask the owner of this Aemeth to give your account access.</p>
</body>
</html>
`;
