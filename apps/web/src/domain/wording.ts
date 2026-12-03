import type { IndexedState, Refusal, RejectionReason, RunState, Track } from "@aemeth/core";
import type { ApiRefusal } from "./refusal";

// What the UI says for each of core's literals (decision 0013: a refusal is a state with words).
// Each record is typed over the literal it words, so a state, a track, a reason or a refusal
// with no words does not compile. The wording is the design session's
// (docs/design/run-view.md, "Wording"), with the refusals added since.

/** What is said, and what the person can do next. */
export type Words = { readonly says: string; readonly next: string };

/** A run state's label, as every chip and heading shows it. */
export const stateLabel = {
  NotStarted: "Not started",
  Running: "Running",
  WaitingForApproval: "Waiting for approval",
  Compensating: "Undoing",
  Finalizing: "Finishing",
  Succeeded: "Succeeded",
  Failed: "Failed",
  Cancelled: "Canceled",
  NeedsAttention: "Needs attention",
} as const satisfies Record<RunState["_tag"], string>;

/** The run list's filter for each state the index holds (design decision 59): short, as a tab. */
export const filterLabel = {
  Running: "Running",
  WaitingForApproval: "Waiting",
  NeedsAttention: "Needs attention",
  Failed: "Failed",
  Succeeded: "Succeeded",
  Cancelled: "Canceled",
} as const satisfies Record<IndexedState, string>;

/** The badge beside a state for its track; none while it is normal. */
export const trackBadge = {
  Normal: null,
  CancelRequested: "cancel requested",
  Handling: "handling a failure",
} as const satisfies Record<Track, string | null>;

/** The badge on a run that needs attention, for how its main phase had ended. */
export const afterBadge = {
  Succeeded: "after success",
  Failed: "after failure",
  Cancelled: "after cancel",
} as const satisfies Record<Extract<RunState, { _tag: "NeedsAttention" }>["main"], string>;

/** When the engine rejects an approval, a denial or a cancel. */
export const rejection = {
  RunNotStarted: { says: "This run has not started yet.", next: "Wait a moment and try again." },
  RunAlreadyStarted: { says: "This run has already started.", next: "Nothing to do." },
  RunAlreadyEnded: { says: "This run is already over.", next: "Nothing more can be done to it." },
  OutOfSequence: {
    says: "The run moved on while you were deciding.",
    next: "The page has reloaded it: look again, then decide.",
  },
  DifferentRun: { says: "That was meant for another run.", next: "Reload the page." },
  RecipeChanged: {
    says: "That was meant for another version of the recipe.",
    next: "Reload the page.",
  },
  WrongPhase: {
    says: "The run is past the point where that applies.",
    next: "The page has reloaded it.",
  },
  GateWaiting: { says: "The run is waiting at a gate.", next: "Answer the gate first." },
  AttemptsOpen: {
    says: "Work is still in flight.",
    next: "It will finish first; the page updates when it does.",
  },
  NoOpenAttempt: {
    says: "This gate is not open any more.",
    next: "Someone answered it, or the run was canceled.",
  },
  AttemptOutOfOrder: {
    says: "That does not follow what the run did last.",
    next: "Reload the page.",
  },
  StepAlreadyRan: { says: "That step already ran.", next: "Nothing to do." },
  CancellationPending: {
    says: "A cancel was already requested.",
    next: "No new step starts; the run is winding down.",
  },
  NotCancelled: { says: "The run was not canceled.", next: "Reload the page." },
  NothingToUndo: { says: "There is nothing to undo there.", next: "Nothing to do." },
  UndoOutOfOrder: { says: "Undo runs in reverse order.", next: "Nothing to do." },
  WrongIdempotencyKey: {
    says: "That does not belong to this piece of work.",
    next: "Reload the page.",
  },
  FinalResultMismatch: {
    says: "The run's end does not agree with its log.",
    next: "Tell whoever runs Aemeth: this is a fault in the engine.",
  },
} as const satisfies Record<RejectionReason, Words>;

