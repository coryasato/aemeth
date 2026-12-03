import type { OwnResource } from "@aemeth/core";
import { OwnResource as OwnResourceSchema } from "@aemeth/core";
import { describe, expect, it } from "@effect/vitest";
import { Cause, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { validOf } from "../testing/logs";
import { markedPlanOf, ownKnownOf, ownMarksOf, ownResourcesOf } from "./own";
import { allSucceed, planOf } from "./plan";

const own: ReadonlyArray<OwnResource> = Schema.decodeSync(Schema.Array(OwnResourceSchema))([
  { kind: "cloudflare.d1.database", id: "9d2b61f4-production", stage: "production" },
  { kind: "cloudflare.r2.bucket", id: "aemeth-archive-production", stage: "production" },
  { kind: "cloudflare.worker", id: "aemeth-engine-production", stage: "production" },
  { kind: "cloudflare.d1.database", id: "7c0a4e15-staging", stage: "staging" },
  { kind: "cloudflare.r2.bucket", id: "aemeth-archive-staging", stage: "staging" },
  { kind: "cloudflare.worker", id: "aemeth-engine-staging", stage: "staging" },
]);

const valueOf = (resource: OwnResource) => ({ kind: resource.kind, id: resource.id });

describe("the Aemeth mark", () => {
  it("marks each of Aemeth's own resources of both stages with its stage and what it is", () => {
    expect(own.map((resource) => ownMarksOf(own, valueOf(resource)))).toEqual([
      [
        {
          key: "production/cloudflare.d1.database/9d2b61f4-production",
          stage: "production",
          says: "Aemeth · production",
          what: "production's index of runs",
        },
      ],
      [
        {
          key: "production/cloudflare.r2.bucket/aemeth-archive-production",
          stage: "production",
          says: "Aemeth · production",
          what: "production's archive of runs",
        },
      ],
      [
        {
          key: "production/cloudflare.worker/aemeth-engine-production",
          stage: "production",
          says: "Aemeth · production",
          what: "production's engine",
        },
      ],
      [
        {
          key: "staging/cloudflare.d1.database/7c0a4e15-staging",
          stage: "staging",
          says: "Aemeth · staging",
          what: "staging's index of runs",
        },
      ],
      [
        {
          key: "staging/cloudflare.r2.bucket/aemeth-archive-staging",
          stage: "staging",
          says: "Aemeth · staging",
          what: "staging's archive of runs",
        },
      ],
      [
        {
          key: "staging/cloudflare.worker/aemeth-engine-staging",
          stage: "staging",
          says: "Aemeth · staging",
          what: "staging's engine",
        },
      ],
    ]);
  });

  it("marks a value only when its kind is one of Aemeth's own exactly, and its id in any case", () => {
    // Every pairing of a kind and an id from the list, and the ids changed a little: only the
    // six that are listed are marked, each with its own stage, as written and in capitals.
    const kinds = [...new Set(own.map((resource) => resource.kind)), "cloudflare.d1.export"];
    const ids = own.flatMap((resource) => [
      resource.id,
      resource.id.toUpperCase(),
      ` ${resource.id}`,
      `${resource.id}-`,
      resource.id.slice(0, -1),
    ]);
    let marked = 0;
    for (const kind of kinds) {
      for (const id of ids) {
        const marks = ownMarksOf(own, { kind, id });
        const listed = own.find(
          (resource) => resource.kind === kind && resource.id.toUpperCase() === id.toUpperCase(),
        );
        expect([kind, id, marks.map((mark) => mark.stage)]).toEqual([
          kind,
          id,
          listed === undefined ? [] : [listed.stage],
        ]);
        marked += marks.length;
      }
    }
    expect(marked).toBe(own.length * 2);
  });

  it("marks the items of a list that are Aemeth's own, each once, and nothing else", () => {
    const [productionIndex, , , stagingIndex] = own;
    if (productionIndex === undefined || stagingIndex === undefined) {
      throw new Error("the fixture lists six resources");
    }
    const other = { kind: "cloudflare.d1.database", id: "someone-elses" };
    expect(
      ownMarksOf(own, [
        valueOf(stagingIndex),
        other,
        valueOf(productionIndex),
        valueOf(stagingIndex),
      ]).map((mark) => mark.says),
    ).toEqual(["Aemeth · production", "Aemeth · staging"]);
    expect(ownMarksOf(own, [other])).toEqual([]);
    expect(ownMarksOf(own, [])).toEqual([]);
  });

  it("marks no value that is not a resource, and nothing when the engine names none", () => {
    const [index] = own;
    if (index === undefined) {
      throw new Error("the fixture lists six resources");
    }
    for (const value of [
      undefined,
      null,
      index.id,
      3,
      true,
      { id: index.id },
      { kind: index.kind },
    ]) {
      expect([value, ownMarksOf(own, value)]).toEqual([value, []]);
    }
    expect(ownMarksOf(own, { ...valueOf(index), id: 4 })).toEqual([]);
    expect(ownMarksOf([], valueOf(index))).toEqual([]);
  });
});

describe("a plan's marks", () => {
  const view = allSucceed(validOf("aemeth-restore-drill"));
  const plan = view === undefined ? [] : planOf(view);
  const [, , , stagingIndex, stagingArchive] = own;
  if (stagingIndex === undefined || stagingArchive === undefined) {
    throw new Error("the fixture lists six resources");
  }
  const marked = (inputs: { readonly [name: string]: Schema.Json }) =>
    markedPlanOf(plan, own, inputs).flatMap((line) =>
      line.marks.map((mark) => `${line.says}: ${mark.says}`),
    );

  it("marks the lines that read an input whose value is one of Aemeth's own", () => {
    // The drill of staging's index, started on production: the board's "Aemeth's own resources
    // carry the mark, with their stage".
    expect(marked({ production: valueOf(stagingIndex), archive: valueOf(stagingArchive) })).toEqual(
      ["read production: Aemeth · staging", "read archive: Aemeth · staging"],
    );
    expect(
      marked({
        production: { kind: "cloudflare.d1.database", id: "another" },
        archive: valueOf(stagingArchive),
      }),
    ).toEqual(["read archive: Aemeth · staging"]);
  });

  it("marks nothing while an input has no value, and keeps every line as planned", () => {
    expect(marked({})).toEqual([]);
    expect(markedPlanOf(plan, own, {}).map(({ marks: _, ...line }) => line)).toEqual(plan);
    // An inherited name is no input.
    expect(
      markedPlanOf(plan, own, Object.create({ production: valueOf(stagingIndex) })).flatMap(
        (line) => line.marks,
      ),
    ).toEqual([]);
  });
});

describe("what a page knows of Aemeth's own resources", () => {
  it("is the engine's list once read, not known if the engine did not answer, and none marked until then", () => {
    const me = { actor: "cory@example.com", kind: "Person" as const, own };
    expect(ownKnownOf(AsyncResult.success(me))).toEqual({ _tag: "Known", resources: own });
    expect(ownKnownOf(AsyncResult.failure(Cause.fail("IndexUnavailable")))).toEqual({
      _tag: "NotKnown",
    });
    expect(ownKnownOf(AsyncResult.initial())).toEqual({ _tag: "Reading" });
    expect(ownKnownOf(AsyncResult.initial(true))).toEqual({ _tag: "Reading" });
    expect(ownResourcesOf({ _tag: "Known", resources: own })).toEqual(own);
    expect(ownResourcesOf({ _tag: "NotKnown" })).toEqual([]);
    expect(ownResourcesOf({ _tag: "Reading" })).toEqual([]);
  });
});
