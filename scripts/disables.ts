// `bun run disables`, part of `bun run check`: every Stryker directive in packages/core is a
// `disable next-line` that gives its reason, and their number in each file is the one recorded below.
//
// A disable hides mutants from mutation testing, so it must not spread unseen: adding one, or
// taking one away, means changing `recorded` in the same change, where review sees it. When a
// name a disable covers becomes something a test can read (for example the API's OpenAPI
// document, M3), take the disable away and let the mutants be killed.

import process from "node:process";

const recorded = {
  // Brand names exist only in types; RunId's identifier is in no JSON Schema a test reads.
  "packages/core/src/ids.ts": 8,
  "packages/core/src/run/idempotencyKey.ts": 3,
  // Identifiers that no test reads: they name Schemas outside a recipe's and a block's JSON Schema.
  "packages/core/src/Value.ts": 1,
  "packages/core/src/run/RunEvent.ts": 10,
  "packages/core/src/run/RunState.ts": 6,
} satisfies Readonly<Record<string, number>>;

// Stryker's own pattern for a directive, read from the start of every comment's text, `//` and
// `/* */` alike, as Stryker reads it (`directive-bookkeeper.js` in @stryker-mutator/instrumenter).
// Not anchored at the end: Stryker obeys `// Stryker disable next-line all -- why` too.
const directive = /^\s?Stryker (disable|restore)(?: (next-line))? ([a-zA-Z, ]+)(?::(.+)?)?/u;
const comment = /\/\/([^\n]*)|\/\*([\s\S]*?)\*\//gu;

const found = new Map<string, number>();
const problems: Array<string> = [];

for await (const file of new Bun.Glob("packages/core/src/**/*.ts").scan(".")) {
  const text = await Bun.file(file).text();
  for (const match of text.matchAll(comment)) {
    const parsed = directive.exec(match[1] ?? match[2] ?? "");
    if (parsed === null) {
      continue;
    }
    const at = `${file}:${text.slice(0, match.index).split("\n").length}`;
    // Only a disable of the next line is allowed: one without `next-line` hides every mutant
    // to the end of the file, and a `restore` has nothing to end.
    if (parsed[1] !== "disable" || parsed[2] !== "next-line") {
      problems.push(`${at}: only \`Stryker disable next-line\` is allowed`);
    }
    if ((parsed[4] ?? "").trim() === "") {
      problems.push(`${at}: a Stryker directive with no reason after a colon`);
    }
    found.set(file, (found.get(file) ?? 0) + 1);
  }
}

const wanted = new Map<string, number>(Object.entries(recorded));
for (const file of new Set([...wanted.keys(), ...found.keys()])) {
  const want = wanted.get(file) ?? 0;
  const have = found.get(file) ?? 0;
  if (want !== have) {
    problems.push(`${file}: ${have} Stryker directives, ${want} recorded in scripts/disables.ts`);
  }
}

if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exitCode = 1;
} else {
  const total = [...found.values()].reduce((sum, count) => sum + count, 0);
  process.stdout.write(
    `${total} Stryker disable comments in packages/core, each with its reason, as recorded\n`,
  );
}
