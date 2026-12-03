import type { Me, OwnResource } from "@aemeth/core";
import { ResourceValue } from "@aemeth/core";
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { PlanLine } from "./plan";

// The "Aemeth" mark (design decision 80, with the owner's addition of 2026-12-02): a value that is
// one of Aemeth's own resources carries the seal and its stage, wherever a resource is shown, so
// that a run against Aemeth's own index or archive, and which stage's, is told at a glance.
// Production operates staging first (decision 0008), so the stage is part of the mark.

/** What the mark says of one of Aemeth's own resources. */
export const OwnMark = Schema.Struct({
  key: Schema.String,
  stage: Schema.String,
  /** The mark itself: "Aemeth · staging". */
  says: Schema.String,
  /** What it is, beside the mark: "staging's index of runs". */
  what: Schema.String,
});
export type OwnMark = typeof OwnMark.Type;

/** What each of Aemeth's own resources is to Aemeth, by its kind. */
const roles = new Map([
  ["cloudflare.d1.database", "index of runs"],
  ["cloudflare.r2.bucket", "archive of runs"],
  ["cloudflare.worker", "engine"],
]);

const markOf = (resource: OwnResource): OwnMark => ({
  key: `${resource.stage}/${resource.kind}/${resource.id}`,
  stage: resource.stage,
  says: `Aemeth · ${resource.stage}`,
  what: `${resource.stage}'s ${roles.get(resource.kind) ?? resource.kind}`,
});

/** A value as a resource's kind and id, if it is one. */
const resourceOf = Schema.decodeUnknownOption(ResourceValue);

/**
 * Whether two ids name the same resource. Cloudflare's ids are not told apart by case: a D1
 * database's is a UUID, and a bucket's or a Worker's name is lower case. An id pasted in capitals
 * is still the resource, and must still carry the mark.
 */
const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * What a page knows of Aemeth's own resources: being read, the engine's list, or not known
 * because `/api/me` did not answer. Not known is not the same as none: a page says so, and that
 * reloading asks again, rather than show every value unmarked.
 */
export type OwnKnown =
  | { readonly _tag: "Reading" }
  | { readonly _tag: "Known"; readonly resources: ReadonlyArray<OwnResource> }
  | { readonly _tag: "NotKnown" };

/** What `GetMe`'s answer says of Aemeth's own resources. */
export const ownKnownOf = <E>(me: AsyncResult.AsyncResult<Me, E>): OwnKnown =>
  AsyncResult.isSuccess(me)
    ? { _tag: "Known", resources: me.value.own }
    : AsyncResult.isFailure(me)
      ? { _tag: "NotKnown" }
      : { _tag: "Reading" };

/** The resources to mark: none until the engine has named them. */
export const ownResourcesOf = (known: OwnKnown): ReadonlyArray<OwnResource> =>
  known._tag === "Known" ? known.resources : [];

/** What a page says where marks would be, when the engine did not say which resources are Aemeth's. */
export const ownNotKnownWords =
  "The engine did not say which resources are Aemeth's own, so none is marked here. Reload the page to ask again.";

/**
 * The marks of a value: one for a resource value, `{ kind, id }`, that is one of Aemeth's own,
 * and for a list, one for each of its items that is, each once. Any other value has none. A
 * value matches by its kind exactly and by its id in any case: an index of another stage, or a
 * bucket with the index's id, is not marked.
 */
export const ownMarksOf = (
  own: ReadonlyArray<OwnResource>,
  value: Schema.Json | undefined,
): ReadonlyArray<OwnMark> => {
  if (value === undefined) {
    return [];
  }
  const items = (Array.isArray(value) ? value : [value]).flatMap((item) =>
    Option.toArray(resourceOf(item)),
  );
  const found = own.filter((resource) =>
    items.some((item) => item.kind === resource.kind && sameId(item.id, resource.id)),
  );
  return found.map(markOf);
};

/** A line of a plan with the marks of the value it touches. */
export const MarkedPlanLine = Schema.Struct({ ...PlanLine.fields, marks: Schema.Array(OwnMark) });
export type MarkedPlanLine = typeof MarkedPlanLine.Type;

/**
 * A plan's lines, each with the marks of the recipe input it touches, given the inputs' values
 * as far as they are known: a start form's as typed, or a run's. A line of what the run makes or
 * records, or of an input with no value yet, has none.
 */
export const markedPlanOf = (
  lines: ReadonlyArray<PlanLine>,
  own: ReadonlyArray<OwnResource>,
  inputs: { readonly [name: string]: Schema.Json },
): ReadonlyArray<MarkedPlanLine> =>
  lines.map((line) => ({
    ...line,
    marks:
      line.input === null || !Object.hasOwn(inputs, line.input)
        ? []
        : ownMarksOf(own, inputs[line.input]),
  }));
