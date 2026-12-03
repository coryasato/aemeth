import { Name, StepId } from "@aemeth/core";
import { Router } from "@effect/ui";
import { Story } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { AppRoute } from "../routes";
import { draftOf, drillRejoining, drillWithCheck, publishedOf } from "../testing/editorPages";
import { catalog, recipeIdOf } from "../testing/logs";
import { now } from "../testing/runs";
import { RecipeEditorEvents, RecipeEditorMessage } from "./editorModel";
import { RecipeEditorNoDeps, SaveDraft } from "./RecipeEditor";

const step = Schema.decodeUnknownSync(StepId);
const name = Schema.decodeUnknownSync(Name);

const propsOf = (initial = draftOf(drillWithCheck(), now)) => ({
  route: AppRoute.RecipeEdit({
    params: { recipeId: recipeIdOf(initial.recipe.id) },
    search: { tab: "steps" as const },
  }),
  initial,
  published: publishedOf(initial),
  catalog: { blocks: catalog.map((spec) => ({ spec, implemented: true })) },
  timeZone: "UTC",
  theme: "System" as const,
});
const props = propsOf();

// Two edits of the draft that send nothing but themselves. Each changes it once.
const edit = RecipeEditorMessage.ClearedBinding({ step: step("restore"), input: name("export") });
const another = RecipeEditorMessage.ClearedBinding({ step: step("restore"), input: name("into") });
const saved = RecipeEditorMessage.SucceededSaveDraft({ revision: 5, savedAt: now });
const theirs = RecipeEditorMessage.FailedSaveDraft({
  refusal: { error: "DraftChanged", revision: 7, savedBy: "dana@example.com" },
});
const lost = RecipeEditorMessage.FailedSaveDraft({ refusal: { error: "Unreachable" } });

const away = { _tag: "Navigate" as const, href: "/recipes", replace: false };
const leaving = RecipeEditorMessage.RequestedLeave({ attempt: away });

