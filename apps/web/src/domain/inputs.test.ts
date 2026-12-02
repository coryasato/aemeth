import { DataType, valueFits } from "@aemeth/core";
import { Schema } from "effect";
import { picker, sampleType, sampleValue, ValuePicks } from "@aemeth/core/testing";
import { describe, expect, it } from "@effect/vitest";
import { fieldOf, parseInput, textOf } from "./inputs";

const type = Schema.decodeUnknownSync(DataType);
const text: DataType = { _tag: "Text" };
const integer: DataType = { _tag: "Integer" };
const boolean: DataType = { _tag: "Boolean" };
const duration: DataType = { _tag: "Duration" };
const timestamp: DataType = { _tag: "Timestamp" };
const database = type({ _tag: "Resource", kind: "cloudflare.d1.database" });
const consumers = type({ _tag: "List", item: { _tag: "Resource", kind: "secrets.consumer" } });
const struct = type({ _tag: "Struct", fields: { count: { _tag: "Integer" } } });

const value = (of: DataType, written: string) => {
  const result = parseInput(of, written);
  return result._tag === "Parsed" ? result.value : `refused: ${result.reason}`;
};

describe("parseInput", () => {
  it.each<[string, DataType, string, unknown]>([
    ["Text", text, "add_index.sql", "add_index.sql"],
    ["Text, kept as typed", text, " a b ", " a b "],
    ["Integer", integer, " -12 ", -12],
    ["Boolean", boolean, "true", true],
    ["Duration", duration, "3 days", 3 * 86_400_000],
    ["Duration, in parts", duration, "1 h 30 min, 5s", 5_405_000],
    ["Duration, of nothing", duration, "0 s", 0],
    ["Timestamp, in UTC", timestamp, "2026-12-02T14:00Z", Date.UTC(2026, 11, 2, 14)],
    [
      "Timestamp, with an offset",
      timestamp,
      "2026-12-02T09:00:30.5-05:00",
      Date.UTC(2026, 11, 2, 14, 0, 30, 500),
    ],
    ["Resource", database, "  6b1f-42 ", { kind: "cloudflare.d1.database", id: "6b1f-42" }],
    [
      "a list, a line each",
      consumers,
      "a\n\n b \n",
      [
        { kind: "secrets.consumer", id: "a" },
        { kind: "secrets.consumer", id: "b" },
      ],
    ],
    ["a list of nothing", consumers, "", []],
    [
      "yes and no a line, as its hint says, pasted with CRLF",
      type({ _tag: "List", item: { _tag: "Boolean" } }),
      " yes\r\nNo\r\ntrue \r\n",
      [true, false, true],
    ],
    ["a struct, as JSON", struct, '{"count": 3}', { count: 3 }],
  ])("reads %s", (_, type, written, expected) => {
    expect(value(type, written)).toEqual(expected);
  });

  it.each<[string, DataType, string, string]>([
    ["blank Text", text, "", "every input is required"],
    ["a fraction", integer, "1.5", "whole number"],
    ["a word", integer, "ten", "whole number"],
    ["a number past what is safe", integer, "90071992547409930", "too large"],
    ["no choice", boolean, "", "yes or no"],
    ["a duration with no unit", duration, "90", "Say which unit"],
    ["a unit that is none", duration, "3 fortnights", "not a unit"],
    ["a negative duration", duration, "-3 days", "length of time"],
    ["a blank duration", duration, " ", "required"],
    ["a time with no zone", timestamp, "2026-12-02T14:00", "with its zone"],
    ["a day the month lacks", timestamp, "2026-02-30T14:00Z", "no such day"],
    ["an hour past 23", timestamp, "2026-12-02T24:00Z", "no such day"],
    ["a time before 1970", timestamp, "1969-12-31T23:59Z", "from 1970"],
    ["a zone offset no zone has", timestamp, "2026-12-02T14:00+99:99", "no such zone offset"],
    ["a zone offset's minutes past 59", timestamp, "2026-12-02T14:00+05:60", "no such zone offset"],
    ["a resource with no id", database, "   ", "required"],
    ["an id with a space", database, "6b1f 42", "no spaces"],
    ["a bad line in a list", consumers, "a\n  \nb c\n", "Line 3"],
    ["JSON that is not", struct, "{count: 3}", "as JSON"],
    ["JSON of another shape", struct, '{"count": "3"}', "not"],
  ])("refuses %s, saying why", (_, type, written, why) => {
    const result = parseInput(type, written);
    expect(result._tag).toBe("Refused");
    expect(result._tag === "Refused" ? result.reason : "").toContain(why);
    expect(result._tag === "Refused" ? result.reason : "").toMatch(/^[A-Z"].*\.$/u);
  });

  it("asks for a line an item only of a list whose items each fit on a line", () => {
    expect(fieldOf(consumers)).toBe("Lines");
    expect(fieldOf({ _tag: "List", item: text })).toBe("Json");
    expect(fieldOf({ _tag: "List", item: consumers })).toBe("Json");
    expect(fieldOf(boolean)).toBe("Choice");
    expect(fieldOf(duration)).toBe("Line");
  });

  it.prop(
    "reads back every value of every type as it was written, and every value it gives fits",
    [ValuePicks],
    ([picks]) => {
      const next = picker(picks);
      const type = sampleType(next);
      const sample = sampleValue(type, next);
      const written = textOf(type, sample);
      const result = parseInput(type, written);
      if (type._tag === "Text" && sample === "") {
        // Every input is required, and a blank one is not taken.
        expect(result._tag).toBe("Refused");
        return;
      }
      expect(result, JSON.stringify([type, sample, written])).toEqual({
        _tag: "Parsed",
        value: sample,
      });
      expect(valueFits(type, sample)).toBe(true);
    },
  );
});
