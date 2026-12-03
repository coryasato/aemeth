import { IndexedState, isPublished, ListRunsQuery, RecipeId, RunId } from "@aemeth/core";
import type { RunSummary } from "@aemeth/core";
import { Icon } from "#components/icons";
import { ThemeButton } from "#components/ThemeButton";
import { UpdatedAt } from "#components/UpdatedAt";
import { foldRuns } from "#domain/fold";
import type { Line } from "#domain/fold";
import { ownKnownOf } from "#domain/own";
import { refusalOf } from "#domain/refusal";
import { nextTheme, Theme } from "#domain/theme";
import { dayLabel } from "#domain/time";
import { filterLabel, wordsOf } from "#domain/wording";
import { CountRuns } from "#queries/CountRuns";
import { GetMe } from "#queries/GetMe";
import { GetRunEvents } from "#queries/GetRunEvents";
import { GetRunRecipe } from "#queries/GetRunRecipe";
import { ListAttention } from "#queries/ListAttention";
import { ListRecipes } from "#queries/ListRecipes";
import { ListRuns } from "#queries/ListRuns";
import { Command, Component, Head, Router, UiSchema } from "@effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "@effect/ui/html";
import { Combobox } from "@effect/ui-kit";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { AppRoute } from "../routes";
import { NeedsYouCard } from "../runs/NeedsYouCard";
import { RunPreview } from "../runs/RunPreview";
import { FoldRow, RowHead, RunRow, RunRowRef } from "../runs/RunRow";

const RunsRoute = AppRoute.subset(["Runs"]);
const AppNavigation = Router.navigable(AppRoute);

/** A run's page. */
const hrefOf = (run: RunSummary) => AppRoute.Run.href({ params: { runId: run.runId } });

/** Whether the engine's search takes this text as a part of a run's id: core's rule, asked of core. */
const searchable = (id: string): boolean => Schema.is(ListRunsQuery)({ id });

/** The picker's value for "any recipe". */
const anyRecipe = "";

export const RunListPageMessage = UiSchema.TaggedEnum({
  ClickedStateFilter: { state: Schema.UndefinedOr(IndexedState) },
  UpdatedIdSearch: { text: Schema.String },
  ToggledFold: { key: Schema.String },
  ToggledNeedsYou: {},
  ClickedLoadOlder: {},
  ToggledPreview: {},
  ClickedRow: { runId: RunId },
  FocusedRow: { runId: RunId },
  PressedUp: {},
  PressedDown: {},
  PressedOpen: {},
  RequestedOpenRecipePicker: {},
  RequestedCloseRecipePicker: {},
  PickedRecipe: { recipe: Schema.NullOr(Schema.String) },
  RequestedRecipeText: { text: Schema.String },
  ClickedTheme: {},
});

const RunListPageEvents = UiSchema.TaggedEnum({
  /** The theme the switcher in the page's bar asks for; the app owns it. */
  RequestedTheme: { theme: Theme },
});

/** Moves the focus to a run's row, so that Enter and Space reach the list after a click or an arrow. */
const focusRow = (runId: RunId) =>
  HtmlCommand.focus(RunRowRef.at(runId), () => undefined).pipe(Command.asNoop);

/** Selects a run: the URL's, and the focus. */
const select = (route: typeof RunsRoute.Type, runId: RunId) => [
  Router.patchSearch(AppRoute, route, { run: runId }).pipe(Command.asNoop),
  focusRow(runId),
];

const RunListPageModel = Schema.Struct({
  /** The folds the person opened, by key. */
  open: Schema.Array(Schema.String),
  /** Whether the "Needs you" card shows every run, or five. */
  needsAll: Schema.Boolean,
  /** Whether the preview is open: a preference, kept while the page is (design decision 62). */
  preview: Schema.Boolean,
  picker: Schema.Struct({ open: Schema.Boolean, text: Schema.String }),
});

/** The runs the list shows, as loaded, or none while it loads or was refused. */
const loadedRuns = (
  runs: AsyncResult.AsyncResult<{ readonly items: ReadonlyArray<RunSummary> }, unknown>,
) => (AsyncResult.isSuccess(runs) ? runs.value.items : []);

/** The runs in the order the keys move through them: the rows drawn, folds as they are. */
const rowOrder = (lines: ReadonlyArray<Line>): ReadonlyArray<RunSummary["runId"]> =>
  lines.flatMap((line) => (line._tag === "Run" ? [line.run.runId] : []));

/**
 * The run list: the "Needs you" card over a table grouped by day, in which routine successes
 * fold, with a preview that opens and closes (design decisions 58 to 63). The filters and the
 * selected run are the URL's; the Model holds which folds are open and what the person toggled.
 */
