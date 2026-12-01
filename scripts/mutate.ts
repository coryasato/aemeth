// `bun run mutate`: Stryker on packages/core in incremental mode, with any arguments passed on.
//
// - Incremental: Stryker tests again only the mutants whose code or tests changed since the results
//   in reports/stryker-incremental.json, and keeps the others' results. It does not see a change to
//   anything else (a test helper, a config, a dependency), so `bun run mutate --force` runs every
//   mutant and writes that file again: after such a change, and when the file is missing or old.
// - `STRYKER_CONCURRENCY` sets how many test runners Stryker starts; without it,
//   `concurrency` in packages/core/stryker.config.json does.
// - The run is started with `nice -n 10`: other work on the machine comes first, and the run
//   still has every core. `taskpolicy -b` (macOS's background work) kept it to the efficiency
//   cores, where the dry run took 53 seconds against 8 under `nice`, and a full run 2 hours 7
//   minutes.
//
// Stryker and Vitest run on Node (its shebang), never under `bun --bun`. The local bin is called by
// its path: `bunx stryker` would fetch an unrelated npm package if `bun install` had not run.

import process from "node:process";

const concurrency = process.env["STRYKER_CONCURRENCY"];
const stryker = [
  "node_modules/.bin/stryker",
  "run",
  "packages/core/stryker.config.json",
  "--incremental",
  ...(concurrency === undefined || concurrency === "" ? [] : ["--concurrency", concurrency]),
  ...process.argv.slice(2),
];
const command = ["nice", "-n", "10", ...stryker];

// Stryker leads a process group of its own, with its workers in it. A signal to this process
// (Ctrl-C, `kill`, a CI job cancelled) goes to that whole group as SIGINT, as Ctrl-C in a
// terminal would: Stryker stops on SIGTERM without stopping its workers, which then run on.
const child = Bun.spawn(command, { stdio: ["inherit", "inherit", "inherit"], detached: true });
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => process.kill(-child.pid, "SIGINT"));
}
process.exitCode = await child.exited;
