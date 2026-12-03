import { OwnResource, StageName } from "@aemeth/core";
import { Option, Schema } from "effect";

/**
 * What a stage is (M2, "Deployment"). `Production` and `Staging` are kept; a `ThrownAway` stage
 * belongs to a pull request or a test run, takes new code at once, carries the fixtures and
 * loses its data when it is destroyed.
 */
export type StageKind = "Production" | "Staging" | "ThrownAway";

const thrownAway = [/^pr-[0-9]+$/u, /^test_[a-z0-9][a-z0-9_-]*$/u];

const isStageName = Schema.is(StageName);

/**
 * The kind of a stage, by its name: `production`, `staging`, `pr-<number>` or `test_<name>`.
 * Any other name is no stage at all. A stage that is thrown away is named as one on purpose, so
 * that a slip such as `prod` cannot be deployed as something to throw away, or deployed at all.
 */
export const stageKind = (stage: string): Option.Option<StageKind> => {
  // A name core's `StageName` refuses is no stage: the engine could not name its resources.
  if (!isStageName(stage)) {
    return Option.none();
  }
  if (stage === "production") {
    return Option.some("Production");
  }
  if (stage === "staging") {
    return Option.some("Staging");
  }
  return thrownAway.some((pattern) => pattern.test(stage))
    ? Option.some("ThrownAway")
    : Option.none();
};

/** What a deploy to a stage with any other name is refused with. */
export const unknownStage = (stage: string): string =>
  `"${stage}" is not a stage of Aemeth. A stage is production, staging, pr-<number> or test_<name>.`;

/**
 * The Worker's variables that name Aemeth's own resources (M3 Part F4). Alchemy sets the stage
 * and the Worker's name on every Worker; the stack sets the index's id and the archive's name,
 * and on production staging's three, read from staging's outputs when production is deployed.
 */
export const ownVariables = {
  stage: "ALCHEMY_STAGE",
  worker: "ALCHEMY_WORKER_NAME",
  index: "AEMETH_INDEX",
  archive: "AEMETH_ARCHIVE",
  stagingWorker: "AEMETH_STAGING_WORKER",
  stagingIndex: "AEMETH_STAGING_INDEX",
  stagingArchive: "AEMETH_STAGING_ARCHIVE",
} as const;

const decodeOwn = Schema.decodeUnknownOption(OwnResource);

/** One of Aemeth's own resources, if its id and stage name one. */
const ownResource = (kind: string, id: string | undefined, stage: string | undefined) =>
  Option.toArray(decodeOwn({ kind, id, stage }));

/**
 * Aemeth's own resources as the Worker's variables name them: its stage's index, archive and
 * Worker, then staging's, if they are set. A variable that is not set, or names no resource, is
 * left out: a resource the UI does not mark is shown as any other, which is no reason to refuse
 * the page.
 */
export const ownOf = (read: (name: string) => string | undefined): ReadonlyArray<OwnResource> => {
  const stage = read(ownVariables.stage);
  const listed = [
    ...ownResource("cloudflare.d1.database", read(ownVariables.index), stage),
    ...ownResource("cloudflare.r2.bucket", read(ownVariables.archive), stage),
    ...ownResource("cloudflare.worker", read(ownVariables.worker), stage),
    ...ownResource("cloudflare.d1.database", read(ownVariables.stagingIndex), "staging"),
    ...ownResource("cloudflare.r2.bucket", read(ownVariables.stagingArchive), "staging"),
    ...ownResource("cloudflare.worker", read(ownVariables.stagingWorker), "staging"),
  ];
  // Staging's own, named twice, is named once.
  return listed.filter(
    (each, place) =>
      listed.findIndex((other) => other.kind === each.kind && other.id === each.id) === place,
  );
};