describe("RecipeEditor, saving", () => {
  it.effect("saves an edited draft against its revision, once, and takes the new revision", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(RecipeEditorNoDeps, props);
      assert.strictEqual(s.model.save._tag, "Saved");
      // Nothing is owed, so nothing is sent.
      s.send(RecipeEditorMessage.RequestedSave());
      assert.lengthOf(s.pending, 0);

      s.send(edit);
      assert.strictEqual(s.model.save._tag, "Unsaved");
      assert.strictEqual(s.model.edits, 1);
      // The same edit again changes nothing, and counts as none.
      s.send(edit);
      assert.strictEqual(s.model.edits, 1);

      s.send(RecipeEditorMessage.RequestedSave()).expectExact(SaveDraft);
      assert.deepStrictEqual(s.model.save, { _tag: "Saving", edited: false });
      assert.deepStrictEqual(s.pending[0]?.command.args, {
        recipe: s.model.draft,
        revision: 4,
      });
      // A save asked for while one is in flight sends no second one.
      s.keepPending(SaveDraft).send(RecipeEditorMessage.RequestedSave());
      assert.lengthOf(s.pending, 1);
      s.resolve(SaveDraft, saved);
      assert.strictEqual(s.model.save._tag, "Saved");
      assert.strictEqual(s.model.revision, 5);
      assert.strictEqual(s.model.savedAt, now);
    }),
  );

  it.effect(
    "stays unsaved after a save that an edit overtook, and saves again at the new revision",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(RecipeEditorNoDeps, props);
        s.send(edit).send(RecipeEditorMessage.RequestedSave()).keepPending(SaveDraft).send(another);
        assert.deepStrictEqual(s.model.save, { _tag: "Saving", edited: true });
        s.resolve(SaveDraft, saved);
        assert.strictEqual(s.model.save._tag, "Unsaved");
        s.send(RecipeEditorMessage.RequestedSave()).expectExact(SaveDraft);
        assert.deepStrictEqual(s.pending[0]?.command.args, { recipe: s.model.draft, revision: 5 });
        s.resolve(SaveDraft, RecipeEditorMessage.SucceededSaveDraft({ revision: 6, savedAt: now }));
        assert.strictEqual(s.model.save._tag, "Saved");
      }),
  );

  it.effect(
    "holds a conflict until the person chooses: theirs is asked for, or mine saved over it",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(RecipeEditorNoDeps, props);
        s.send(edit).send(RecipeEditorMessage.RequestedSave()).resolve(SaveDraft, theirs);
        assert.deepStrictEqual(s.model.save, {
          _tag: "Conflict",
          revision: 7,
          savedBy: "dana@example.com",
        });
        // Nothing is saved over theirs unasked, by the autosave or after another edit.
        s.send(RecipeEditorMessage.RequestedSave()).send(another);
        assert.strictEqual(s.model.save._tag, "Conflict");
        s.send(RecipeEditorMessage.RequestedSave());
        assert.lengthOf(s.pending, 0);

        s.send(RecipeEditorMessage.ClickedLoadTheirs()).emitted(
          RecipeEditorEvents.RequestedTheirDraft(),
        );
        s.send(RecipeEditorMessage.ClickedKeepMine()).expectExact(SaveDraft);
        assert.deepStrictEqual(s.pending[0]?.command.args, { recipe: s.model.draft, revision: 7 });
        s.resolve(SaveDraft, RecipeEditorMessage.SucceededSaveDraft({ revision: 8, savedAt: now }));
        assert.strictEqual(s.model.save._tag, "Saved");
        assert.strictEqual(s.model.revision, 8);
      }),
  );

  it.effect("says a save failed, and tries again when asked or after an edit", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(RecipeEditorNoDeps, props);
      s.send(edit).send(RecipeEditorMessage.RequestedSave()).resolve(SaveDraft, lost);
      assert.deepStrictEqual(s.model.save, {
        _tag: "Failed",
        refusal: { error: "Unreachable" },
      });
      s.send(RecipeEditorMessage.ClickedRetrySave()).expectExact(SaveDraft);
      s.resolve(SaveDraft, lost).send(another);
      assert.strictEqual(s.model.save._tag, "Unsaved");
    }),
  );

  it.effect(
    "saves at once when a navigation is held, and lets it run when the draft is saved",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(RecipeEditorNoDeps, props);
        // With nothing owed, a navigation that was reported all the same runs at once.
        s.send(leaving).expectExact(Router.Retry);
        s.resolve(Router.Retry, "navigated");
        assert.deepStrictEqual(s.model.leaving, { _tag: "No" });
        s.send(edit).send(leaving).expectExact(SaveDraft);
        assert.deepStrictEqual(s.model.leaving, { _tag: "Held", attempt: away });
        assert.deepStrictEqual(s.model.save, { _tag: "Saving", edited: false });
        s.resolve(SaveDraft, saved).expectExact(Router.Retry);
        assert.deepStrictEqual(s.pending[0]?.command.args, { attempt: away });
        assert.strictEqual(s.model.save._tag, "Saved");
        assert.deepStrictEqual(s.model.leaving, { _tag: "No" });
        s.resolve(Router.Retry, "navigated");
      }),
  );

  it.effect(
    "waits for a save in flight, and saves once more if an edit overtook it, before it leaves",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(RecipeEditorNoDeps, props);
        s.send(edit)
          .send(RecipeEditorMessage.RequestedSave())
          .keepPending(SaveDraft)
          .send(another)
          .keepPending(SaveDraft)
          .send(leaving);
        assert.lengthOf(s.pending, 1);
        s.resolve(SaveDraft, saved).expectExact(SaveDraft);
        assert.deepStrictEqual(s.pending[0]?.command.args, { recipe: s.model.draft, revision: 5 });
        s.resolve(
          SaveDraft,
          RecipeEditorMessage.SucceededSaveDraft({ revision: 6, savedAt: now }),
        ).expectExact(Router.Retry);
        s.resolve(Router.Retry, "navigated");
      }),
  );

  it.effect("leaves the choice to the person when the save before leaving is refused", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(RecipeEditorNoDeps, props);
      s.send(edit).send(leaving).resolve(SaveDraft, lost);
      assert.strictEqual(s.model.save._tag, "Failed");
      assert.deepStrictEqual(s.model.leaving, { _tag: "Held", attempt: away });
      // Staying forgets the navigation, and nothing leaves by itself afterward.
      s.send(RecipeEditorMessage.ClickedStay());
      assert.deepStrictEqual(s.model.leaving, { _tag: "No" });
      s.send(RecipeEditorMessage.ClickedLeaveUnsaved());
      assert.lengthOf(s.pending, 0);
      // Leaving without saving runs the navigation and holds no other.
      s.send(leaving).send(RecipeEditorMessage.ClickedLeaveUnsaved()).expectExact(Router.Retry);
      assert.deepStrictEqual(s.model.leaving, { _tag: "Abandoned" });
      assert.strictEqual(s.model.save._tag, "Failed");
      s.resolve(Router.Retry, "navigated");
    }),
  );

  it.effect(
    "moves the add picker to another place under the same card, and closes it on a move",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(RecipeEditorNoDeps, props);
        const verify = step("verify");
        const path = RecipeEditorMessage.ClickedAdd({
          place: { _tag: "NewFailurePath", from: verify },
          under: verify,
        });
        const after = RecipeEditorMessage.ClickedAdd({
          place: { _tag: "After", step: verify },
          under: verify,
        });
        // The two buttons of one step's editor open the picker under the same card.
        s.send(path).send(after);
        assert.deepStrictEqual(s.model.adding?.place, { _tag: "After", step: verify });
        // Pressing what opened it closes it.
        s.send(after);
        assert.strictEqual(s.model.adding, null);
        // A move may make the picker's place another, so it closes.
        s.send(after).send(RecipeEditorMessage.MovedStep({ list: null, from: 3, to: 5 }));
        assert.strictEqual(s.model.adding, null);
        assert.strictEqual(s.model.save._tag, "Unsaved");
      }),
  );

  it.effect("edits nothing in a draft the list editor cannot draw", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(RecipeEditorNoDeps, propsOf(draftOf(drillRejoining(), now)));
      const before = s.model.draft;
      s.send(edit)
        .send(RecipeEditorMessage.ClickedRemoveStep({ step: step("verify") }))
        .send(RecipeEditorMessage.ToggledForEach({ step: step("verify"), on: true }))
        .send(RecipeEditorMessage.MovedStep({ list: null, from: 0, to: 2 }));
      assert.strictEqual(s.model.draft, before);
      assert.strictEqual(s.model.save._tag, "Saved");
      assert.lengthOf(s.pending, 0);
    }),
  );

  // Leaving is the three Stories above and not in this search: each held navigation is one more
  // Command pending, so a search with them in it never closes.
  it("every order of edits, saves and each answer of a save: it is Saving exactly while a save is in flight, and never two", () => {
    const { closed, states } = Story.explore(RecipeEditorNoDeps, props, {
      messages: [
        edit,
        another,
        RecipeEditorMessage.RequestedSave(),
        RecipeEditorMessage.ClickedKeepMine(),
        RecipeEditorMessage.ClickedRetrySave(),
      ],
      commands: [[SaveDraft, { success: () => [saved, theirs, lost] }]],
      invariant: (story) => story.pending.length === (story.model.save._tag === "Saving" ? 1 : 0),
      depth: 16,
    });
    assert.isTrue(closed);
    assert.isAbove(states, 20);
  });
});
