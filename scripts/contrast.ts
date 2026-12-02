// `bun run contrast`: computes the WCAG 2 contrast of every pair of color tokens that is read
// as text or as a control's edge, in both themes, from apps/web/src/styles/tokens.css. It exits 1 if a
// pair is under its minimum (4.5:1 for text, 3:1 for an edge or a fill against the page), if a
// token is missing, or if a token in the file is in no pair, so a color cannot be added
// unchecked. It changes nothing.
import { join, resolve } from "node:path";

const file = join(resolve(import.meta.dir, ".."), "apps/web/src/styles/tokens.css");

type Pair = { readonly front: string; readonly back: string; readonly min: number };

const text = (front: string, backs: ReadonlyArray<string>): ReadonlyArray<Pair> =>
  backs.map((back) => ({ front, back, min: 4.5 }));
const edge = (front: string, backs: ReadonlyArray<string>): ReadonlyArray<Pair> =>
  backs.map((back) => ({ front, back, min: 3 }));
// A state's text is read on its own fill (a boxed chip) and on the page (a quiet one).
const chip = (state: string): ReadonlyArray<Pair> =>
  text(`${state}-text`, [`${state}-fill`, ...grounds]);

const grounds = ["bg", "surface"];

const pairs: ReadonlyArray<Pair> = [
  ...text("text", grounds),
  ...text("text-muted", grounds),
  ...text("accent", grounds),
  ...text("brand", grounds),
  // On a control filled with the text's color.
  ...text("strong-on-text", ["text"]),
  ...edge("border-strong", grounds),
  ...chip("running"),
  ...chip("waiting"),
  ...chip("undoing"),
  ...chip("succeeded"),
  ...chip("failed"),
  // The banner of a run that needs attention sets its sentences on the failed fill.
  ...text("text", ["failed-fill"]),
  // Needs attention is always boxed: its text is never read on the page.
  ...text("attention-text", ["attention-fill"]),
  // The solid chip has no border, so its fill must stand out from the page by itself.
  ...edge("attention-fill", grounds),
];

// `border` is a divider between regions that are already told apart, so it has no minimum.
const unchecked = new Set(["border"]);

type Token = { readonly light: string; readonly dark: string };

const tokens = new Map<string, Token>();
const declaration = /--([a-z-]+):\s*light-dark\(\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\)/giu;
for (const [, name, light, dark] of (await Bun.file(file).text()).matchAll(declaration)) {
  if (name !== undefined && light !== undefined && dark !== undefined) {
    tokens.set(name, { light, dark });
  }
}

const channel = (hex: string, at: number): number => {
  const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string): number =>
  0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
const contrast = (one: string, other: string): number => {
  const [low, high] = [luminance(one), luminance(other)].toSorted((a, b) => a - b);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
};

const lines: Array<string> = [];
const problems: Array<string> = [];

for (const { back, front, min } of pairs) {
  const frontToken = tokens.get(front);
  const backToken = tokens.get(back);
  if (frontToken === undefined || backToken === undefined) {
    problems.push(`${front} on ${back}: a token is not in the file`);
    continue;
  }
  for (const theme of ["light", "dark"] as const) {
    const ratio = contrast(frontToken[theme], backToken[theme]);
    const passed = ratio >= min;
    lines.push(
      `${passed ? "pass" : "FAIL"}  ${ratio.toFixed(2).padStart(5)}:1  (min ${min})  ${theme.padEnd(5)}  ${front} on ${back}`,
    );
    if (!passed) {
      problems.push(`${front} on ${back}, ${theme}: ${ratio.toFixed(2)}:1 is under ${min}:1`);
    }
  }
}

const paired = new Set(pairs.flatMap(({ back, front }) => [front, back]));
for (const name of tokens.keys()) {
  if (!paired.has(name) && !unchecked.has(name)) {
    problems.push(`${name}: in the file and in no pair`);
  }
}

process.stdout.write(`${lines.join("\n")}\n`);
if (problems.length > 0) {
  process.stderr.write(`\n${problems.length} problem(s):\n${problems.join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`\n${lines.length} pairs checked, all at or over their minimum.\n`);
}