export const RunListPageNoDeps = Html.component({
  name: "RunListPage",
  props: Schema.Struct({
    route: RunsRoute,
    timeZone: Schema.String,
    theme: Theme,
    /** Whether the preview starts open; read once. Closed unless said. */
    initialPreview: Schema.optionalKey(Schema.Boolean),
  }),
  model: RunListPageModel,
  message: RunListPageMessage,
  events: RunListPageEvents,
  queries: {
    attention: { query: ListAttention, args: () => ({}) },
    runs: {
      query: ListRuns,
      // Typing a run's id changes the search on every key: it is read once the text holds still.
      debounce: "300 millis",
      args: ({ props }) => {
        const { state, recipe, id } = props.route.search;
        return { state, recipe, id: id !== undefined && searchable(id) ? id : undefined };
      },
    },
    counts: {
      query: CountRuns,
      args: ({ props }) => ({ recipe: props.route.search.recipe }),
    },
    recipes: { query: ListRecipes, args: () => ({}) },
    /** Aemeth's own resources, whose values carry the mark in the preview (design decision 80). */
    me: { query: GetMe, args: () => ({}) },
    events: {
      query: GetRunEvents,
      // Another run's log under this run's header would say the wrong thing: none is shown
      // until the selected run's arrives.
      dropPrevious: true,
      args: ({ model, props }) =>
        model.preview && props.route.search.run !== undefined
          ? { runId: props.route.search.run }
          : undefined,
    },
    // What the selected run touched is read from the recipe it started with.
    recipe: {
      query: GetRunRecipe,
      dropPrevious: true,
      args: ({ model, props }) =>
        model.preview && props.route.search.run !== undefined
          ? { runId: props.route.search.run }
          : undefined,
    },
  },
}).make({
  init: ($) => ({
    open: [],
    needsAll: false,
    preview: $.props.initialPreview ?? false,
    picker: { open: false, text: "" },
  }),
  update: {
    ClickedStateFilter: ($, { state }) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, { state, run: undefined }).pipe(Command.asNoop),
      ),
    UpdatedIdSearch: ($, { text }) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, {
          id: text === "" ? undefined : text,
          run: undefined,
        }).pipe(Command.asNoop),
      ),
    ToggledFold: ($, { key }) =>
      $.evolve({
        open: (open) => (open.includes(key) ? open.filter((k) => k !== key) : [...open, key]),
      }),
    ToggledNeedsYou: ($) => $.evolve({ needsAll: (all) => !all }),
    ClickedLoadOlder: ($) => $.loadMore("runs"),
    ToggledPreview: ($) => $.evolve({ preview: (open) => !open }),
    ClickedRow: ($, { runId }) => $.run(...select($.props.route, runId)),
    // A row reached with Tab is the one Enter opens.
    FocusedRow: ($, { runId }) =>
      runId === $.props.route.search.run
        ? $.model
        : $.run(Router.patchSearch(AppRoute, $.props.route, { run: runId }).pipe(Command.asNoop)),
    PressedUp: ($) => {
      const next = nextSelection(
        orderOf($.queries.runs, $.props.timeZone, $.model.open),
        $.props.route.search.run,
        -1,
      );
      return next === undefined ? $.model : $.run(...select($.props.route, next));
    },
    PressedDown: ($) => {
      const next = nextSelection(
        orderOf($.queries.runs, $.props.timeZone, $.model.open),
        $.props.route.search.run,
        1,
      );
      return next === undefined ? $.model : $.run(...select($.props.route, next));
    },
    PressedOpen: ($) => {
      const runId = $.props.route.search.run;
      return runId === undefined
        ? $.model
        : $.run(AppNavigation.Run.push({ params: { runId } }).pipe(Command.asNoop));
    },
    RequestedOpenRecipePicker: ($) => $.evolve({ picker: { open: true, text: "" } }),
    RequestedCloseRecipePicker: ($) => $.evolve({ picker: { open: false, text: "" } }),
    PickedRecipe: ($, { recipe }) => {
      const picked =
        recipe === null || recipe === anyRecipe ? undefined : Schema.decodeOption(RecipeId)(recipe);
      return $.evolve({ picker: { open: false, text: "" } }).run(
        Router.patchSearch(AppRoute, $.props.route, {
          recipe: picked === undefined || picked._tag === "None" ? undefined : picked.value,
          run: undefined,
        }).pipe(Command.asNoop),
      );
    },
    RequestedRecipeText: ($, { text }) => $.evolve({ picker: { open: $.model.picker.open, text } }),
    ClickedTheme: ($) =>
      $.emit(RunListPageEvents.RequestedTheme({ theme: nextTheme($.props.theme) })),
  },
  // While the start panel is open over the list, its keys are the panel's.
  subscriptions: ($) =>
    $.props.route.search.start !== undefined
      ? []
      : [
          // Up and down move the selection from anywhere on the page, unless the key was already
          // taken, as by the recipe picker or a field; the selected row then has the focus, and with it
          // Enter and Space, which are the rows' own (design decision 62).
          HtmlSubscription.onDocument(
            "keydown",
            ({ key, defaultPrevented, editable, ctrl, meta, alt, shift }) =>
              defaultPrevented || editable || ctrl || meta || alt || shift
                ? undefined
                : key === "ArrowUp"
                  ? RunListPageMessage.PressedUp()
                  : key === "ArrowDown"
                    ? RunListPageMessage.PressedDown()
                    : undefined,
            { preventDefault: true },
          ),
        ],
  head: () => [Head.title("Runs")],
  view: (h, model) => {
    const { route, timeZone: zone } = h.props;
    const { search } = route;
    const recipes = AsyncResult.isSuccess(h.queries.recipes) ? h.queries.recipes.value.recipes : [];
    const titleOf = (run: RunSummary) =>
      recipes.find((recipe) => recipe.id === run.recipe.id)?.title ?? run.recipe.id;
    const runs = h.queries.runs;
    const counts = AsyncResult.isSuccess(h.queries.counts) ? h.queries.counts.value.counts : null;
    const total = counts === null ? null : Object.values(counts).reduce((a, b) => a + b, 0);
    const pageAt = AsyncResult.isSuccess(runs) ? (runs.value.pages[0]?.at ?? null) : null;
    const days = foldRuns(loadedRuns(runs), zone, new Set(model.open));
    const selected = search.run;
    const peeking = model.preview;
    const selectedRun =
      selected === undefined ? undefined : loadedRuns(runs).find((run) => run.runId === selected);
    const idText = search.id ?? "";
    const idBad = idText !== "" && !searchable(idText);
    // The counts are of every run, not of those whose id matches: with an id search they are left out.
    const shownCounts = search.id === undefined ? counts : null;
    const pickerItems = [
      { value: anyRecipe, label: "Any recipe" },
      // A recipe that is only a draft has no runs to filter by.
      ...recipes.flatMap((recipe) =>
        isPublished(recipe) ? [{ value: recipe.id, label: recipe.title }] : [],
      ),
    ];

    const filterTab = (state: IndexedState | undefined) =>
      h.button
        .key(state ?? "All")
        .class("seg")
        .attrs({ type: "button", "aria-pressed": search.state === state ? "true" : "false" })
        .on("click", RunListPageMessage.ClickedStateFilter({ state }))
        .children(
          state === undefined ? "All" : filterLabel[state],
          shownCounts === null
            ? null
            : h.span
                .class("muted num")
                .children(
                  ` ${(state === undefined ? (total ?? 0) : shownCounts[state]).toLocaleString("en-US")}`,
                ),
        );

    const picker = Combobox(h, {
      props: {
        open: model.picker.open,
        value: search.recipe ?? anyRecipe,
        inputValue: model.picker.text,
        items: pickerItems,
        inputInPopup: true,
      },
      onEmit: {
        RequestedOpen: () => RunListPageMessage.RequestedOpenRecipePicker(),
        RequestedClose: () => RunListPageMessage.RequestedCloseRecipePicker(),
        Picked: ({ value }) =>
          RunListPageMessage.PickedRecipe({ recipe: typeof value === "string" ? value : null }),
        RequestedInputValue: ({ inputValue }) =>
          RunListPageMessage.RequestedRecipeText({ text: inputValue }),
        Highlighted: () => undefined,
        Settled: () => undefined,
      },
      view: (combobox) =>
        h.div.class("pickwrap").children(
          combobox.label(h.div).class("visually-hidden").children("Recipe"),
          combobox
            .trigger(h.button)
            .class("pick")
            .children(
              h.span.children(
                h.span.class("muted").children("Recipe "),
                search.recipe === undefined
                  ? `Any of ${recipes.length}`
                  : (recipes.find((recipe) => recipe.id === search.recipe)?.title ?? search.recipe),
              ),
              combobox.icon(h.span).class("muted").children(Icon(h, "chevronDown")),
            ),
          combobox
            .positioner(h.div)
            .class("positioner")
            .children(
              combobox
                .popup(h.div)
                .class("picker")
                .children(
                  combobox
                    .input(h.input)
                    .class("input")
                    .attrs({ placeholder: "Find a recipe by name or id" }),
                  combobox.empty(h.div).class("muted small").children("No recipe matches"),
                  combobox
                    .list(h.div)
                    .class("picklist")
                    .children(
                      combobox.items.map(({ label, value }) =>
                        combobox
                          .item({ element: h.div, value })
                          .class("src")
                          .children(
                            h.span
                              .class("ellipsis")
                              .children(
                                label,
                                value === anyRecipe
                                  ? null
                                  : h.span.class("id").children(` ${value}`),
                              ),
                            combobox
                              .itemIndicator({ element: h.span, value })
                              ?.children(Icon(h, "succeeded", "Chosen")),
                          ),
                      ),
                    ),
                ),
            ),
        ),
    });

    const list = h.div.class("pcol").children(
      h.div.class("filters").children(
        h.div
          .class("row segs")
          .attrs({ role: "group", "aria-label": "State" })
          .children(
            filterTab(undefined),
            IndexedStates.map((state) => filterTab(state)),
          ),
        h.span.class("grow"),
        picker,
      ),
      AsyncResult.isSuccess(h.queries.attention)
        ? NeedsYouCard(h, {
            attention: h.queries.attention.value,
            titleOf,
            hrefOf,
            zone,
            expanded: model.needsAll,
            toggle: RunListPageMessage.ToggledNeedsYou(),
          })
        : null,
      AsyncResult.match(runs, {
        onInitial: () => h.p.class("muted state-line").children("Loading the runs…"),
        onFailure: ({ cause }) => {
          const words = wordsOf(refusalOf(cause));
          return h.div
            .class("state-line")
            .attr("role", "alert")
            .children(h.p.children(words.says), h.p.class("muted").children(words.next));
        },
        onSuccess: ({ value, waiting }) =>
          value.items.length === 0
            ? h.p
                .class("muted state-line")
                .children(
                  search.state === undefined &&
                    search.recipe === undefined &&
                    search.id === undefined
                    ? "No run has started yet."
                    : "No run matches these filters.",
                )
            : h.div
                .class("rows")
                .attrs({
                  role: "group",
                  "aria-label": "Runs by day",
                  tabindex: "0",
                  "aria-busy": waiting ? "true" : "false",
                })
                // Up and down move the selection, Space opens and closes the preview, Enter opens
                // the selected run; none of them commits anything (design decision 62). They are
                // the rows' own, so a focused control elsewhere keeps Enter and Space.
                .on(
                  "keydown",
                  ({ key, ctrl, meta, alt, shift }) => rowKey(key, ctrl || meta || alt || shift),
                  {
                    preventDefault: true,
                  },
                )
                .children(
                  // Hidden by the stylesheet while rows have two lines.
                  RowHead(h),
                  days.map((day) =>
                    h.section
                      .key(day.day)
                      .attr("aria-label", dayLabel(day.day, pageAt ?? 0, zone))
                      .children(
                        h.div
                          .class("qgroup")
                          .children(
                            h.span.children(dayLabel(day.day, pageAt ?? 0, zone)),
                            h.span.class("num").children(String(day.count)),
                          ),
                        day.lines.map((line) =>
                          line._tag === "Fold"
                            ? FoldRow(h, {
                                runs: line.runs,
                                latest: line.latest,
                                earliest: line.earliest,
                                title: titleOf(line.latest),
                                zone,
                                open: line.open,
                                toggle: RunListPageMessage.ToggledFold({ key: line.key }),
                              })
                            : RunRow(h, {
                                run: line.run,
                                title: titleOf(line.run),
                                now: pageAt ?? line.run.startedAt,
                                zone,
                                href: hrefOf(line.run),
                                selected: line.run.runId === selected,
                                select: peeking
                                  ? RunListPageMessage.ClickedRow({ runId: line.run.runId })
                                  : undefined,
                                focus: RunListPageMessage.FocusedRow({ runId: line.run.runId }),
                                focusable: true,
                              }),
                        ),
                      ),
                  ),
                ),
      }),
    );

    const loaded = loadedRuns(runs).length;
    const more = AsyncResult.isSuccess(runs) ? runs.value.more : null;
    const foot = h.div.class("foot").children(
      h.span
        .class("muted")
        .children(
          `Showing ${loaded.toLocaleString("en-US")}${total === null || shownCounts === null ? "" : ` of ${(search.state === undefined ? total : shownCounts[search.state]).toLocaleString("en-US")}`}`,
        ),
      h.span.class("grow"),
      h.span.class("muted small").children("↑ ↓ move · Space preview · Enter open"),
      h.span.class("grow"),
      more === null || more._tag === "End"
        ? null
        : h.button
            .class("btn small")
            .attrs({ type: "button", "aria-busy": more._tag === "Loading" ? "true" : undefined })
            .on("click", RunListPageMessage.ClickedLoadOlder())
            .children(
              more._tag === "Loading"
                ? "Loading older…"
                : more._tag === "Failed"
                  ? "Try loading older again"
                  : "Load 50 older",
            ),
    );

    return h.section.class("page").children(
      h.div.class("bar").children(
        h.h1.class("h1 small").children("Runs"),
        h.span.class("grow"),
        pageAt === null ? null : UpdatedAt(h, { props: { at: pageAt, timeZone: zone } }),
        h.span.class("col").children(
          h.input
            .class(`input search${idBad ? " bad" : ""}`)
            .attrs({
              type: "search",
              "aria-label": "Find a run by its id",
              placeholder: "Find by run id",
              spellcheck: "false",
            })
            .value(idText)
            .on("input", ({ value }) => RunListPageMessage.UpdatedIdSearch({ text: value })),
          idBad
            ? h.span
                .class("small bad-text")
                .attr("role", "status")
                .children("A run id holds only letters, digits, - and _.")
            : null,
        ),
        ThemeButton(h, h.props.theme, RunListPageMessage.ClickedTheme()),
        h.button
          .class("iconbtn")
          .attrs({
            type: "button",
            "aria-pressed": peeking ? "true" : "false",
            "aria-label": "Preview the selected run",
            title: "Preview the selected run",
          })
          .on("click", RunListPageMessage.ToggledPreview())
          .children(Icon(h, "preview")),
      ),
      // One frame whether the preview is open or not, so that the rows stay the same elements and
      // a focused row keeps the focus when Space opens the preview.
      h.div.class(peeking ? "ep" : "ep closed").children(
        h.section
          .class(peeking ? "list narrow" : "list")
          .attr("aria-label", "Runs")
          .children(h.div.class("scroll").children(list), foot),
        !peeking
          ? null
          : selectedRun === undefined
            ? h.aside
                .class("peek")
                .attr("aria-label", "The selected run")
                .children(
                  h.p.class("muted").children("Select a run with ↑ and ↓, or by clicking it."),
                )
            : RunPreview(h, {
                run: selectedRun,
                title: titleOf(selectedRun),
                events: h.queries.events,
                recipe: h.queries.recipe,
                own: ownKnownOf(h.queries.me),
                now: pageAt ?? selectedRun.startedAt,
                zone,
                href: hrefOf(selectedRun),
                close: RunListPageMessage.ToggledPreview(),
              }),
      ),
    );
  },
});

