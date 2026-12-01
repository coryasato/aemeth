import { Result } from "effect";
import { Base64 } from "effect/encoding";
import { describe, expect, it } from "vitest";
import {
  appPage,
  fileAnswer,
  filesOf,
  freshCache,
  hashedCache,
  refusedPage,
  requestKind,
} from "./serving";

describe("what a request is", () => {
  it("is the API's under /api, whoever asks: the API refuses a stranger itself", () => {
    for (const path of ["/api", "/api/", "/api/me", "/api/runs/abc/events", "/api/x.json"]) {
      expect([path, requestKind("GET", path, false, false)]).toEqual([path, { _tag: "Api" }]);
      expect([path, requestKind("GET", path, true, true)]).toEqual([path, { _tag: "Api" }]);
    }
  });

  it("is refused anywhere else for a stranger, the app's files included", () => {
    for (const path of [
      "/",
      "/index.html",
      "/runs/abc",
      "/assets/index-1a2b3c4d.js",
      "/favicon.ico",
      "/test/runs/abc/record",
      "/apis",
    ]) {
      expect([path, requestKind("GET", path, false, true)]).toEqual([path, { _tag: "Refused" }]);
    }
  });

  it("is a fixture under /test, only on a stage that has them", () => {
    expect(requestKind("GET", "/test/runs/abc/record", true, true)).toEqual({ _tag: "Fixture" });
    expect(requestKind("GET", "/test", true, true)).toEqual({ _tag: "Fixture" });
    expect(requestKind("GET", "/test/runs/abc/record", true, false)).toEqual({
      _tag: "AppAddress",
    });
    expect(requestKind("GET", "/tests", true, true)).toEqual({ _tag: "AppAddress" });
  });

  it("is a file when its last segment has an extension, and the app's page otherwise", () => {
    for (const path of [
      "/assets/index-1a2b3c4d.js",
      "/assets/fonts/inter-9f8e7d6c.woff2",
      "/favicon.ico",
      "/runs/abc/old.js",
    ]) {
      expect([path, requestKind("GET", path, true, false)]).toEqual([path, { _tag: "File" }]);
    }
    for (const path of [
      "/",
      "/runs",
      "/runs/01KB7RUN",
      "/recipes/restore-drill",
      "/runs/a.",
      "/x/",
    ]) {
      expect([path, requestKind("GET", path, true, false)]).toEqual([path, { _tag: "AppAddress" }]);
    }
  });

  it("takes nothing but a read outside /api and /test", () => {
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      for (const path of ["/", "/runs", "/index.html", "/assets/index-1a2b3c4d.js"]) {
        expect([method, path, requestKind(method, path, true, true)]).toEqual([
          method,
          path,
          { _tag: "NotAllowed" },
        ]);
      }
      expect(requestKind(method, "/api/runs", true, true)).toEqual({ _tag: "Api" });
      expect(requestKind(method, "/test/runs/a/fault", true, true)).toEqual({ _tag: "Fixture" });
      // A stranger is refused before the method is looked at.
      expect(requestKind(method, "/", false, true)).toEqual({ _tag: "Refused" });
    }
    expect(requestKind("HEAD", "/runs", true, false)).toEqual({ _tag: "AppAddress" });
  });

  it("sends /index.html to /, since it is no address of the app", () => {
    expect(requestKind("GET", "/index.html", true, false)).toEqual({ _tag: "IndexPage" });
    expect(requestKind("GET", "/runs/index.html", true, false)).toEqual({ _tag: "File" });
  });
});

const bytes = (text: string) => new TextEncoder().encode(text);
const build = (files: ReadonlyArray<readonly [string, string, string]>) => ({
  files: files.map(([path, type, text]) => ({ path, type, base64: Base64.encode(text) })),
});
const files = Result.getOrThrow(
  filesOf(
    build([
      ["/index.html", "text/html; charset=utf-8", "<!doctype html>"],
      ["/assets/index-1a2b3c4d.js", "text/javascript; charset=utf-8", "run()"],
      ["/assets/inter-latin-400-Bx_9-Qa1.woff2", "font/woff2", "font"],
      ["/assets/logo.svg", "image/svg+xml", "<svg/>"],
      ["/favicon.ico", "image/x-icon", "icon"],
    ]),
  ),
);

describe("the UI's files, as the Worker is bundled with them", () => {
  it("reads the build apps/web writes, and refuses one it cannot", () => {
    expect(files.get("/assets/index-1a2b3c4d.js")).toEqual({
      type: "text/javascript; charset=utf-8",
      bytes: bytes("run()"),
    });
    expect(files.size).toBe(5);
    expect(Result.getOrThrow(filesOf({ files: [] })).size).toBe(0);
    expect(Result.isFailure(filesOf({ files: [{ path: "/a.js", type: "x" }] }))).toBe(true);
    expect(Result.isFailure(filesOf({ files: [{ path: "/a.js", type: "x", base64: "!!" }] }))).toBe(
      true,
    );
    expect(Result.isFailure(filesOf(undefined))).toBe(true);
  });

  it("answers a file the build does not have with a 404, wherever it is asked for", () => {
    for (const path of [
      "/assets/gone-1a2b3c4d.js",
      "/missing.png",
      "/runs/x/old.js",
      "/index.htm",
    ]) {
      expect([path, fileAnswer(files, path)]).toEqual([path, { _tag: "Missing" }]);
    }
  });

  it("caches a file for a year when its name carries its hash, and asks again otherwise", () => {
    for (const path of ["/assets/index-1a2b3c4d.js", "/assets/inter-latin-400-Bx_9-Qa1.woff2"]) {
      expect([path, fileAnswer(files, path)]).toEqual([
        path,
        { _tag: "Served", file: files.get(path), cacheControl: hashedCache },
      ]);
    }
    for (const path of ["/assets/logo.svg", "/favicon.ico"]) {
      expect([path, fileAnswer(files, path)]).toMatchObject([path, { cacheControl: freshCache }]);
    }
  });

  it("answers an address of the app with its page, never cached, if the build has one", () => {
    expect(appPage(files)).toEqual({
      _tag: "Served",
      file: { type: "text/html; charset=utf-8", bytes: bytes("<!doctype html>") },
      cacheControl: freshCache,
    });
    expect(appPage(new Map())).toEqual({ _tag: "Missing" });
  });
});

describe("the page a stranger gets", () => {
  it("says who to ask, and loads nothing of the app", () => {
    expect(refusedPage).toContain("Ask the owner");
    expect(refusedPage).not.toMatch(/<script|<link|src=|href=/u);
  });
});
