import { Name, StepId, validate, Version } from "@aemeth/core";
import { Router } from "@effect/ui";
import { Story } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Result, Schema } from "effect";
import { AppRoute } from "../routes";
import { draftOf, drillHolding, drillWired, publishedOf } from "../testing/editorPages";
import { catalog, recipeIdOf } from "../testing/logs";
import { now } from "../testing/runs";
import type { RecipeEditorModel } from "./editorModel";
import { RecipeEditorMessage } from "./editorModel";
import { DiscardDraft, PublishRecipe, RecipeEditorNoDeps, SaveDraft } from "./RecipeEditor";

const step = Schema.decodeUnknownSync(StepId);
const name = Schema.decodeUnknownSync(Name);

const propsOf = (initial = draftOf(drillWired(), now)) => ({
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

// An edit that leaves the draft holding, one that breaks its wiring, and one that puts it back
// as it was published, so that nothing has changed.
const retitled = RecipeEditorMessage.ChangedTitle({ text: "Restore drill, weekly" });
const unwired = RecipeEditorMessage.ClearedBinding({
  step: step("restore"),
  input: name("export"),
});
const saved = RecipeEditorMessage.SucceededSaveDraft({ revision: 5, savedAt: now });
const lost = RecipeEditorMessage.FailedSaveDraft({ refusal: { error: "Unreachable" } });
const v4 = Schema.decodeSync(Version)(4);
const published = RecipeEditorMessage.SucceededPublish({ version: v4 });
const refused = RecipeEditorMessage.FailedPublish({
  refusal: { error: "PublishRefused", stage: "Invariants", detail: "[]" },
});
const newer = RecipeEditorMessage.FailedPublish({
  refusal: { error: "VersionChanged", latest: v4 },
});

const holds = (model: RecipeEditorModel): boolean =>
  Result.isSuccess(validate(model.draft, catalog));

const drawerOpen = (model: RecipeEditorModel): boolean =>
  model.finish._tag === "ConfirmingPublish" ||
  model.finish._tag === "Publishing" ||
  model.finish._tag === "PublishFailed";

describe("RecipeEditor, publishing", () => {
  it.effect("opens the drawer over a saved draft that holds, and publishes its revision", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(RecipeEditorNoDeps, props);
      assert.isTrue(holds(s.model));
      s.send(RecipeEditorMessage.ClickedPublish());
      assert.strictEqual(s.model.finish._tag, "ConfirmingPublish");
      // The draft is not edited while the drawer is open.
      const before = s.model.draft;
      s.send(retitled).send(unwired);
      assert.strictEqual(s.model.draft, before);
      assert.strictEqual(s.model.save._tag, "Saved");

      s.send(RecipeEditorMessage.ClickedConfirmPublish()).expectExact(PublishRecipe);
      assert.deepStrictEqual(s.pending[0]?.command.args, {
        recipeId: recipeIdOf("restore-drill"),
        revision: 4,
      });
      assert.strictEqual(s.model.finish._tag, "Publishing");
      // Pressed again while it is in flight, nothing more is sent, and there is no way back.
      s.keepPending(PublishRecipe)
        .send(RecipeEditorMessage.ClickedConfirmPublish())
        .send(RecipeEditorMessage.ClickedGoBack());
      assert.lengthOf(s.pending, 1);
      assert.strictEqual(s.model.finish._tag, "Publishing");

      // Published, it lands on the recipe's page, whose latest is the new version.
      s.resolve(PublishRecipe, published).expectExact(Router.Push);
      assert.deepStrictEqual(s.pending[0]?.command.args, {
        route: AppRoute.Recipe({
          params: { recipeId: recipeIdOf("restore-drill") },
          search: {},
        }),
      });
      assert.strictEqual(s.model.leaving._tag, "Abandoned");
      s.resolve(Router.Push, "navigated");
    }),
  );

  it.effect(
    "does not open the drawer over a draft that does not hold, is unsaved or has no changes",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(RecipeEditorNoDeps, props);
        // Unsaved.
        s.send(retitled).send(RecipeEditorMessage.ClickedPublish());
        assert.strictEqual(s.model.finish._tag, "Editing");
        assert.lengthOf(s.pending, 0);
        // Saved, and its checks do not hold.
        s.send(unwired).send(RecipeEditorMessage.RequestedSave()).resolve(SaveDraft, saved);
        assert.isFalse(holds(s.model));
        s.send(RecipeEditorMessage.ClickedPublish()).send(
          RecipeEditorMessage.ClickedConfirmPublish(),
        );
        assert.strictEqual(s.model.finish._tag, "Editing");
        assert.lengthOf(s.pending, 0);

        // The published version as it is: it holds, and changes nothing.
        const same = yield* Story.make(RecipeEditorNoDeps, propsOf(draftOf(drillHolding(), now)));
        same.send(RecipeEditorMessage.ClickedPublish());
        assert.strictEqual(same.model.finish._tag, "Editing");
        assert.lengthOf(same.pending, 0);
      }),
  );

  it.effect(
    "keeps the drawer open on a refusal, and offers a discard when a newer version is out",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(RecipeEditorNoDeps, props);
        s.send(RecipeEditorMessage.ClickedPublish())
          .send(RecipeEditorMessage.ClickedConfirmPublish())
          .resolve(PublishRecipe, refused);
        assert.strictEqual(s.model.finish._tag, "PublishFailed");
        s.send(RecipeEditorMessage.ClickedGoBack());
        assert.strictEqual(s.model.finish._tag, "Editing");

        s.send(RecipeEditorMessage.ClickedPublish())
          .send(RecipeEditorMessage.ClickedConfirmPublish())
          .resolve(PublishRecipe, newer)
          .send(RecipeEditorMessage.ClickedDiscard());
        assert.strictEqual(s.model.finish._tag, "ConfirmingDiscard");
        s.send(RecipeEditorMessage.ClickedConfirmDiscard()).expectExact(DiscardDraft);
        assert.deepStrictEqual(s.pending[0]?.command.args, {
          recipeId: recipeIdOf("restore-drill"),
          revision: 4,
        });
        // Discarded, nothing holds the way out, and the recipe's page is shown.
        s.resolve(DiscardDraft, RecipeEditorMessage.SucceededDiscard()).expectExact(Router.Push);
        assert.deepStrictEqual(s.pending[0]?.command.args, {
          route: AppRoute.Recipe({ params: { recipeId: recipeIdOf("restore-drill") }, search: {} }),
        });
        assert.strictEqual(s.model.leaving._tag, "Abandoned");
        s.resolve(Router.Push, "navigated");
      }),
  );

  it.effect("asks before a discard, waits for a save in flight, and says a refused one", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(RecipeEditorNoDeps, props);
      s.send(retitled).send(RecipeEditorMessage.RequestedSave()).keepPending(SaveDraft);
      s.send(RecipeEditorMessage.ClickedDiscard());
      assert.strictEqual(s.model.finish._tag, "Editing");
      s.resolve(SaveDraft, saved).send(RecipeEditorMessage.ClickedDiscard());
      assert.strictEqual(s.model.finish._tag, "ConfirmingDiscard");
      s.send(RecipeEditorMessage.ClickedConfirmDiscard()).resolve(
        DiscardDraft,
        RecipeEditorMessage.FailedDiscard({ refusal: { error: "Unreachable" } }),
      );
      assert.deepStrictEqual(s.model.finish, {
        _tag: "DiscardFailed",
        refusal: { error: "Unreachable" },
      });
      s.send(RecipeEditorMessage.ClickedGoBack());
      assert.strictEqual(s.model.finish._tag, "Editing");
      assert.strictEqual(s.model.leaving._tag, "No");
    }),
  );

  it.effect("hands a publish or a discard refused for a newer save to the conflict's notice", () =>
    Effect.gen(function* () {
      const changedBy = {
        error: "DraftChanged" as const,
        revision: 7,
        savedBy: "dana@example.com",
      };
      const s = yield* Story.make(RecipeEditorNoDeps, props);
      s.send(RecipeEditorMessage.ClickedPublish())
        .send(RecipeEditorMessage.ClickedConfirmPublish())
        .resolve(PublishRecipe, RecipeEditorMessage.FailedPublish({ refusal: changedBy }));
      assert.strictEqual(s.model.finish._tag, "Editing");
      assert.deepStrictEqual(s.model.save, {
        _tag: "Conflict",
        revision: 7,
        savedBy: "dana@example.com",
      });
      s.send(RecipeEditorMessage.ClickedKeepMine()).expectExact(SaveDraft);
      s.resolve(SaveDraft, RecipeEditorMessage.SucceededSaveDraft({ revision: 8, savedAt: now }));

      s.send(RecipeEditorMessage.ClickedDiscard())
        .send(RecipeEditorMessage.ClickedConfirmDiscard())
        .resolve(DiscardDraft, RecipeEditorMessage.FailedDiscard({ refusal: changedBy }));
      assert.strictEqual(s.model.finish._tag, "Editing");
      assert.strictEqual(s.model.save._tag, "Conflict");
    }),
  );

  it.effect("saves nothing once a discard with unsaved edits is done", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(RecipeEditorNoDeps, props);
      s.send(retitled)
        .send(RecipeEditorMessage.ClickedDiscard())
        .send(RecipeEditorMessage.ClickedConfirmDiscard())
        .resolve(DiscardDraft, RecipeEditorMessage.SucceededDiscard())
        .expectExact(Router.Push);
      assert.strictEqual(s.model.finish._tag, "Done");
      s.resolve(Router.Push, "navigated");
      // The window blurs, or the autosave's wait ends, on the way out: nothing is sent.
      s.send(RecipeEditorMessage.RequestedSave()).send(unwired);
      assert.lengthOf(s.pending, 0);
    }),
  );

  // The property decision 0013 gave M4: whatever the order of edits, saves, opening, confirming
  // and closing, and whatever each Command answers, no publish is sent for a draft that does not
  // hold or is not saved, and the drawer is never open over one.
  it("every order of edits, saves and publishing: the drawer is open, and a publish sent, only over a saved draft that holds", () => {
    const { closed, states } = Story.explore(RecipeEditorNoDeps, props, {
      messages: [
        retitled,
        unwired,
        RecipeEditorMessage.RequestedSave(),
        RecipeEditorMessage.ClickedPublish(),
        RecipeEditorMessage.ClickedConfirmPublish(),
        RecipeEditorMessage.ClickedGoBack(),
      ],
      commands: [
        [SaveDraft, { success: () => [saved, lost] }],
        [PublishRecipe, { success: () => [refused, newer] }],
      ],
      invariant: (story) => {
        const publishing = story.pending.filter(
          (each) => each.command.name === "recipes/PublishRecipe",
        );
        const safe = holds(story.model) && story.model.save._tag === "Saved";
        return (!drawerOpen(story.model) || safe) && (publishing.length === 0 || safe);
      },
      depth: 12,
    });
    assert.isTrue(closed);
    assert.isAbove(states, 20);
  });
});