/** What a key pressed in the rows means, or nothing: a key with a modifier is the browser's. */
const rowKey = (key: string, modified: boolean) => {
  if (modified) {
    return undefined;
  }
  switch (key) {
    case " ":
      return RunListPageMessage.ToggledPreview();
    case "Enter":
      return RunListPageMessage.PressedOpen();
    default:
      return undefined;
  }
};

/** The states in the order of the filters (design decision 59). */
const IndexedStates: ReadonlyArray<IndexedState> = [
  "Running",
  "WaitingForApproval",
  "NeedsAttention",
  "Failed",
  "Succeeded",
  "Cancelled",
];

/** The run ids in the order the rows are drawn: what the keys move through. */
const orderOf = (
  runs: AsyncResult.AsyncResult<{ readonly items: ReadonlyArray<RunSummary> }, unknown>,
  zone: string,
  open: ReadonlyArray<string>,
): ReadonlyArray<RunSummary["runId"]> =>
  rowOrder(foldRuns(loadedRuns(runs), zone, new Set(open)).flatMap((day) => day.lines));

/**
 * The run one row up or down from the selected one. With none selected, or one no longer drawn,
 * down selects the first row and up the last.
 */
export const nextSelection = <Id extends string>(
  order: ReadonlyArray<Id>,
  current: Id | undefined,
  by: 1 | -1,
): Id | undefined => {
  const at = current === undefined ? -1 : order.indexOf(current);
  if (at === -1) {
    return by === 1 ? order[0] : order.at(-1);
  }
  return order[Math.min(order.length - 1, Math.max(0, at + by))];
};

/** The page with its queries. */
export const RunListPage = RunListPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListAttention.layer,
      ListRuns.layer,
      CountRuns.layer,
      ListRecipes.layer,
      GetRunEvents.layer,
      GetRunRecipe.layer,
      GetMe.layer,
    ),
  ),
);
