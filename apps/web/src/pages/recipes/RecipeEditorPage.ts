import { ThemeButton } from "#components/ThemeButton";
import { refusalOf } from "#domain/refusal";
import { DraftTag } from "#domain/tags";
import { nextTheme, Theme } from "#domain/theme";
import { wordsOf } from "#domain/wording";
import { GetBlocks } from "#queries/GetBlocks";
import { GetDraft } from "#queries/GetDraft";
import { Api } from "#services/Api";
import { Command, Component, Head, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Layer, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { RecipeEditor } from "../../recipes/RecipeEditor";
import { AppRoute } from "../../routes";

const EditRoute = AppRoute.subset(["RecipeEdit"]);

const RecipeEditorPageMessage = UiSchema.TaggedEnum({
  RequestedThemeEditor: { theme: Theme },
  /** After a conflict: the person asked for the draft the engine holds. */
  RequestedTheirDraft: {},
  ClickedTheme: {},
});

const RecipeEditorPageEvents = UiSchema.TaggedEnum({
  /** The theme the switcher in the page's bar asks for; the app owns it. */
  RequestedTheme: { theme: Theme },
});

/**
 * Has the draft read again. The editor is keyed by the revision the draft was read at, so the
 * engine's newer one starts it over with theirs.
 */
class ReloadDraft extends Command.Service<ReloadDraft>()("recipes/ReloadDraft", {
  invalidates: () => [DraftTag],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

/**
 * The editor's page (M4, "The web app"): it reads the draft and the block catalog, and holds
 * the editor between them. The editor is keyed by the recipe and by the revision the draft was
 * read at, so it holds no query and its Model is the draft from then on.
 */
const RecipeEditorPageNoDeps = Html.component({
  name: "RecipeEditorPage",
  props: Schema.Struct({ route: EditRoute, timeZone: Schema.String, theme: Theme }),
  model: Schema.Struct({}),
  message: RecipeEditorPageMessage,
  events: RecipeEditorPageEvents,
  queries: {
    draft: {
      query: GetDraft,
      args: ({ props }) => ({ recipeId: props.route.params.recipeId }),
      // Never taken from the history's saved state: after Back or a reload the draft is read
      // from the engine, which may hold a later revision than this entry last saw.
      restore: false,
    },
    catalog: { query: GetBlocks, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: {
    RequestedThemeEditor: ($, { theme }) =>
      $.emit(RecipeEditorPageEvents.RequestedTheme({ theme })),
    RequestedTheirDraft: ($) => $.run(ReloadDraft.make()),
    ClickedTheme: ($) =>
      $.emit(RecipeEditorPageEvents.RequestedTheme({ theme: nextTheme($.props.theme) })),
  },
  head: ($) => [Head.title(`Edit ${$.props.route.params.recipeId}`)],
  view: (h) => {
    const { route, theme, timeZone } = h.props;
    const { recipeId } = route.params;
    const read = Option.getOrUndefined(AsyncResult.value(h.queries.draft));
    const catalog = Option.getOrUndefined(AsyncResult.value(h.queries.catalog));
    if (read !== undefined && catalog !== undefined) {
      return RecipeEditor(h, {
        key: `${recipeId}/${read.draft.revision}`,
        props: {
          route,
          initial: read.draft,
          published: read.published,
          catalog,
          timeZone,
          theme,
          // The draft shown is the last one read: a read that failed since is said in the editor.
          theirsRefused: AsyncResult.isFailure(h.queries.draft)
            ? refusalOf(h.queries.draft.cause)
            : undefined,
        },
        onEmit: {
          RequestedTheme: ({ theme: asked }) =>
            RecipeEditorPageMessage.RequestedThemeEditor({ theme: asked }),
          RequestedTheirDraft: () => RecipeEditorPageMessage.RequestedTheirDraft(),
        },
      });
    }
    const failed = AsyncResult.isFailure(h.queries.draft)
      ? refusalOf(h.queries.draft.cause)
      : AsyncResult.isFailure(h.queries.catalog)
        ? refusalOf(h.queries.catalog.cause)
        : null;
    return h.section.class("page").children(
      h.div
        .class("bar")
        .children(
          h.nav
            .class("crumbs muted")
            .attr("aria-label", "Breadcrumb")
            .children(
              h.a.attr("href", AppRoute.Recipes.href()).children("Recipes"),
              h.span.children("/"),
              h.span.class("id ellipsis").children(recipeId),
              h.span.children("/"),
              h.span.children("draft"),
            ),
          h.span.class("grow"),
          ThemeButton(h, theme, RecipeEditorPageMessage.ClickedTheme()),
        ),
      failed === null
        ? h.p.class("muted state-line").children("Reading the draft…")
        : h.div
            .class("state-line")
            .attr("role", "alert")
            .children(
              h.p.children(wordsOf(failed).says),
              h.p.class("muted").children(wordsOf(failed).next),
              h.p
                .class("muted")
                .children(
                  h.a.attr("href", AppRoute.Recipes.href()).children("Back to the recipes"),
                ),
            ),
    );
  },
});

/** The page with its queries and the editor's Command. */
export const RecipeEditorPage = RecipeEditorPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetDraft.layer, GetBlocks.layer, ReloadDraft.layer).pipe(
      Layer.provideMerge(Api.layer),
    ),
  ),
);