/** When the API refuses, or does not answer. */
export const refusal = {
  NoIdentity: {
    says: "You are signed out.",
    next: "Reload to sign in again. Nothing you did was lost on the server.",
  },
  NotFound: { says: "There is nothing at that address.", next: "Go back to the runs." },
  BadRequest: {
    says: "The engine could not read that request.",
    next: "This is a fault in Aemeth's UI: tell whoever runs it.",
  },
  ActorRefused: { says: "The engine could not record who you are.", next: "Sign in again." },
  RunNotFound: { says: "There is no run with that id.", next: "Go back to the runs." },
  RunRefused: {
    says: "The run was not started.",
    next: "See what the engine said about the recipe or the inputs below.",
  },
  EventRejected: { says: "The run is not in a state that takes this.", next: "See why below." },
  ApprovalRefused: { says: "The approval was not taken.", next: "See why below." },
  IndexUnavailable: {
    says: "The engine could not read its list of runs.",
    next: "Nothing was changed. Try again in a moment.",
  },
  AcknowledgmentRefused: {
    says: "Only a run that needs attention can be acknowledged.",
    next: "Reload the page to see the run as it is now.",
  },
  RecipeNotFound: { says: "There is no recipe with that id.", next: "Go back to the recipes." },
  VersionNotFound: {
    says: "The recipe has no such version.",
    next: "Go back to the recipe to see its versions.",
  },
  RecipeExists: { says: "A recipe already has that id.", next: "Choose another id." },
  NoDraft: {
    says: "The recipe has no draft: it was published or discarded.",
    next: "Go back to the recipe to see it as it is now.",
  },
  DraftExists: {
    says: "The recipe already has a draft.",
    next: "Open the draft to go on with it.",
  },
  DraftChanged: {
    says: "Someone saved this draft since you opened it.",
    next: "Nothing of yours was saved over theirs. Load their draft, or keep yours.",
  },
  VersionChanged: {
    says: "A newer version of the recipe was published since this draft was made.",
    next: "Nothing was published. Discard the draft and start from the latest version.",
  },
  PublishRefused: {
    says: "The engine's own checks refused the draft, so nothing was published.",
    next: "See what the checks say of the draft now.",
  },
  DraftNotWritable: {
    says: "This draft could not be written as a recipe document, so it was not sent.",
    next: "This is a fault in the editor, not in the draft. Undo the last change, or reload the page.",
  },
  Unreachable: {
    says: "The engine did not answer.",
    next: "Nothing was recorded unless the log shows it. Try again.",
  },
} as const satisfies Record<ApiRefusal["error"], Words>;

type ReasonOf<E extends Refusal["error"]> = Extract<
  Refusal,
  { error: E; reason: unknown }
>["reason"];

/** Why an approval was not taken. */
export const approvalRefused = {
  NotAGate: "That step is not a gate.",
  OutputsDoNotFit: "What you approved does not fit what the gate asks for.",
  AlreadyAnswered: "This gate was already answered, by someone else or with other values.",
  NotAmongShown: "You approved something the gate did not show. Nothing was approved.",
} as const satisfies Record<ReasonOf<"ApprovalRefused">, string>;

/** Why a run was not started. */
export const runRefused = {
  RecipeNotFound: "The engine has no recipe by that name.",
  RecipeInvalid: "The recipe does not pass its checks, so it cannot run.",
  InputsInvalid: "The inputs do not fit what the recipe asks for.",
  VersionChanged: "The recipe was published again since you were shown it.",
} as const satisfies Record<ReasonOf<"RunRefused">, string>;

/** Why an acknowledgment was not taken. */
export const acknowledgmentRefused = {
  NotNeedsAttention: "The run does not need attention, so there is nothing to acknowledge.",
} as const satisfies Record<ReasonOf<"AcknowledgmentRefused">, string>;

/** Everything a refusal says, its reason included: one line to show, and the next move. */
export const wordsOf = (refused: ApiRefusal): Words => {
  const base: Words = refusal[refused.error];
  switch (refused.error) {
    case "EventRejected":
      return rejection[refused.rejected.reason];
    case "ApprovalRefused":
      return {
        says: approvalRefused[refused.reason],
        next: "Reload the page to see the gate as it is now.",
      };
    case "RunRefused":
      return {
        says: `${base.says} ${runRefused[refused.reason]}`,
        next:
          refused.reason === "VersionChanged"
            ? `Version ${refused.latest} is the one a run now starts on, and is shown now: look at it again, then start.`
            : base.next,
      };
    case "AcknowledgmentRefused":
      return { says: acknowledgmentRefused[refused.reason], next: base.next };
    default:
      return base;
  }
};
