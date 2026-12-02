import type { Segment } from "#domain/preview";
import type { Html } from "@effect/ui/html";

/** A sentence in pieces: its words as they are, and its names set as code. */
export const Words = <M>(h: Html.H<M>, segments: ReadonlyArray<Segment>) =>
  segments.map((segment) =>
    "code" in segment ? h.strong.class("mono").children(segment.code) : segment.text,
  );

/** A sentence of prose (design decision 15: IBM Plex Sans for sentences). */
export const Sentence = <M>(h: Html.H<M>, segments: ReadonlyArray<Segment>) =>
  h.p.class("prose").children(Words(h, segments));
