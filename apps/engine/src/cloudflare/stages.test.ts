import { describe, expect, it } from "@effect/vitest";
import { Option } from "effect";
import { ownOf, ownVariables, stageKind, unknownStage } from "./stages";

describe("the kind of a stage", () => {
  it("is production or staging by exactly that name", () => {
    expect(stageKind("production")).toEqual(Option.some("Production"));
    expect(stageKind("staging")).toEqual(Option.some("Staging"));
  });

  it("is thrown away for a pull request's stage and a test's", () => {
    for (const stage of ["pr-1", "pr-482", "test_ada", "test_ada-lovelace_2"]) {
      expect([stage, stageKind(stage)]).toEqual([stage, Option.some("ThrownAway")]);
    }
  });

  it("is nothing for any other name, so a slip is not deployed", () => {
    const slips = [
      "prod",
      "Production",
      "production ",
      "stage",
      "live_ada",
      "pr-",
      "pr-x",
      "pr-1-production",
      "test_",
      "test",
      "production-test_ada",
      "",
    ];
    for (const stage of slips) {
      expect([stage, stageKind(stage)]).toEqual([stage, Option.none()]);
    }
    expect(unknownStage("prod")).toContain('"prod" is not a stage');
  });

  it("is nothing for a name longer than a stage's name can be, so its resources can be named", () => {
    expect(stageKind(`test_${"a".repeat(58)}`)).toEqual(Option.some("ThrownAway"));
    expect(stageKind(`test_${"a".repeat(59)}`)).toEqual(Option.none());
    expect(stageKind(`pr-${"1".repeat(61)}`)).toEqual(Option.none());
  });
});

describe("Aemeth's own resources, as the Worker's variables name them", () => {
  const productionsOwn = {
    [ownVariables.stage]: "production",
    [ownVariables.worker]: "Aemeth-Engine-production-abc",
    [ownVariables.index]: "9d2b61f4-prod",
    [ownVariables.archive]: "aemeth-archive-production-abc",
  };
  const stagings = {
    [ownVariables.stagingWorker]: "Aemeth-Engine-staging-def",
    [ownVariables.stagingIndex]: "7c0a4e15-staging",
    [ownVariables.stagingArchive]: "aemeth-archive-staging-def",
  };
  const reading =
    (variables: { readonly [name: string]: string }) =>
    (name: string): string | undefined =>
      variables[name];

  it("are a stage's index, archive and Worker, with the stage", () => {
    expect(ownOf(reading(productionsOwn))).toEqual([
      { kind: "cloudflare.d1.database", id: "9d2b61f4-prod", stage: "production" },
      { kind: "cloudflare.r2.bucket", id: "aemeth-archive-production-abc", stage: "production" },
      { kind: "cloudflare.worker", id: "Aemeth-Engine-production-abc", stage: "production" },
    ]);
  });

  it("are staging's too on production, which operates staging first", () => {
    expect(ownOf(reading({ ...productionsOwn, ...stagings })).slice(3)).toEqual([
      { kind: "cloudflare.d1.database", id: "7c0a4e15-staging", stage: "staging" },
      { kind: "cloudflare.r2.bucket", id: "aemeth-archive-staging-def", stage: "staging" },
      { kind: "cloudflare.worker", id: "Aemeth-Engine-staging-def", stage: "staging" },
    ]);
  });

  it("leave out what is not set or names nothing, and name each resource once", () => {
    expect(ownOf(reading({}))).toEqual([]);
    // Without a stage, its own name no stage; staging's still do.
    expect(ownOf(reading({ ...productionsOwn, [ownVariables.stage]: "", ...stagings }))).toEqual(
      ownOf(reading({ ...productionsOwn, ...stagings })).slice(3),
    );
    expect(
      ownOf(reading({ ...productionsOwn, [ownVariables.index]: "", [ownVariables.archive]: "" })),
    ).toEqual([
      { kind: "cloudflare.worker", id: "Aemeth-Engine-production-abc", stage: "production" },
    ]);
    const stagingsOwn = {
      [ownVariables.stage]: "staging",
      [ownVariables.index]: "7c0a4e15-staging",
      [ownVariables.stagingIndex]: "7c0a4e15-staging",
    };
    expect(ownOf(reading(stagingsOwn))).toEqual([
      { kind: "cloudflare.d1.database", id: "7c0a4e15-staging", stage: "staging" },
    ]);
  });
});
