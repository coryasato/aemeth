// `bun run deps`: lists every pinned dependency beside its latest release, so the weekly upgrade
// pass knows what moved ("Dependencies" in docs/plan.md). It reads and reports; it changes
// nothing. Which version to move to is decided against "Constraints" in docs/versions.md.
//
// What it checks:
// - npm packages pinned in every workspace package.json, against the registry.
// - Snapshot builds pinned by URL (`https://pkg.pr.new/<owner>/<repo>/<package>@<sha>`, how
//   Effect UI is installed), against the newest commit on the repository's main branch that has
//   a published snapshot.
// - GitHub Actions pinned in `.github/workflows`, against each action's latest release.
// - The Bun and Node versions CI pins, against their latest releases, and the local Bun.
//
// It exits 1 if any lookup failed, so a dependency that could not be checked is never taken for
// current. A dependency that is behind is a finding, not a failure. Set GITHUB_TOKEN to raise
// GitHub's rate limit of 60 requests an hour.
import { Schema } from "effect";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

type Finding =
  | {
      readonly _tag: "Current";
      readonly name: string;
      readonly pinned: string;
      readonly where: ReadonlyArray<string>;
    }
  | {
      readonly _tag: "Behind";
      readonly name: string;
      readonly pinned: string;
      readonly latest: string;
      readonly note: string;
      readonly where: ReadonlyArray<string>;
    }
  | {
      readonly _tag: "Unchecked";
      readonly name: string;
      readonly pinned: string;
      readonly reason: string;
      readonly where: ReadonlyArray<string>;
    };

// A lookup either gives a value or says why it could not.
type Lookup<A> =
  | { readonly _tag: "Found"; readonly value: A }
  | { readonly _tag: "Failed"; readonly reason: string };
const found = <A>(value: A): Lookup<A> => ({ _tag: "Found", value });
const failed = <A>(reason: string): Lookup<A> => ({ _tag: "Failed", reason });

const githubHeaders = () => {
  const headers = new Headers({
    accept: "application/vnd.github+json",
    "user-agent": "dependency-check",
  });
  const token = Bun.env["GITHUB_TOKEN"];
  if (token !== undefined && token !== "") {
    headers.set("authorization", `Bearer ${token}`);
  }
  return headers;
};

const getJson = async <S extends Schema.ConstraintDecoder<unknown>>(
  url: string,
  schema: S,
  headers: Headers = new Headers(),
): Promise<Lookup<S["Type"]>> => {
  const response = await fetch(url, { headers }).catch(String);
  if (typeof response === "string") {
    return failed(`${url}: ${response}`);
  }
  if (!response.ok) {
    return failed(`${url}: HTTP ${response.status}`);
  }
  const body: unknown = await response.json().catch(() => undefined);
  const decoded = Schema.decodeUnknownOption(schema)(body);
  return decoded._tag === "Some" ? found(decoded.value) : failed(`${url}: unexpected response`);
};

// Versions as the registry and Bun.semver understand them: x.y.z with an optional prerelease.
const semverPattern = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/u;
const isSemver = (version: string) => semverPattern.test(version);
const isPrerelease = (version: string) => version.includes("-");
const newest = (versions: ReadonlyArray<string>): string | undefined =>
  versions.filter(isSemver).toSorted((a, b) => Bun.semver.order(b, a))[0];

// ---------------------------------------------------------------------------------------------
// Where things are pinned
// ---------------------------------------------------------------------------------------------

const Manifest = Schema.Struct({
  workspaces: Schema.optional(Schema.Array(Schema.String)),
  dependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  devDependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)),
});

const readManifest = async (path: string) => {
  const text = await Bun.file(path)
    .text()
    .catch(() => "");
  return Schema.decodeOption(Schema.fromJsonString(Manifest))(text);
};

// Every package.json of the workspace, root first, from the root's `workspaces` globs.
const manifestPaths = async (): Promise<ReadonlyArray<string>> => {
  const rootManifest = await readManifest(join(root, "package.json"));
  const patterns = rootManifest._tag === "Some" ? (rootManifest.value.workspaces ?? []) : [];
  const paths = await Promise.all(
    patterns.map((pattern) =>
      Array.fromAsync(new Bun.Glob(`${pattern}/package.json`).scan({ cwd: root })),
    ),
  );
  return [
    join(root, "package.json"),
    ...paths
      .flat()
      .toSorted()
      .map((path) => join(root, path)),
  ];
};

