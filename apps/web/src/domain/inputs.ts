import type { DataType, Value } from "@aemeth/core";
import { Value as ValueSchema, valueFits } from "@aemeth/core";
import { Result, Schema } from "effect";
import { kindOf } from "./resources";

// A start form's text against each input's type (design decision 83). Every value a parse gives
// is checked by core's own `valueFits`, the rule the engine applies before a run starts, so the
// form never sends what the engine would refuse for its type.

/** How a field is typed: one line, a choice of yes or no, a line an item, or JSON. */
export type FieldKind = "Line" | "Choice" | "Lines" | "Json";

/** The result of reading a field's text: the value to send, or why it cannot be one. */
export type Parsed =
  | { readonly _tag: "Parsed"; readonly value: Value }
  | { readonly _tag: "Refused"; readonly reason: string };

const parsed = (value: Value): Parsed => ({ _tag: "Parsed", value });
const refused = (reason: string): Parsed => ({ _tag: "Refused", reason });

/** A type whose values are written on one line of their own. */
const oneLine = (type: DataType): boolean =>
  type._tag !== "List" && type._tag !== "Struct" && type._tag !== "Text";

/** How the field of a type is typed. A list of text is JSON, since a line may hold anything. */
export const fieldOf = (type: DataType): FieldKind =>
  type._tag === "Boolean"
    ? "Choice"
    : type._tag === "List" && oneLine(type.item)
      ? "Lines"
      : type._tag === "List" || type._tag === "Struct"
        ? "Json"
        : "Line";

/** What the field asks for, in a few words under it. */
export const hintOf = (type: DataType): string => {
  switch (type._tag) {
    case "Text":
      return "text";
    case "Integer":
      return "a whole number";
    case "Boolean":
      return "yes or no";
    case "Duration":
      return "a length of time, such as 3 days or 1 h 30 min";
    case "Timestamp":
      return "a time with its zone, such as 2026-12-02T14:00Z";
    case "Resource":
      return `${type.kind}: its id`;
    case "List":
      return oneLine(type.item) ? `one a line: ${hintOf(type.item)}` : `JSON: ${kindOf(type)}`;
    case "Struct":
      return `JSON: an object with ${Object.keys(type.fields).join(", ") || "no fields"}`;
  }
};

const units = [
  { ms: 7 * 86_400_000, names: ["w", "wk", "week", "weeks"], short: "w" },
  { ms: 86_400_000, names: ["d", "day", "days"], short: "d" },
  { ms: 3_600_000, names: ["h", "hr", "hrs", "hour", "hours"], short: "h" },
  { ms: 60_000, names: ["m", "min", "mins", "minute", "minutes"], short: "min" },
  { ms: 1000, names: ["s", "sec", "secs", "second", "seconds"], short: "s" },
  { ms: 1, names: ["ms", "millisecond", "milliseconds"], short: "ms" },
] as const;

const unitOf = new Map<string, number>(
  units.flatMap((unit) => unit.names.map((name) => [name, unit.ms] as const)),
);

const durationWords = "Write a length of time with its unit, such as 90 s, 15 min or 3 days.";

const parseDuration = (text: string): Parsed => {
  const trimmed = text.trim().toLowerCase();
  if (/^\d+$/u.test(trimmed)) {
    return refused("Say which unit: 90 s, 15 min or 3 days.");
  }
  if (!/^(\d+\s*[a-z]+[\s,]*)+$/u.test(trimmed)) {
    return refused(durationWords);
  }
  let total = 0;
  for (const [, count, unit] of trimmed.matchAll(/(\d+)\s*([a-z]+)/gu)) {
    const ms = unitOf.get(unit ?? "");
    if (ms === undefined) {
      return refused(`"${unit}" is not a unit. ${durationWords}`);
    }
    total += Number(count) * ms;
  }
  return Number.isSafeInteger(total) ? parsed(total) : refused("That is too long a time.");
};

/** A duration in the units it is made of, largest first: "1 d 2 h 30 min". */
const durationText = (ms: number): string => {
  let left = ms;
  const parts = units.flatMap((unit) => {
    const count = Math.floor(left / unit.ms);
    left -= count * unit.ms;
    return count === 0 ? [] : [`${count} ${unit.short}`];
  });
  return parts.length === 0 ? "0 s" : parts.join(" ");
};

const timestampPattern =
  /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/iu;

