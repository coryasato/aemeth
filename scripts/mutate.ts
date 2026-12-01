// `bun run mutate`: Stryker on packages/core, with any arguments passed on (`--incremental`).
//
// - `STRYKER_CONCURRENCY` sets how many test runners Stryker starts; without it,
//   `concurrency` in packages/core/stryker.config.json does.
// - On macOS the run is started with `taskpolicy -b`, as background work: the system keeps the
//   rest of the machine responsive and runs it on the efficiency cores. Linux, CI's, has no
//   `taskpolicy`, and runs it as it is.
//
// Stryker and Vitest run on Node (its shebang), never under `bun --bun`. The local bin is called by
// its path: `bunx stryker` would fetch an unrelated npm package if `bun install` had not run.

import process from "node:process";

const concurrency = process.env["STRYKER_CONCURRENCY"];
const stryker = [
  "node_modules/.bin/stryker",
  "run",
  "packages/core/stryker.config.json",
  ...(concurrency === undefined || concurrency === "" ? [] : ["--concurrency", concurrency]),
  ...process.argv.slice(2),
];
const command = process.platform === "darwin" ? ["taskpolicy", "-b", ...stryker] : stryker;

// Stryker leads a process group of its own, with its workers in it. A signal to this process
// (Ctrl-C, `kill`, a CI job cancelled) goes to that whole group as SIGINT, as Ctrl-C in a
// terminal would: Stryker stops on SIGTERM without stopping its workers, which then run on.
const child = Bun.spawn(command, { stdio: ["inherit", "inherit", "inherit"], detached: true });
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => process.kill(-child.pid, "SIGINT"));
}
process.exitCode = await child.exited;
