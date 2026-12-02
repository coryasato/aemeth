import { describe, expect, it } from "@effect/vitest";
import { Schema } from "effect";
import manifest from "../package.json" with { type: "json" };

// packages/spine's layout depends on core alone (M3 decision 10): a script or a page with no
// engine can use it without an app. The import half of this rule is the `no-restricted-imports`
// override for `packages/spine/src` in oxlint.config.ts; its tests also read the recipe files
// and the blocks' declarations, which are development dependencies.
const Manifest = Schema.Struct({
  dependencies: Schema.Record(Schema.String, Schema.String),
  peerDependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  optionalDependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)),
});

describe("packages/spine boundary", () => {
  it("depends on core and on nothing else", () => {
    const { dependencies, peerDependencies, optionalDependencies } =
      Schema.decodeSync(Manifest)(manifest);
    expect(Object.keys(dependencies)).toEqual(["@aemeth/core"]);
    expect(Object.keys({ ...peerDependencies, ...optionalDependencies })).toEqual([]);
  });
});