// name -> spec -> the files that pin it at that spec.
const unreadable = "(package.json could not be read)";
type Pins = Map<string, Map<string, Array<string>>>;

const addPin = (pins: Pins, name: string, spec: string, where: string) => {
  const specs = pins.get(name) ?? new Map<string, Array<string>>();
  const files = specs.get(spec) ?? [];
  specs.set(spec, files.includes(where) ? files : [...files, where]);
  pins.set(name, specs);
};

const packagePins = async (): Promise<Pins> => {
  const pins: Pins = new Map();
  for (const path of await manifestPaths()) {
    const manifest = await readManifest(path);
    if (manifest._tag === "None") {
      addPin(pins, relative(root, path), unreadable, relative(root, path));
      continue;
    }
    const deps = { ...manifest.value.dependencies, ...manifest.value.devDependencies };
    for (const [name, spec] of Object.entries(deps)) {
      if (!spec.startsWith("workspace:")) {
        addPin(pins, name, spec, relative(root, path));
      }
    }
  }
  return pins;
};

type WorkflowPins = {
  readonly actions: Pins;
  readonly bun: Pins;
  readonly node: Pins;
};

const workflowPins = async (): Promise<WorkflowPins> => {
  const pins: WorkflowPins = { actions: new Map(), bun: new Map(), node: new Map() };
  const files = await Array.fromAsync(
    new Bun.Glob(".github/workflows/*.{yml,yaml}").scan({ cwd: root }),
  );
  for (const file of files.toSorted()) {
    const text = await Bun.file(join(root, file)).text();
    for (const match of text.matchAll(/uses:\s*([\w.-]+\/[\w.-]+)(?:\/[\w./-]+)?@(\S+)/gu)) {
      const [, action, ref] = match;
      if (action !== undefined && ref !== undefined) {
        addPin(pins.actions, action, ref, file);
      }
    }
    for (const match of text.matchAll(/bun-version:\s*["']?([\w.]+)/gu)) {
      if (match[1] !== undefined) {
        addPin(pins.bun, "bun (CI)", match[1], file);
      }
    }
    for (const match of text.matchAll(/node-version:\s*["']?([\w.]+)/gu)) {
      if (match[1] !== undefined) {
        addPin(pins.node, "node (CI)", match[1], file);
      }
    }
  }
  return pins;
};

// ---------------------------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------------------------

const Packument = Schema.Struct({
  "dist-tags": Schema.Record(Schema.String, Schema.String),
  versions: Schema.Record(Schema.String, Schema.Unknown),
});

const checkNpm = async (
  name: string,
  pinned: string,
  where: ReadonlyArray<string>,
): Promise<Finding> => {
  if (!isSemver(pinned)) {
    return {
      _tag: "Unchecked",
      name,
      pinned,
      reason: "not an exact version (rule 5 pins exact versions)",
      where,
    };
  }
  // The abbreviated document lists every version without its full metadata.
  const packument = await getJson(
    `https://registry.npmjs.org/${name}`,
    Packument,
    new Headers({ accept: "application/vnd.npm.install-v1+json" }),
  );
  if (packument._tag === "Failed") {
    return { _tag: "Unchecked", name, pinned, reason: packument.reason, where };
  }
  const tagged = packument.value["dist-tags"]["latest"];
  // A stable pin moves to stable releases. A prerelease pin (Alchemy's betas) also sees newer
  // prereleases, since its line may not have a stable release yet.
  const candidates = Object.keys(packument.value.versions).filter(
    (version) => isSemver(version) && (isPrerelease(pinned) || !isPrerelease(version)),
  );
  const highest = newest(candidates);
  if (highest === undefined || Bun.semver.order(highest, pinned) <= 0) {
    return { _tag: "Current", name, pinned, where };
  }
  const note = tagged !== undefined && tagged !== highest ? `dist-tag latest is ${tagged}` : "";
  return { _tag: "Behind", name, pinned, latest: highest, note, where };
};

const Commit = Schema.Struct({ sha: Schema.String });
const Comparison = Schema.Struct({ ahead_by: Schema.Int });

// `https://pkg.pr.new/<owner>/<repo>/<package>@<sha>`, the package name possibly scoped.
const snapshotPattern = /^https:\/\/pkg\.pr\.new\/([\w.-]+)\/([\w.-]+)\/(.+)@([\da-f]{7,40})$/u;

const hasSnapshot = async (url: string) => {
  const response = await fetch(url, { method: "HEAD" }).catch(() => undefined);
  return response?.ok === true;
};

const checkSnapshot = async (
  name: string,
  pinned: string,
  where: ReadonlyArray<string>,
): Promise<Finding> => {
  const match = snapshotPattern.exec(pinned);
  const [, owner, repo, pkg, sha] = match ?? [];
  if (owner === undefined || repo === undefined || pkg === undefined || sha === undefined) {
    return {
      _tag: "Unchecked",
      name,
      pinned,
      reason: "a URL that is not a pkg.pr.new snapshot pinned to a commit",
      where,
    };
  }
  const api = `https://api.github.com/repos/${owner}/${repo}`;
  const commits = await getJson(
    `${api}/commits?sha=main&per_page=20`,
    Schema.Array(Commit),
    githubHeaders(),
  );
  if (commits._tag === "Failed") {
    return { _tag: "Unchecked", name, pinned, reason: commits.reason, where };
  }
  // The newest commit on main whose snapshot has been published: a snapshot takes a few minutes.
  let latest: string | undefined;
  for (const commit of commits.value) {
    if (await hasSnapshot(`https://pkg.pr.new/${owner}/${repo}/${pkg}@${commit.sha.slice(0, 7)}`)) {
      latest = commit.sha.slice(0, 7);
      break;
    }
  }
  if (latest === undefined) {
    return {
      _tag: "Unchecked",
      name,
      pinned,
      reason: "none of main's last 20 commits has a published snapshot",
      where,
    };
  }
  if (latest.startsWith(sha) || sha.startsWith(latest)) {
    return { _tag: "Current", name, pinned: sha, where };
  }
  const comparison = await getJson(
    `${api}/compare/${sha}...${latest}`,
    Comparison,
    githubHeaders(),
  );
  const note = comparison._tag === "Found" ? `${comparison.value.ahead_by} commits on main` : "";
  return { _tag: "Behind", name, pinned: sha, latest, note, where };
};

const Release = Schema.Struct({ tag_name: Schema.String });

const latestRelease = (repo: string) =>
  getJson(`https://api.github.com/repos/${repo}/releases/latest`, Release, githubHeaders());

const compareTags = (
  name: string,
  pinned: string,
  latest: string,
  where: ReadonlyArray<string>,
  note = "",
): Finding => {
  const a = pinned.replace(/^v/u, "");
  const b = latest.replace(/^v/u, "");
  if (a === b || (isSemver(a) && isSemver(b) && Bun.semver.order(b, a) <= 0)) {
    return { _tag: "Current", name, pinned, where };
  }
  return { _tag: "Behind", name, pinned, latest, note, where };
};

const checkAction = async (
  action: string,
  pinned: string,
  where: ReadonlyArray<string>,
): Promise<Finding> => {
  const release = await latestRelease(action);
  return release._tag === "Failed"
    ? { _tag: "Unchecked", name: action, pinned, reason: release.reason, where }
    : compareTags(action, pinned, release.value.tag_name, where);
};

const checkBun = async (
  name: string,
  pinned: string,
  where: ReadonlyArray<string>,
): Promise<Finding> => {
  const release = await latestRelease("oven-sh/bun");
  if (release._tag === "Failed") {
    return { _tag: "Unchecked", name, pinned, reason: release.reason, where };
  }
  const local = Bun.version === pinned ? "" : `local Bun is ${Bun.version}`;
  return compareTags(name, pinned, release.value.tag_name.replace(/^bun-v/u, ""), where, local);
};

const NodeRelease = Schema.Struct({ version: Schema.String });

const checkNode = async (
  name: string,
  pinned: string,
  where: ReadonlyArray<string>,
): Promise<Finding> => {
  const releases = await getJson("https://nodejs.org/dist/index.json", Schema.Array(NodeRelease));
  if (releases._tag === "Failed") {
    return { _tag: "Unchecked", name, pinned, reason: releases.reason, where };
  }
  const versions = releases.value
    .map((release) => release.version.replace(/^v/u, ""))
    .filter((version) => !isPrerelease(version));
  const major = pinned.split(".")[0];
  const sameMajor = newest(versions.filter((version) => version.split(".")[0] === major)) ?? pinned;
  const overall = newest(versions) ?? pinned;
  const local = Bun.spawnSync(["node", "--version"], { stdout: "pipe", stderr: "ignore" });
  const localVersion = local.success
    ? local.stdout.toString().trim().replace(/^v/u, "")
    : "not found";
  const notes = [
    overall === sameMajor ? "" : `newest overall is ${overall}`,
    localVersion === pinned ? "" : `local Node is ${localVersion}`,
  ];
  return compareTags(name, pinned, sameMajor, where, notes.filter((n) => n !== "").join("; "));
};

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------

type Check = (name: string, pinned: string, where: ReadonlyArray<string>) => Promise<Finding>;

const run = (pins: Pins, check: Check): Promise<Array<Finding>> =>
  Promise.all(
    [...pins].flatMap(([name, specs]) =>
      [...specs].map(([spec, where]) => check(name, spec, where)),
    ),
  );

const checkPackage: Check = async (name, spec, where) =>
  spec === unreadable
    ? { _tag: "Unchecked", name, pinned: "", reason: unreadable, where }
    : spec.startsWith("https://")
      ? checkSnapshot(name, spec, where)
      : checkNpm(name, spec, where);

const table = (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>) =>
  [
    `| ${header.join(" | ")} |`,
    `|${header.map(() => "---").join("|")}|`,
    ...rows.map(
      (row) => `| ${row.map((cell) => cell.replaceAll("|", String.raw`\|`)).join(" | ")} |`,
    ),
  ].join("\n");

const places = (where: ReadonlyArray<string>) =>
  where.length > 3 ? `${where.length} files` : where.join(", ");

const report = (findings: ReadonlyArray<Finding>): string => {
  const byName = (a: Finding, b: Finding) => a.name.localeCompare(b.name);
  const behind = findings.filter((f) => f._tag === "Behind").toSorted(byName);
  const unchecked = findings.filter((f) => f._tag === "Unchecked").toSorted(byName);
  const current = findings.filter((f) => f._tag === "Current").toSorted(byName);
  const sections = [
    `# Dependencies, ${new Date().toISOString().slice(0, 10)}`,
    `${behind.length} behind, ${current.length} current, ${unchecked.length} not checked. Before moving any of them, read "Constraints" in docs/versions.md.`,
  ];
  if (behind.length > 0) {
    sections.push(
      "## Behind",
      table(
        ["Dependency", "Pinned", "Latest", "Note", "Pinned in"],
        behind.map((f) => [f.name, f.pinned, f.latest, f.note, places(f.where)]),
      ),
    );
  }
  if (unchecked.length > 0) {
    sections.push(
      "## Not checked",
      table(
        ["Dependency", "Pinned", "Why", "Pinned in"],
        unchecked.map((f) => [f.name, f.pinned, f.reason, places(f.where)]),
      ),
    );
  }
  if (current.length > 0) {
    sections.push("## Current", current.map((f) => `${f.name} ${f.pinned}`).join(", "));
  }
  return `${sections.join("\n\n")}\n`;
};

const [packages, workflows] = await Promise.all([packagePins(), workflowPins()]);
const findings = (
  await Promise.all([
    run(packages, checkPackage),
    run(workflows.actions, checkAction),
    run(workflows.bun, checkBun),
    run(workflows.node, checkNode),
  ])
).flat();

await Bun.write(Bun.stdout, report(findings));
process.exitCode = findings.some((f) => f._tag === "Unchecked") ? 1 : 0;
