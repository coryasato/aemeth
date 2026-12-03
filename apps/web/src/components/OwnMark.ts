import type { OwnKnown, OwnMark as Mark } from "#domain/own";
import { ownNotKnownWords } from "#domain/own";
import type { Html } from "@effect/ui/html";
import { Seal } from "./icons";

/**
 * The "Aemeth" mark on one of Aemeth's own resources (design decision 80): the seal and the
 * resource's stage, in a badge edged in brass. The seal is not read out: the words say "Aemeth".
 */
export const OwnMark = <M>(h: Html.H<M>, mark: Mark) =>
  h.span
    .key(`own/${mark.key}`)
    .class("badge own-mark")
    .attr("title", mark.what)
    .children(Seal(h, 12).attr("aria-hidden", "true"), mark.says);

/** The mark and what the resource is, as the start panel says it under a value: "staging's index of runs". */
export const OwnMarkLine = <M>(h: Html.H<M>, mark: Mark) =>
  h.span
    .key(`own-line/${mark.key}`)
    .class("row own-line")
    .children(OwnMark(h, mark), h.span.class("muted").children(mark.what));

/**
 * Where marks would be, when the engine did not say which resources are Aemeth's own: that none
 * is marked for that reason, and that reloading asks again. Nothing while it is being read or once
 * it is known.
 */
export const OwnNotKnown = <M>(h: Html.H<M>, known: OwnKnown) =>
  known._tag === "NotKnown" ? OwnNotKnownNote(h) : null;

/** That the engine did not say which resources are Aemeth's own, so none is marked, and the next move. */
export const OwnNotKnownNote = <M>(h: Html.H<M>) =>
  h.p.key("own-not-known").class("small muted").attr("role", "status").children(ownNotKnownWords);