const parseTimestamp = (text: string): Parsed => {
  const match = timestampPattern.exec(text.trim());
  if (match === null) {
    return refused(
      "Write a time with its zone, such as 2026-12-02T14:00Z or 2026-12-02T09:00-05:00.",
    );
  }
  const [, year, month, day, hour, minute, second, fraction, zone] = match;
  const numbers = [year, month, day, hour, minute, second ?? "0"].map(Number);
  const [y = 0, mo = 0, d = 0, h = 0, mi = 0, s = 0] = numbers;
  const ms = Number((fraction ?? "0").padEnd(3, "0"));
  const date = new Date(0);
  date.setUTCFullYear(y, mo - 1, d);
  date.setUTCHours(h, mi, s, ms);
  // A day the month does not have, or an hour past 23, moves the date: it is no such time.
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== mo - 1 ||
    date.getUTCDate() !== d ||
    date.getUTCHours() !== h ||
    date.getUTCMinutes() !== mi ||
    date.getUTCSeconds() !== s
  ) {
    return refused("There is no such day or time.");
  }
  const zoned = zone !== undefined && zone.toUpperCase() !== "Z";
  if (zoned && (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4, 6)) > 59)) {
    return refused("There is no such zone offset: its hours go to 23 and its minutes to 59.");
  }
  const offset =
    zone === undefined || zone.toUpperCase() === "Z"
      ? 0
      : (zone.startsWith("-") ? -1 : 1) *
        (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6))) *
        60_000;
  const at = date.getTime() - offset;
  return at < 0 ? refused("Give a time from 1970 on.") : parsed(at);
};

const parseInteger = (text: string): Parsed => {
  const trimmed = text.trim();
  if (!/^[+-]?\d+$/u.test(trimmed)) {
    return refused("Write a whole number, such as 42.");
  }
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? parsed(value) : refused("That number is too large.");
};

const readJson = Schema.decodeUnknownResult(Schema.fromJsonString(ValueSchema));

const parseJson = (type: DataType, text: string): Parsed => {
  const json = readJson(text);
  if (Result.isFailure(json)) {
    return refused("Write it as JSON.");
  }
  return valueFits(type, json.success)
    ? parsed(json.success)
    : refused(`It is JSON, but not ${kindOf(type)}.`);
};

/** One value written on one line. */
const parseLine = (type: DataType, text: string): Parsed => {
  switch (type._tag) {
    case "Text":
      return text === "" ? refused("Write it: every input is required.") : parsed(text);
    case "Integer":
      return parseInteger(text);
    case "Boolean": {
      // The field's choice sends true or false; a line of a list may say yes or no.
      const word = text.trim().toLowerCase();
      return word === "true" || word === "yes"
        ? parsed(true)
        : word === "false" || word === "no"
          ? parsed(false)
          : refused("Write yes or no.");
    }
    case "Duration":
      return parseDuration(text);
    case "Timestamp":
      return parseTimestamp(text);
    case "Resource": {
      const id = text.trim();
      return id === ""
        ? refused("Give its id.")
        : /\s/u.test(id)
          ? refused("An id has no spaces in it.")
          : parsed({ kind: type.kind, id });
    }
    case "List":
    case "Struct":
      return parseJson(type, text);
  }
};

/**
 * A field's text read as a value of its type, or the reason it is not one. A blank field is
 * refused whatever its type, but a list, whose blank field is no items: every input of a recipe
 * is required.
 */
export const parseInput = (type: DataType, text: string): Parsed => {
  const result = (() => {
    if (fieldOf(type) === "Lines" && type._tag === "List") {
      const items: Array<Value> = [];
      // A blank line is no item, and a line is named by its place in the field as typed.
      for (const [index, line] of text.split(/\r?\n/u).entries()) {
        if (line.trim() === "") {
          continue;
        }
        const item = parseLine(type.item, line);
        if (item._tag === "Refused") {
          return refused(`Line ${index + 1}: ${item.reason}`);
        }
        items.push(item.value);
      }
      return parsed(items);
    }
    if (text.trim() === "" && type._tag !== "Text") {
      return refused(
        type._tag === "Boolean" ? "Choose yes or no." : "Write it: every input is required.",
      );
    }
    return parseLine(type, text);
  })();
  // The engine's own rule has the last word: a value that does not fit is never sent.
  return result._tag === "Parsed" && !valueFits(type, result.value)
    ? refused(`That is not ${kindOf(type)}.`)
    : result;
};

/** A value written as its field would hold it: `parseInput` reads it back as the same value. */
export const textOf = (type: DataType, value: Value): string => {
  switch (fieldOf(type)) {
    case "Json":
      return JSON.stringify(value);
    case "Lines":
      return type._tag === "List" && Array.isArray(value)
        ? value.map((item: Value) => textOf(type.item, item)).join("\n")
        : "";
    case "Choice":
      return String(value);
    case "Line":
      switch (type._tag) {
        case "Duration":
          return durationText(Number(value));
        case "Timestamp":
          return new Date(Number(value)).toISOString();
        case "Resource":
          return typeof value === "object" && value !== null && "id" in value
            ? String(value["id"])
            : "";
        default:
          return String(value);
      }
  }
};
