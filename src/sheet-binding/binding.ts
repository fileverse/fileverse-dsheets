import { isDraft, original } from 'immer';
import isEqual from 'lodash/isEqual';
import {
  planImport,
  type CellResult,
  type ChangeBatch,
  type ChunkCell,
  type Command,
  type FormulaResolver,
  type JsonObject,
  type RangeRef,
  type SheetStore,
  type StepMeta,
  type StoreWarning,
  type TabChunk,
  type TabId,
} from '../sheet-store';
import {
  updateContextWithSheetData,
  type Context,
} from '../sheet-engine/core/context';
import type { DefinedName, Sheet } from '../sheet-engine/core/types';
import {
  applyRemoteCells,
  type RemoteCellChange,
} from '../sheet-engine/core/api/cell';
import { getFilterHiddenRowsUnionFromFilterMap } from '../sheet-engine/core/modules/rowVisibility';
import type { WideRange } from '../sheet-engine/core/modules/formula-transitive-deps';
import type {
  RecipeEdit,
  StoreBinding,
} from '../sheet-engine/react/components/Workbook/store-binding';
import { applyCellChanges, contentChanges, type CellId } from './apply-batch';
import { applyOrderChanges, shownIds, type ShownIds } from './apply-orders';
import {
  AxisPropBook,
  applyAxisPropChanges,
  hiddenRowConfig,
  setHiddenRows,
} from './axis-props';
import {
  FilterBook,
  engineFilter,
  filterHiddenRows,
  showFilter,
} from './filter-sync';
import { captureAnchors, closingAgain, restoreAnchors } from './follow-ids';
import { MergeBook, setSheetMerges } from './merges';
import { applyTabPropChanges, engineTabProps } from './tab-props';
import {
  addedTabs,
  applyTabOrder,
  keepShownTabVisible,
  orderSheets,
  removedTabs,
  renamedTabs,
  tabOrderStep,
} from './tab-sync';
import { buildSheet, indexTab, type TabInfo } from './build-sheet';
import { EditQueue } from './edit-queue';
import { FormulaIndex, type IndexedFormula } from './formula-index';
import { IdPool } from './id-pool';
import {
  engineParts,
  joinParts,
  sameStoredParts,
  toEngineContent,
  withDerived,
} from './engine-cell';
import { PositionIndex } from './position-index';
import { RangeBook, TabFormats, rectOf, type Rect } from './range-sync';
import { hasTakenCells, recalculate, type Recomputed } from './recalculate';
import { readsSameCells } from './same-cells';
import { isFormulaEvalPending } from '../sheet-engine/core/modules/formula-async-eval';
import { shiftedTabs, tabNamesOf, translateRecipe } from './translate';
import {
  NameBook,
  changedNames,
  formulasNaming,
  movesNames,
  nameCommands,
} from './names';
import { formattedTabs, setConditionFormats } from './conditional-formats';
import { applyLinkChanges, setChunkLinks } from './links';
import { EntryBook, enteredTabs, setMedia } from './media';
import {
  dataBlockWrites,
  networkCells,
  readDataBlocks,
  setLiveQueries,
  type DataBlock,
} from './queries';
import { CommentBook, movesAnchors, type CommentThreadRef } from './comments';
import { RuleBook, retick, setValidation, validatedTabs } from './validation';

export type SheetStoreEvent =
  | { type: 'unknown-patch'; paths: string[] }
  | { type: 'axis-mismatch'; tabs: TabId[] }
  | { type: 'store-warning'; warnings: StoreWarning[] }
  | { type: 'self-check-mismatch'; tab: TabId; cells: number }
  | { type: 'apply-failed'; tabs: TabId[]; error: string }
  | { type: 'formula-roundtrip'; tab: TabId; cells: number }
  | { type: 'load-failed'; error: string }
  | { type: 'self-check'; tab: TabId; cells: number };

/** How long the binding waits with nothing pending before its self-check, unless the host sets it. */
export const DEFAULT_SELF_CHECK_DELAY_MS = 30_000;

type Apply = (recipe: (draft: Context) => void, record?: boolean) => void;

/** An error's name only: a message can quote the sheet's own data. */
export const errorName = (error: unknown): string =>
  error instanceof Error ? error.name : typeof error;

/** How many formulas each tab's cell writes keep as A1 text, because they did not convert to tokens and back. */
function textFormulas(commands: Command[]): Map<TabId, number> {
  const counts = new Map<TabId, number>();
  for (const command of commands)
    if (command.op === 'setCells')
      for (const { content } of command.cells)
        if (typeof content?.f === 'string' && content.f.startsWith('='))
          counts.set(command.tab, (counts.get(command.tab) ?? 0) + 1);
  return counts;
}

/** A batch without the row and column changes of tabs its tab order step removes. */
function withoutRemovedTabs(
  batch: ChangeBatch,
  step: ReturnType<typeof tabOrderStep>,
): ChangeBatch {
  const removed = removedTabs(step);
  if (removed.length === 0) return batch;
  return {
    ...batch,
    orders: batch.orders.filter(
      (order) => order.tab === null || !removed.includes(order.tab),
    ),
  };
}

/** Calls each listener; one that throws does not stop the batch, whose recalculation and reads still run. */
function notifyAll(listeners: Set<() => void>): void {
  for (const listener of listeners)
    try {
      listener();
    } catch {
      // The host's own error; the binding has nothing to redraw.
    }
}

const cellKey = ({ tab, row, col }: CellId) => `${tab}:${row}:${col}`;

/** True when a recipe added, removed or reordered tabs, rows or columns. */
const movedIds = ({ before, after }: RecipeEdit): boolean =>
  before.length !== after.length ||
  after.some((sheet, i) => {
    const was = before[i];
    return (
      was?.id !== sheet.id ||
      was.rowIds !== sheet.rowIds ||
      was.colIds !== sheet.colIds
    );
  });

/** Cells a batch gives a result for without changing their content. */
function resultChanges(batch: ChangeBatch): CellId[] {
  const content = new Set(contentChanges(batch).map(cellKey));
  const out: CellId[] = [];
  for (const change of batch.maps) {
    if (change.type !== 'results' || change.tab === null) continue;
    for (const key of [...Object.keys(change.set), ...change.deleted]) {
      const [row, col] = key.split(':');
      const cell = { tab: change.tab, row, col };
      if (!content.has(cellKey(cell))) out.push(cell);
    }
  }
  return out;
}

/**
 * The cells, of those given, that a formula reads: one with a dependent in
 * the dependency graph, inside a wide formula's range or inside a named
 * range. All of them while the graph is incomplete, or while a wide formula's
 * ranges are unknown.
 */
function readByFormulas(ctx: Context, cells: CellId[]): CellId[] {
  const cache = ctx.formulaCache;
  if (cells.length === 0 || !cache.depGraphComplete) return cells;
  const wide: WideRange[] = [];
  for (const key of cache.formulasWithWideRangeDeps) {
    const ranges = cache.wideRangesByFormula.get(key);
    if (!ranges) return cells;
    wide.push(...ranges);
  }
  const index = PositionIndex.fromSheets(ctx.luckysheetfile);
  const names = ctx.definedNames ?? [];
  return cells.filter(({ tab, row, col }) => {
    const r = index.indexOf(tab, 'rows', row);
    const c = index.indexOf(tab, 'cols', col);
    if (r < 0 || c < 0) return false;
    if (cache.revDepsByCell.get(`${tab}:${r}:${c}`)?.size) return true;
    const holds = (sheetId: string, rows: number[], cols: number[]) =>
      sheetId === tab &&
      r >= rows[0] &&
      r <= rows[1] &&
      c >= cols[0] &&
      c <= cols[1];
    return (
      wide.some((w) =>
        holds(w.sheetId, [w.startRow, w.endRow], [w.startCol, w.endCol]),
      ) || names.some((n) => holds(n.sheetId, n.range.row, n.range.column))
    );
  });
}

/** Batches made by this client's own undo and redo: results are not undone, so they are computed again here. */
const RECALCULATED: ReadonlySet<string> = new Set(['undo', 'redo']);

/** Batches made by collaborators: this client recalculates what they changed and repairs results that differ. */
const THEIRS: ReadonlySet<string> = new Set(['remote', 'inbox']);

type Pending = {
  batch: ChangeBatch;
  ranges: Map<TabId, RangeRef[]>;
  /** Defined names the batch adds, changes or removes. */
  names: string[];
};

/** Puts back the selection an undo or redo step was made from, when its tab is shown. */
function restoreSelection(draft: Context, meta: StepMeta | null): void {
  const selection = meta?.selection as RecipeEdit['selection'];
  if (!selection || selection.sheetId !== draft.currentSheetId) return;
  draft.luckysheet_select_save = selection.ranges as never;
}

type Reread = {
  tab: TabId;
  refs: RangeRef[];
  own: Map<string, JsonObject>;
};

type Fill = ShownIds & { cells: Map<string, ChunkCell> };

/** A tab read from the store to be shown here: its chunks and its tab settings. */
type ReadTab = {
  id: TabId;
  chunks: TabChunk[];
  props: Record<string, unknown>;
};

/** Cells with content among those read for shown rows and columns. */
const filledContent = (fills: Fill[]): CellId[] =>
  fills.flatMap(({ tab, cells }) =>
    [...cells.values()]
      .filter((cell) => cell.content)
      .map((cell) => ({ tab, row: cell.row, col: cell.col })),
  );

/** Tabs whose rows or columns a batch inserted, deleted or reordered. */
const reorderedTabs = (batch: ChangeBatch): TabId[] => [
  ...new Set(
    batch.orders
      .filter((order) => order.type !== 'tabOrder' && order.tab !== null)
      .map((order) => order.tab as TabId),
  ),
];

/** Tabs whose merges a batch changed, or whose rows or columns it changed. */
const mergedTabs = (batch: ChangeBatch, reordered: TabId[]): TabId[] => [
  ...new Set([
    ...reordered,
    ...batch.maps
      .filter((change) => change.type === 'merges' && change.tab !== null)
      .map((change) => change.tab as TabId),
  ]),
];

/** Tabs whose tab values a batch changed, or whose rows or columns it changed. */
const filteredTabs = (batch: ChangeBatch, reordered: TabId[]): TabId[] => [
  ...new Set([
    ...reordered,
    ...batch.maps
      .filter((change) => change.type === 'props' && change.tab !== null)
      .map((change) => change.tab as TabId),
  ]),
];

/** Tabs whose row settings a batch changed and that `filteredTabs` leaves out. */
const rowSetTabs = (batch: ChangeBatch, filtered: TabId[]): TabId[] => [
  ...new Set(
    batch.maps
      .filter(
        (change) =>
          change.type === 'rowProps' &&
          change.tab !== null &&
          !filtered.includes(change.tab),
      )
      .map((change) => change.tab as TabId),
  ),
];

/**
 * Writes the text of formulas again from the store's tokens at the engine's
 * current positions, after rows or columns of a tab they refer to were
 * inserted, deleted or reordered.
 */
function rerenderFormulas(draft: Context, formulas: IndexedFormula[]): void {
  if (formulas.length === 0) return;
  const index = PositionIndex.fromSheets(draft.luckysheetfile);
  const resolver = index.resolver(tabNamesOf(draft.luckysheetfile));
  let changed = false;
  for (const { tab, row, col, fx } of formulas) {
    const sheet = draft.luckysheetfile.find((s) => s.id === tab);
    const r = index.indexOf(tab, 'rows', row);
    const c = index.indexOf(tab, 'cols', col);
    const cell = sheet?.data?.[r]?.[c] as { f?: string } | null | undefined;
    if (!cell?.f) continue;
    const f = toEngineContent({ fx }, tab, resolver).f;
    if (typeof f !== 'string' || f === cell.f) continue;
    cell.f = f;
    changed = true;
  }
  if (changed) draft.formulaCache.resetDependencyIndexes();
}

const formulaCells = (formulas: IndexedFormula[]): CellId[] =>
  formulas.map(({ tab, row, col }) => ({ tab, row, col }));

/**
 * The shown sheet's settings and media as the context's own, and its row and
 * column sizes, as the Workbook sets them when it first shows a tab.
 */
function showSheet(draft: Context): void {
  const sheet = draft.luckysheetfile.find((s) => s.id === draft.currentSheetId);
  if (!sheet) return;
  draft.config = (sheet.config ?? {}) as never;
  draft.insertedImgs = sheet.images;
  draft.insertedIframes = sheet.iframes;
  if (sheet.data?.length) updateContextWithSheetData(draft, sheet.data);
}

/** Puts a tab's range lists from the store into the engine's `config`. */
function setRangeLists(draft: Context, tab: TabId, book: RangeBook): void {
  const sheet = draft.luckysheetfile.find((s) => s.id === tab);
  if (!sheet) return;
  const lists = book.engineLists(
    tab,
    PositionIndex.fromSheets(draft.luckysheetfile),
  );
  sheet.config = { ...sheet.config, ...lists } as never;
  if (tab === draft.currentSheetId)
    draft.config = { ...draft.config, ...lists } as never;
}

/**
 * Keeps a Workbook and a sheet store equal: engine recipes become store
 * commands, store batches become engine changes. `index` follows the store's
 * row and column orders; the engine's own orders are its sheets' ID lists.
 */
export class SheetBinding implements StoreBinding {
  readonly index = new PositionIndex();
  readonly book = new RangeBook();
  readonly merges = new MergeBook();
  readonly filters = new FilterBook();
  readonly validation = new RuleBook('dv');
  readonly conditions = new RuleBook('cf');
  readonly entries = new EntryBook();
  private axisProps = new AxisPropBook();
  private comments = new CommentBook();
  private names = new NameBook();
  private anchorListeners = new Set<() => void>();
  private blockListeners = new Set<() => void>();
  private decoration: ((draft: Context) => void) | null = null;
  /** Results recalculated after collaborators' changes, written after a short random delay. */
  private repairs = new Map<TabId, Map<string, CellResult>>();
  private repairTimer: ReturnType<typeof setTimeout> | null = null;
  private selfCheckTimer: ReturnType<typeof setTimeout> | null = null;
  /** The tab the self-check compares next: the tab on screen when the last check or edit saw it. */
  private checkTab: TabId | null = null;
  /** When the self-check last compared, so a sheet that never goes idle for long is still checked. */
  private lastSelfCheck = Date.now();
  /** A check held back (an open cell editor, a failed read) is not tried again before this time. */
  private heldUntil = 0;
  /** Counts store batches and engine edits, so a check can tell its store read went stale. */
  private generation = 0;
  /** Tabs a batch failed to reach the engine for; they are drawn again from the store once the binding is idle. */
  private failedTabs = new Set<TabId>();
  /** The store state of the last failed recipe, and how many failed in it. */
  private failedAt = -1;
  private failures = 0;
  /** The `apply` of the Workbook last connected; another one is a new Workbook. */
  private connection: Apply | null = null;
  private formulas = new FormulaIndex();
  private queue = new EditQueue<RecipeEdit>(
    (edit) => this.send(edit),
    (edit) => edit.patches.length === 0 && !edit.names,
  );
  private apply: Apply | null = null;
  private pending: Pending[] = [];
  private busy = false;
  /** Set while a recalculation of the cells taken from a formula job waits to be applied. */
  private takenQueued = false;
  /** Set while an edit is written: the store's batch for it waits until its results are written too, and carries them. */
  private sending = false;
  private idleWaiters: Array<() => void> = [];
  private unsubscribe: () => void;
  /** The store's tab order, as its batches give it. */
  private tabIds: TabId[] = [];
  /**
   * The row and column IDs of the engine's sheets as the last recipe or edit
   * that could change them left them: `index` runs ahead of the engine while
   * a batch waits to be applied. Null until the Workbook connects.
   */
  private shown: PositionIndex | null = null;
  /** The store's undo and redo step counts, as its last batch gave them. */
  private history = { undo: 0, redo: 0 };

  /** Tells the host; a handler that throws does not stop the edit or batch being handled. */
  private onEvent: (event: SheetStoreEvent) => void;

  constructor(
    private store: SheetStore,
    handler: (event: SheetStoreEvent) => void = () => {},
    private options: {
      repairDelay?: () => number | null;
      selfCheckDelay?: () => number | null;
      selfCheckMaxWait?: number;
    } = {},
  ) {
    this.onEvent = (event) => {
      try {
        handler(event);
      } catch {
        // The error is the host's; reporting it would call the handler again.
      }
    };
    this.unsubscribe = store.onChange((batch) => this.receive(batch));
  }

  /** True when nothing done through this binding is written. */
  get readOnly(): boolean {
    return this.store.readOnly;
  }

  /** Reads every tab and builds the engine sheets, the first tab active. */
  async load(): Promise<Sheet[]> {
    const meta = await this.store.open();
    this.tabIds = meta.tabs.map((t) => t.id);
    this.history = meta.history;
    this.comments.load(meta.commentAnchors);
    this.names.load(meta.names);
    const tabs: TabInfo[] = meta.tabs.map((t, order) => ({
      id: t.id,
      name: String(t.props.name ?? t.id),
      order,
      active: order === 0,
    }));
    const chunks = new Map<TabId, TabChunk[]>();
    for (const tab of tabs) chunks.set(tab.id, await this.readTab(tab.id));
    const resolver = this.index.resolver(tabs);
    return tabs.map((tab, i) =>
      this.buildTab(tab, chunks.get(tab.id)!, meta.tabs[i].props, resolver),
    );
  }

  /** Reads one tab's chunks and records its orders, ranges, merges, filter and formulas. */
  private async readTab(tab: TabId): Promise<TabChunk[]> {
    const list: TabChunk[] = [];
    await this.store.readTab(tab, (chunk) => list.push(chunk));
    indexTab(list, this.index, this.book);
    const first = list.find((chunk) => chunk.first);
    this.axisProps.load(tab, first?.rowProps, first?.colProps);
    this.merges.load(tab, first?.merges);
    this.filters.load(tab, first?.props);
    this.validation.load(tab, first?.dv);
    this.conditions.load(tab, first?.cf);
    this.entries.load(tab, first?.entries);
    this.formulas.load(tab, list);
    return list;
  }

  /** The engine sheet of one tab read from the store, with its merges, filter, hidden rows and tab settings. */
  private buildTab(
    info: TabInfo,
    chunks: TabChunk[],
    props: Record<string, unknown>,
    resolver: FormulaResolver,
  ): Sheet {
    const sheet = buildSheet(info, chunks, this.index, resolver, this.book);
    setSheetMerges(null, sheet, this.merges.engineMerges(info.id, this.index));
    setValidation(sheet, this.validation, this.index);
    setConditionFormats(sheet, this.conditions, this.index);
    setMedia(null, sheet, this.entries);
    setLiveQueries(sheet, this.entries, this.index);
    setChunkLinks(
      sheet,
      chunks.flatMap((chunk) => chunk.cells).filter((c) => c.link != null),
      this.index,
    );
    Object.assign(
      sheet,
      engineFilter(this.filters.get(info.id), info.id, this.index),
    );
    sheet.config = {
      ...sheet.config,
      ...hiddenRowConfig(
        (sheet.config ?? {}) as never,
        filterHiddenRows(this.filters.get(info.id), info.id, this.index),
      ),
    } as never;
    // v1 kept protection in the config; the store keeps it as a tab setting.
    if (props.authority != null)
      sheet.config = {
        ...(sheet.config as object),
        authority: props.authority,
      } as never;
    return Object.assign(sheet, engineTabProps(props));
  }

  /** Reads the tabs a batch added that are still in the store's order. */
  private async readTabs(ids: TabId[]): Promise<ReadTab[]> {
    if (ids.length === 0) return [];
    const meta = await this.store.open();
    const tabs: ReadTab[] = [];
    for (const id of ids) {
      const info = meta.tabs.find((t) => t.id === id);
      if (info)
        tabs.push({ id, chunks: await this.readTab(id), props: info.props });
    }
    return tabs;
  }

  /** Adds the sheets of tabs read from the store, in the store's tab order. */
  private addTabs(draft: Context, tabs: ReadTab[]): void {
    if (tabs.length === 0) return;
    for (const { id, chunks, props } of tabs) {
      if (
        !this.tabIds.includes(id) ||
        draft.luckysheetfile.some((s) => s.id === id)
      )
        continue;
      const name = String(props.name ?? id);
      const resolver = this.index.resolver([
        ...tabNamesOf(draft.luckysheetfile),
        { id, name },
      ]);
      draft.luckysheetfile.push(
        this.buildTab(
          { id, name, order: draft.luckysheetfile.length, active: false },
          chunks,
          props,
          resolver,
        ),
      );
      draft.formulaCache.markDepGraphIncomplete();
    }
    orderSheets(draft, this.tabIds);
  }

  /**
   * Brings the engine's tabs in line with the store's: drops the sheets of
   * tabs the store no longer has, keeping one as the engine always shows a
   * sheet, puts the rest in the store's order and shows a visible tab. While
   * edits wait to be sent, a tab the store never had is one this engine added
   * and stays.
   */
  private followTabs(draft: Context): void {
    const live = new Set(this.tabIds);
    const deleted = new Set(this.store.deletedTabIds());
    const unsent = this.queue.pending > 0;
    const kept = draft.luckysheetfile.filter(
      (sheet) =>
        live.has(sheet.id as TabId) ||
        (unsent && !deleted.has(sheet.id as TabId)),
    );
    if (kept.length > 0 && kept.length < draft.luckysheetfile.length)
      draft.luckysheetfile = kept;
    orderSheets(draft, this.tabIds);
    keepShownTabVisible(draft);
  }

  reserve(): (edit: RecipeEdit) => void {
    return this.queue.reserve();
  }

  idPool(): IdPool {
    return new IdPool();
  }

  flush(): void {
    this.queue.flush();
  }

  /**
   * Starts applying store changes to the engine. A connect with another
   * `apply` is a new Workbook mounting over the sheets first loaded, so every
   * tab is drawn again from the store; the same `apply` again is the same
   * Workbook, whose state and waiting updates stay.
   */
  connect(apply: Apply): () => void {
    this.apply = apply;
    if (this.connection && this.connection !== apply) {
      // Batches that arrived while unmounted are in the store the redraw
      // reads; applying them, or repairing results, on the old sheets would
      // compute from what those sheets held.
      this.pending.length = 0;
      this.clearRepairs();
      this.queue.abandonUnfilled();
      for (const tab of this.tabIds) this.failedTabs.add(tab);
    }
    this.connection = apply;
    apply((draft) => {
      this.showNames(draft);
      this.noteShown(draft);
    });
    if (this.decoration) apply(this.decoration);
    this.drain();
    return () => {
      if (this.apply !== apply) return;
      this.apply = null;
      this.queue.mark();
    };
  }

  undo(): void {
    this.store.undo();
  }

  redo(): void {
    this.store.redo();
  }

  /** Positions as the engine shows them, which the editor's positions are. */
  private positions(): PositionIndex {
    return this.shown ?? this.index;
  }

  /** Called at the end of a recipe that can change the engine's tabs, rows or columns. */
  private noteShown(draft: Context): void {
    this.shown = PositionIndex.fromSheets(draft.luckysheetfile);
  }

  /** The store's defined names at the positions `sheets` show, for a reader that mounts no Workbook. */
  definedNames(sheets: Sheet[]): DefinedName[] {
    return this.names.engineNames(
      PositionIndex.fromSheets(sheets),
      this.tabIds,
    );
  }

  /** Each comment thread's cell key (`<tab>_<row>_<col>`), or `WITHOUT_CELL_<alias>` when it has no shown cell. */
  commentKeys(): Record<string, string> {
    return this.comments.keys(this.positions(), this.tabIds);
  }

  /** Listens for changes that can move comment threads; returns a function that stops listening. */
  onAnchors(listener: () => void): () => void {
    this.anchorListeners.add(listener);
    return () => {
      this.anchorListeners.delete(listener);
    };
  }

  /** Anchors threads that have none yet at the cells their keys name, outside undo history. */
  anchorComments(threads: CommentThreadRef[]): void {
    const anchors = this.comments.firstAnchors(
      threads,
      this.positions(),
      this.tabIds,
    );
    if (Object.keys(anchors).length > 0) this.store.writeAnchors(anchors);
  }

  /**
   * Runs a view-only recipe (such as comment markers) on the engine without
   * sending it to the store; the latest one runs again when the Workbook
   * connects.
   */
  decorate(recipe: (draft: Context) => void): void {
    this.decoration = recipe;
    this.apply?.(recipe);
  }

  /** Puts the store's names into the engine; returns the names whose definition changed. */
  private showNames(draft: Context): string[] {
    const next = this.names.engineNames(
      PositionIndex.fromSheets(draft.luckysheetfile),
      this.tabIds,
    );
    const was = draft.definedNames ?? [];
    if (isEqual(next, was)) return [];
    draft.definedNames = next;
    return changedNames(was, next);
  }

  /**
   * Adds sheets an import parsed (plain v1 sheet objects) after the last tab,
   * or in place of every tab, with their content and defined names, as one
   * undo step. Added names whose name the workbook has are left out. Returns
   * the new tabs' IDs.
   */
  importSheets(
    sheets: Record<string, unknown>[],
    options: { replace: boolean; names?: Record<string, unknown>[] },
  ): TabId[] {
    const { tabs, commands, results } = planImport(sheets, {
      existing: this.tabIds,
      deleted: this.store.deletedTabIds(),
      existingNames: this.names.list(),
      replace: options.replace,
      names: options.names,
    });
    if (tabs.length === 0) return [];
    for (const [tab, cells] of textFormulas(commands))
      this.onEvent({ type: 'formula-roundtrip', tab, cells });
    this.sending = true;
    try {
      this.store.apply(commands);
      for (const [tab, writes] of results)
        if (writes.length > 0) this.store.writeResults(tab, writes);
    } finally {
      this.sending = false;
    }
    this.drain();
    return tabs;
  }

  /** Every tab's data blocks, keyed `<row>_<column>` at the positions shown. */
  dataBlocks(): Record<string, Record<string, DataBlock>> {
    return readDataBlocks(this.entries, this.positions(), this.tabIds);
  }

  /** Listens for changes that can add, move or remove data blocks; returns a function that stops listening. */
  onDataBlocks(listener: () => void): () => void {
    this.blockListeners.add(listener);
    return () => {
      this.blockListeners.delete(listener);
    };
  }

  /** Stores data blocks the editor registered on a tab (null removes one), outside undo history. */
  writeDataBlocks(tab: TabId, blocks: Record<string, DataBlock | null>): void {
    const writes = dataBlockWrites(tab, blocks, this.entries, this.positions());
    if (Object.keys(writes).length > 0) this.store.writeEntries(tab, writes);
  }

  /**
   * Stores the editor's data blocks that the store lacks or holds
   * differently. A block missing from the editor's list is not removed: the
   * list can be older than the store's.
   */
  syncDataBlocks(blocks: Record<string, Record<string, DataBlock>>): void {
    const stored = this.dataBlocks();
    for (const [tab, list] of Object.entries(blocks)) {
      if (!this.tabIds.includes(tab)) continue;
      const changed = Object.fromEntries(
        Object.entries(list).filter(
          ([key, block]) => !isEqual(stored[tab]?.[key], block),
        ),
      );
      if (Object.keys(changed).length > 0) this.writeDataBlocks(tab, changed);
    }
  }

  private notifyBlocks(): void {
    notifyAll(this.blockListeners);
  }

  private notifyAnchors(): void {
    notifyAll(this.anchorListeners);
  }

  /**
   * Called inside a recipe: tells the listeners once that recipe has run
   * (React may run it later, or twice), so they read what the engine shows.
   */
  private notifyAfter(anchors: boolean, blocks: boolean): () => void {
    let queued = false;
    return () => {
      if (queued || (!anchors && !blocks)) return;
      queued = true;
      queueMicrotask(() => {
        if (anchors) this.notifyAnchors();
        if (blocks) this.notifyBlocks();
      });
    };
  }

  /**
   * Writes the results this client recalculated after collaborators'
   * changes now (the store skips any that already match). A cell that is no
   * longer a formula, or whose row or column is gone, is left out.
   */
  flushRepairs(): void {
    if (this.repairTimer) clearTimeout(this.repairTimer);
    this.repairTimer = null;
    const repairs = this.repairs;
    this.repairs = new Map();
    this.writeResults(repairs);
  }

  /** Writes results of formula cells still in the store, where their rows and columns are. */
  private writeResults(results: Map<TabId, Map<string, CellResult>>): void {
    for (const [tab, cells] of results) {
      const writes = [...cells]
        .filter(([key]) => this.formulas.has(tab, key))
        .map(([key, result]) => {
          const [row, col] = key.split(':');
          return { row, col, result };
        })
        .filter(
          ({ row, col }) =>
            this.index.indexOf(tab, 'rows', row) >= 0 &&
            this.index.indexOf(tab, 'cols', col) >= 0,
        );
      if (writes.length > 0) this.store.writeResults(tab, writes);
    }
  }

  /** Waits a short random time, then writes the results this client recalculated. */
  private armRepairs(): void {
    if (this.repairTimer) return;
    const delay = (
      this.options.repairDelay ?? (() => 200 + Math.random() * 800)
    )();
    if (delay === null) return;
    this.repairTimer = setTimeout(() => {
      this.repairTimer = null;
      this.flushRepairs();
    }, delay);
  }

  /** A test for the cells that show network results (data blocks, live queries), whose stored results stay. */
  private networkCells(
    draft: Context,
  ): (tab: TabId, r: number, c: number) => boolean {
    const cells = networkCells(
      this.entries,
      PositionIndex.fromSheets(draft.luckysheetfile),
      this.tabIds,
    );
    return (tab, r, c) => cells.has(`${tab}:${r}:${c}`);
  }

  /**
   * Cells waiting for repair that a batch brings a result for: this client
   * computes them again rather than show a result its own may replace.
   */
  private pendingWithResults(batch: ChangeBatch): CellId[] {
    const out: CellId[] = [];
    for (const change of batch.maps) {
      if (change.type !== 'results' || change.tab === null) continue;
      const pending = this.repairs.get(change.tab);
      if (!pending) continue;
      for (const key of [...Object.keys(change.set), ...change.deleted]) {
        if (!pending.has(key)) continue;
        const [row, col] = key.split(':');
        out.push({ tab: change.tab, row, col });
      }
    }
    return out;
  }

  /**
   * Called inside a recipe that may have taken a formula job: once it has
   * run (React may run it later), a recorded recipe computes the job's cells
   * where they are now and their results are written, as the job's would be.
   * The engine may already show them (its own delete recomputes), so they
   * are written whatever the recipe changed.
   */
  private evaluateTaken(draft: Context): void {
    if (this.takenQueued || !hasTakenCells(draft)) return;
    this.takenQueued = true;
    queueMicrotask(() => {
      this.takenQueued = false;
      this.apply?.((d) => {
        const recomputed = recalculate(d, [], {
          keep: this.networkCells(d),
          pending: true,
        });
        if (recomputed.length > 0)
          queueMicrotask(() => this.writeNow(recomputed));
      }, true);
    });
  }

  /** Writes recomputed results now, in place of any repair waiting for their cells. */
  private writeNow(recomputed: Recomputed[]): void {
    const results = new Map<TabId, Map<string, CellResult>>();
    for (const { tab, row, col, result } of recomputed) {
      this.repairs.get(tab)?.delete(`${row}:${col}`);
      if (!result) continue;
      const cells = results.get(tab) ?? new Map<string, CellResult>();
      cells.set(`${row}:${col}`, result);
      results.set(tab, cells);
    }
    this.writeResults(results);
  }

  /**
   * Records results recalculated after a collaborator's change, to write
   * after the delay. A cell asked about but not recomputed (one whose stored
   * result now stays) loses any result waiting for it.
   */
  private noteRepairs(asked: CellId[], recomputed: Recomputed[]): void {
    for (const { tab, row, col } of asked)
      this.repairs.get(tab)?.delete(`${row}:${col}`);
    for (const { tab, row, col, result } of recomputed) {
      if (!result) continue;
      const cells = this.repairs.get(tab) ?? new Map<string, CellResult>();
      cells.set(`${row}:${col}`, result);
      this.repairs.set(tab, cells);
    }
  }

  /** Resolves once every batch received so far is in the engine. */
  idle(): Promise<void> {
    if (!this.busy && this.pending.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private clearRepairs(): void {
    if (this.repairTimer) clearTimeout(this.repairTimer);
    this.repairTimer = null;
    this.repairs.clear();
  }

  /** True once `destroy` ran; a destroyed binding no longer writes. */
  destroyed = false;

  destroy(): void {
    this.destroyed = true;
    this.unsubscribe();
    this.apply = null;
    this.clearRepairs();
    if (this.selfCheckTimer) clearTimeout(this.selfCheckTimer);
    this.selfCheckTimer = null;
  }

  private send(edit: RecipeEdit): void {
    this.generation += 1;
    if (edit.selection?.sheetId)
      this.checkTab = edit.selection.sheetId as TabId;
    // Shifting empty cells changes no cell, but can still move a thread.
    if (edit.patches.length === 0 && !edit.names && !edit.anchorMoves?.length) {
      // Its slot may have held a redraw back; it restarts the self-check's wait.
      this.drain();
      return;
    }
    if (movedIds(edit)) this.shown = PositionIndex.fromSheets(edit.after);
    const translated = translateRecipe(
      edit.before,
      edit.after,
      edit.patches,
      this.index,
      this.book,
      this.merges,
      this.validation,
      this.conditions,
      this.entries,
    );
    const { results, unknown, mismatched } = translated;
    const commands = [
      ...translated.commands,
      ...this.comments.moveCommands(edit),
      ...(edit.names
        ? nameCommands(
            edit.names.before,
            edit.names.after,
            edit.after,
            shiftedTabs(edit.before, edit.after),
          )
        : []),
    ];
    if (unknown.length > 0)
      this.onEvent({ type: 'unknown-patch', paths: unknown });
    if (mismatched.length > 0)
      this.onEvent({ type: 'axis-mismatch', tabs: mismatched });
    for (const [tab, cells] of textFormulas(commands))
      this.onEvent({ type: 'formula-roundtrip', tab, cells });
    this.sending = true;
    try {
      if (commands.length > 0)
        this.store.apply(
          commands,
          edit.selection ? { selection: edit.selection } : undefined,
        );
      for (const [tab, writes] of results) {
        this.store.writeResults(tab, writes, { exactText: true });
        const pending = this.repairs.get(tab);
        for (const { row, col } of writes) pending?.delete(`${row}:${col}`);
      }
      for (const [tab, writes] of translated.outside)
        this.store.writeEntries(tab, writes);
    } finally {
      this.sending = false;
    }
    this.drain();
  }

  private receive(batch: ChangeBatch): void {
    this.generation += 1;
    this.history = batch.history;
    if (batch.warnings.length > 0)
      this.onEvent({ type: 'store-warning', warnings: batch.warnings });
    for (const order of batch.orders)
      if (order.type === 'tabOrder') this.tabIds = order.order;
      else if (order.tab !== null)
        this.index.setOrder(order.tab, order.type, order.order);
    this.formulas.note(batch);
    const ranges = new Map<TabId, RangeRef[]>();
    const names: string[] = [];
    for (const change of batch.maps) {
      this.axisProps.note(change);
      this.merges.note(change);
      this.filters.note(change);
      this.validation.note(change);
      this.conditions.note(change);
      this.entries.note(change);
      this.comments.note(change);
      names.push(...this.names.note(change));
      const touched = this.book.note(change);
      if (touched.length > 0 && change.tab !== null)
        ranges.set(change.tab, [...(ranges.get(change.tab) ?? []), ...touched]);
    }
    if (batch.origin === 'results') {
      const echo = this.sending ? this.pending.at(-1) : undefined;
      if (echo?.batch.origin === 'local')
        echo.batch = {
          ...echo.batch,
          maps: [...echo.batch.maps, ...batch.maps],
        };
      // Restarts the self-check's wait; while sending, the edit's drain does.
      if (!this.sending) this.drain();
      return;
    }
    this.pending.push({ batch, ranges, names });
    this.drain();
  }

  private drain(): void {
    while (
      this.apply &&
      !this.busy &&
      !this.sending &&
      this.pending.length > 0
    ) {
      const next = this.pending.shift()!;
      try {
        this.process(next);
      } catch (error) {
        this.failed(next.batch, error);
      }
    }
    if (!this.busy && !this.sending && this.pending.length === 0) {
      if (this.apply && this.failedTabs.size > 0 && this.queue.pending === 0) {
        void this.redraw();
        return;
      }
      for (const resolve of this.idleWaiters.splice(0)) resolve();
      this.armSelfCheck();
    }
  }

  /**
   * A recipe of the binding's that threw where the Workbook runs it (inside
   * React's update, after this binding handed it over): every tab is drawn
   * again from the store.
   */
  recipeFailed(error: unknown): void {
    // Once per store state: the first failure redraws, a second (the
    // redraw's own) is reported, and the rest wait for the next batch or edit.
    if (this.failedAt !== this.generation) this.failures = 0;
    this.failedAt = this.generation;
    this.failures += 1;
    if (this.failures > 2) return;
    this.onEvent({
      type: 'apply-failed',
      tabs: [...this.tabIds],
      error: errorName(error),
    });
    if (this.failures > 1) return;
    for (const tab of this.tabIds) this.failedTabs.add(tab);
    // Called inside React's state update: drain after it.
    queueMicrotask(() => this.drain());
  }

  /** Reports a batch the engine failed to apply and marks its tabs to be drawn again from the store. */
  private failed(batch: ChangeBatch, error: unknown): void {
    this.onEvent({
      type: 'apply-failed',
      tabs: this.markTabs(batch),
      error: errorName(error),
    });
  }

  /**
   * Marks the tabs a batch changed to be drawn again from the store, and
   * returns them: every tab when it changed the tab order or no tab still
   * shown (defined names, a removed tab).
   */
  private markTabs(batch: ChangeBatch): TabId[] {
    const named = batch.orders.some((order) => order.type === 'tabOrder')
      ? []
      : [
          ...new Set(
            [...batch.maps, ...batch.orders]
              .map((change) => change.tab)
              .filter((tab): tab is TabId => tab !== null)
              .filter((tab) => this.tabIds.includes(tab)),
          ),
        ];
    const tabs = named.length > 0 ? named : [...this.tabIds];
    for (const tab of tabs) this.failedTabs.add(tab);
    return tabs;
  }

  /**
   * Reports the tabs whose cells the engine refused, without cell data, once
   * however often React runs the recipe, and draws them again from the store.
   */
  private skipReporter(): (tab: TabId, error: unknown) => void {
    const reported = new Set<TabId>();
    return (tab, error) => {
      if (reported.has(tab)) return;
      reported.add(tab);
      this.failedTabs.add(tab);
      this.onEvent({
        type: 'apply-failed',
        tabs: [tab],
        error: errorName(error),
      });
      queueMicrotask(() => this.drain());
    };
  }

  /** Draws the failed tabs again from the store, as when the sheet opens, and drops tabs the store no longer has. */
  private async redraw(): Promise<void> {
    const ids = [...this.failedTabs].filter((tab) => this.tabIds.includes(tab));
    this.failedTabs.clear();
    for (const id of ids) this.repairs.delete(id);
    const generation = this.generation;
    const retry = () => {
      for (const id of ids) this.failedTabs.add(id);
    };
    this.busy = true;
    try {
      const tabs = await this.readTabs(ids);
      if (this.generation !== generation || !this.apply) {
        retry();
        return;
      }
      // The Workbook may run this recipe later; by then an edit or batch
      // may have made the read stale, and the recipe tries again.
      const notify = this.notifyAfter(true, true);
      this.apply?.(
        closingAgain((draft) => {
          if (this.generation !== generation || this.queue.pending > 0) {
            retry();
            queueMicrotask(() => this.drain());
            return;
          }
          const shown = draft.currentSheetId;
          for (const { id, chunks, props } of tabs) {
            const at = draft.luckysheetfile.findIndex((s) => s.id === id);
            const name = String(props.name ?? id);
            const sheet = this.buildTab(
              { id, name, order: Math.max(at, 0), active: false },
              chunks,
              props,
              this.index.resolver(tabNamesOf(draft.luckysheetfile)),
            );
            if (at < 0) draft.luckysheetfile.push(sheet);
            else
              draft.luckysheetfile[at] = {
                ...sheet,
                order: draft.luckysheetfile[at].order,
                status: draft.luckysheetfile[at].status,
              };
          }
          this.followTabs(draft);
          if (
            draft.currentSheetId !== shown ||
            tabs.some(({ id }) => id === shown)
          )
            showSheet(draft);
          if (!isEqual(draft.storeHistory, this.history))
            draft.storeHistory = { ...this.history };
          draft.formulaCache.markDepGraphIncomplete();
          this.showNames(draft);
          this.noteShown(draft);
          notify();
        }),
      );
      if (this.decoration) this.apply?.(this.decoration);
    } catch (error) {
      this.onEvent({
        type: 'apply-failed',
        tabs: ids,
        error: errorName(error),
      });
    } finally {
      this.busy = false;
      this.drain();
    }
  }

  /**
   * Runs the self-check once the binding has been idle for its delay; any
   * batch or edit restarts the wait. A check held back waits at least one
   * full delay before the next try, even past its maximum wait.
   */
  private armSelfCheck(hold = false): void {
    if (this.selfCheckTimer) clearTimeout(this.selfCheckTimer);
    this.selfCheckTimer = null;
    const idle = (
      this.options.selfCheckDelay ?? (() => DEFAULT_SELF_CHECK_DELAY_MS)
    )();
    if (idle === null || !this.apply) return;
    const now = Date.now();
    if (hold) this.heldUntil = now + idle;
    const maxWait = this.options.selfCheckMaxWait ?? 300_000;
    const delay = Math.max(
      0,
      Math.min(idle, this.lastSelfCheck + maxWait - now),
      this.heldUntil - now,
    );
    this.selfCheckTimer = setTimeout(() => {
      this.selfCheckTimer = null;
      this.selfCheck().catch(() => this.armSelfCheck(true));
    }, delay);
  }

  /** Nothing waiting to be applied, sent, or recorded: an engine edit reserves its slot before its recipe runs. */
  private isIdle(): boolean {
    return (
      !!this.apply &&
      !this.busy &&
      !this.sending &&
      this.pending.length === 0 &&
      this.queue.pending === 0
    );
  }

  /**
   * Compares the cells of the tab on screen with the store, when nothing is
   * waiting to be applied, sent or recorded. A formula's content counts, not
   * its result: results are recalculated and repaired, and volatile and
   * network cells keep their own. Cells that differ are drawn again from the
   * store, their dependents recalculated, and counted in a
   * `self-check-mismatch` event; rows or columns that differ are reported as
   * `axis-mismatch` instead. Every comparison that ran, clean or not, is
   * followed by a `self-check` event with the number of cells redrawn. Events
   * are sent after the recipe that found them. An open cell editor holds the
   * check back. Returns the number of cells redrawn, or null when the check
   * was skipped (busy, a store change or edit during the read, another tab on
   * screen, an open cell editor, or an axis mismatch) or when the Workbook
   * runs the comparison later.
   */
  async selfCheck(): Promise<number | null> {
    const tab =
      this.checkTab && this.tabIds.includes(this.checkTab)
        ? this.checkTab
        : this.tabIds[0];
    if (!tab || !this.isIdle()) return null;
    const generation = this.generation;
    const chunks: TabChunk[] = [];
    await this.store.readTab(tab, (chunk) => chunks.push(chunk));
    if (!this.isIdle() || this.generation !== generation) return null;
    const rows = this.index.ids(tab, 'rows');
    const cols = this.index.ids(tab, 'cols');
    let count: number | null = null;
    // React may run a recipe twice; report once, after it, with the
    // dependents' repairs armed.
    let reported = false;
    const report = (event: SheetStoreEvent) => {
      if (reported) return;
      reported = true;
      queueMicrotask(() => {
        this.armRepairs();
        this.onEvent(event);
      });
    };
    let completed = false;
    const complete = (cells: number) => {
      if (completed) return;
      completed = true;
      queueMicrotask(() => this.onEvent({ type: 'self-check', tab, cells }));
    };
    const skip = this.skipReporter();
    this.apply?.((draft) => {
      if (!this.isIdle() || this.generation !== generation) return;
      if (draft.currentSheetId !== tab) {
        this.checkTab = draft.currentSheetId as TabId;
        this.armSelfCheck();
        return;
      }
      if (draft.luckysheetCellUpdate?.length) {
        this.armSelfCheck(true);
        return;
      }
      const sheet = draft.luckysheetfile.find((s) => s.id === tab);
      if (!sheet?.data) return;
      this.lastSelfCheck = Date.now();
      if (!isEqual(sheet.rowIds, rows) || !isEqual(sheet.colIds, cols)) {
        report({ type: 'axis-mismatch', tabs: [tab] });
        return;
      }
      const built = buildSheet(
        { id: tab, name: tab, order: 0, active: false },
        chunks,
        this.index,
        this.index.resolver(tabNamesOf(draft.luckysheetfile)),
        this.book,
      );
      const pending = this.repairs.get(tab);
      const writes: RemoteCellChange[] = [];
      const shown = (isDraft(sheet) ? original(sheet)! : sheet).data!;
      built.data?.forEach((row, r) =>
        row.forEach((want, c) => {
          if (pending?.has(`${rows[r]}:${cols[c]}`)) return;
          const have = shown[r]?.[c] ?? null;
          if (sameStoredParts(have, want)) return;
          writes.push({
            r,
            c,
            v: withDerived(have, joinParts(engineParts(want)), true),
          });
        }),
      );
      count = writes.length;
      if (writes.length === 0) {
        complete(0);
        return;
      }
      applyRemoteCells(draft, writes, { id: tab }, (_cell, error) =>
        skip(tab, error),
      );
      const redrawn = writes.map(({ r, c }) => ({
        tab,
        row: rows[r],
        col: cols[c],
      }));
      this.noteRepairs(
        redrawn,
        recalculate(draft, redrawn, {
          keep: this.networkCells(draft),
          keepVolatile: true,
        }),
      );
      this.evaluateTaken(draft);
      report({ type: 'self-check-mismatch', tab, cells: writes.length });
      complete(writes.length);
    });
    return count;
  }

  private process({ batch, ranges, names }: Pending): void {
    const apply = this.apply!;
    const reordered = reorderedTabs(batch);
    const step = tabOrderStep(batch);
    const added = addedTabs(step);
    const following = this.formulas.referencing(
      [...reordered, ...renamedTabs(batch), ...removedTabs(step)].filter(
        (tab) => !added.includes(tab),
      ),
    );
    // Formulas to compute again. One whose stored text did not change, that
    // only had rows or columns shift around it and reads the same cells as
    // before, keeps its result. A sort rewrites the references of formulas
    // outside the sorted rows, so a changed formula is always computed.
    const rewritten = new Set(contentChanges(batch).map(cellKey));
    const renamedOrRemoved = new Set(
      this.formulas.referencing([...renamedTabs(batch), ...removedTabs(step)]),
    );
    const unmoved = readsSameCells(batch.orders);
    const stale = following.filter(
      (formula) =>
        renamedOrRemoved.has(formula) ||
        rewritten.has(cellKey(formula)) ||
        !unmoved(formula),
    );
    const skip = this.skipReporter();
    // Rows and columns this engine did not add itself: its insert gives them
    // a neighbour's settings, not their own (an undone delete brings some back).
    const restored =
      batch.origin === 'local'
        ? []
        : shownIds(withoutRemovedTabs(batch, step)).filter(
            (item) => !added.includes(item.tab),
          );
    const notify = this.notifyAfter(
      movesAnchors(batch),
      enteredTabs(batch).length > 0 || batch.orders.length > 0,
    );
    apply(
      closingAgain((draft) => {
        if (step) applyTabOrder(draft, step);
        const anchors = reordered.length > 0 ? captureAnchors(draft) : null;
        applyOrderChanges(draft, withoutRemovedTabs(batch, step));
        restoreAnchors(draft, anchors);
        applyAxisPropChanges(draft, batch, this.axisProps, restored);
        applyTabPropChanges(draft, batch);
        keepShownTabVisible(draft);
        applyCellChanges(draft, batch, this.book, skip);
        applyLinkChanges(draft, batch);
        rerenderFormulas(draft, following);
        // A skipped formula records no new dependencies or value, so what the
        // engine keeps by position may name where its cells were.
        if (stale.length < following.length) {
          draft.formulaCache.resetDependencyIndexes();
          if (!isFormulaEvalPending(draft))
            draft.formulaCache.execFunctionGlobalData = null as never;
        }
        for (const tab of reordered) setRangeLists(draft, tab, this.book);
        const filtered = filteredTabs(batch, reordered);
        for (const tab of filtered) {
          const index = PositionIndex.fromSheets(draft.luckysheetfile);
          const stored = this.filters.get(tab);
          showFilter(draft, tab, stored, index);
          const sheet = draft.luckysheetfile.find((s) => s.id === tab);
          if (sheet)
            setHiddenRows(draft, sheet, filterHiddenRows(stored, tab, index));
        }
        // The stored filter did not change: the engine's own may hold an
        // edit of this client's still waiting to be sent.
        for (const tab of rowSetTabs(batch, filtered)) {
          const sheet = draft.luckysheetfile.find((s) => s.id === tab);
          if (sheet)
            setHiddenRows(
              draft,
              sheet,
              getFilterHiddenRowsUnionFromFilterMap(sheet.filter),
            );
        }
        for (const tab of mergedTabs(batch, reordered)) {
          const sheet = draft.luckysheetfile.find((s) => s.id === tab);
          if (sheet)
            setSheetMerges(
              draft,
              sheet,
              this.merges.engineMerges(
                tab,
                PositionIndex.fromSheets(draft.luckysheetfile),
              ),
            );
        }
        this.showValidation(draft, [...validatedTabs(batch), ...reordered]);
        this.showFormats(draft, [...formattedTabs(batch), ...reordered]);
        const index = PositionIndex.fromSheets(draft.luckysheetfile);
        for (const tab of new Set(enteredTabs(batch))) {
          const sheet = draft.luckysheetfile.find((s) => s.id === tab);
          if (sheet) setMedia(draft, sheet, this.entries);
        }
        for (const tab of new Set([...enteredTabs(batch), ...reordered])) {
          const sheet = draft.luckysheetfile.find((s) => s.id === tab);
          if (sheet) setLiveQueries(sheet, this.entries, index);
        }
        retick(draft, contentChanges(batch));
        if (movesNames(batch)) this.showNames(draft);
        if (!isEqual(draft.storeHistory, batch.history))
          draft.storeHistory = { ...batch.history };
        if (RECALCULATED.has(batch.origin)) restoreSelection(draft, batch.meta);
        if (step || batch.orders.length > 0) this.noteShown(draft);
        this.evaluateTaken(draft);
        notify();
      }),
    );
    const own = RECALCULATED.has(batch.origin) || batch.origin === 'local';
    const changed = [
      ...(RECALCULATED.has(batch.origin) ? contentChanges(batch) : []),
      ...(own ? formulaCells(stale) : []),
    ];
    if (changed.length > 0)
      apply((draft) => {
        recalculate(draft, changed, { keep: this.networkCells(draft) });
        this.evaluateTaken(draft);
      }, true);
    if (RECALCULATED.has(batch.origin) && names.length > 0)
      apply((draft) => {
        recalculate(draft, formulasNaming(draft, names), {
          keep: this.networkCells(draft),
        });
        this.evaluateTaken(draft);
      }, true);
    const theirs = THEIRS.has(batch.origin)
      ? [...contentChanges(batch), ...formulaCells(stale)]
      : [];
    const given = THEIRS.has(batch.origin) ? resultChanges(batch) : [];
    const waited = THEIRS.has(batch.origin)
      ? this.pendingWithResults(batch)
      : [];
    /**
     * Recalculates what a collaborator's batch changed, once all of it is in
     * the engine, and the dependents of results it gave. A cell it gave a
     * result for is computed again when a repair waited for it as the batch
     * arrived (it may be written before this recipe runs) or as this recipe
     * runs (the recipes before it note repairs).
     */
    const recalcTheirs = (more: CellId[]) => {
      if (!THEIRS.has(batch.origin)) return;
      if (theirs.length + more.length + given.length === 0 && !names.length)
        return;
      this.apply?.((draft) => {
        const cells = [
          ...theirs,
          ...waited,
          ...this.pendingWithResults(batch),
          ...more,
          ...formulasNaming(draft, names),
        ];
        const asked = new Set(cells.map(cellKey));
        const inputs = readByFormulas(
          draft,
          given.filter((cell) => !asked.has(cellKey(cell))),
        );
        if (cells.length === 0 && inputs.length === 0) return;
        this.noteRepairs(
          cells,
          recalculate(draft, cells, {
            keep: this.networkCells(draft),
            keepVolatile: true,
            inputs,
          }),
        );
        this.evaluateTaken(draft);
      });
      this.armRepairs();
    };
    const remote = batch.origin !== 'local';
    const shown = remote
      ? shownIds(batch).filter((item) => !added.includes(item.tab))
      : [];
    if (
      !((ranges.size > 0 && remote) || shown.length > 0 || added.length > 0)
    ) {
      recalcTheirs([]);
    } else {
      this.busy = true;
      void Promise.all([
        remote ? this.reread(ranges) : Promise.resolve([]),
        this.readShown(shown),
        this.readTabs(added),
      ])
        .then(([reads, fills, tabs]) => {
          // Disconnected during the reads: the Workbook connecting again
          // draws these tabs from the store.
          if (!this.apply) {
            this.markTabs(batch);
            return;
          }
          try {
            const naming = this.formulas.referencing(tabs.map((tab) => tab.id));
            const notify = this.notifyAfter(
              fills.length > 0 || tabs.length > 0,
              tabs.length > 0,
            );
            this.apply?.(
              closingAgain((draft) => {
                this.addTabs(draft, tabs);
                if (step) this.followTabs(draft);
                if (tabs.length > 0) this.showNames(draft);
                rerenderFormulas(draft, naming);
                this.restyle(draft, reads, skip);
                this.fill(draft, fills, skip);
                this.showValidation(
                  draft,
                  fills.map((item) => item.tab),
                );
                if (tabs.length > 0 || step) this.noteShown(draft);
                notify();
              }),
            );
            const filled = [...filledContent(fills), ...formulaCells(naming)];
            if (RECALCULATED.has(batch.origin) && filled.length > 0)
              this.apply?.((draft) => {
                recalculate(draft, filled, { keep: this.networkCells(draft) });
                this.evaluateTaken(draft);
              }, true);
            recalcTheirs(filled);
          } catch (error) {
            this.failed(batch, error);
          }
        })
        .catch((error: unknown) => this.failed(batch, error))
        .finally(() => {
          this.busy = false;
          this.drain();
        });
    }
  }

  /** Puts the stored validation of tabs into their engine sheets. */
  private showValidation(draft: Context, tabs: TabId[]): void {
    const index = PositionIndex.fromSheets(draft.luckysheetfile);
    for (const tab of new Set(tabs)) {
      const sheet = draft.luckysheetfile.find((s) => s.id === tab);
      if (sheet) setValidation(sheet, this.validation, index);
    }
  }

  /** Puts the stored conditional formats of tabs into their engine sheets. */
  private showFormats(draft: Context, tabs: TabId[]): void {
    const index = PositionIndex.fromSheets(draft.luckysheetfile);
    for (const tab of new Set(tabs)) {
      const sheet = draft.luckysheetfile.find((s) => s.id === tab);
      if (sheet) setConditionFormats(sheet, this.conditions, index);
    }
  }

  /** The cells of rows and columns a batch made shown. */
  private async readShown(shown: ShownIds[]): Promise<Fill[]> {
    const fills: Fill[] = [];
    for (const item of shown) {
      const cells = new Map<string, ChunkCell>();
      for (const cell of await this.store.readCells(
        item.tab,
        item.axis,
        item.ids,
      ))
        cells.set(`${cell.row}:${cell.col}`, cell);
      fills.push({ ...item, cells });
    }
    return fills;
  }

  /** Writes the cells of shown rows and columns as the store has them, styles resolved the store's way. */
  private fill(
    draft: Context,
    fills: Fill[],
    skip: (tab: TabId, error: unknown) => void,
  ): void {
    const index = PositionIndex.fromSheets(draft.luckysheetfile);
    const resolver = index.resolver(tabNamesOf(draft.luckysheetfile));
    for (const { tab, axis, ids, cells } of fills) {
      const sheet = draft.luckysheetfile.find((s) => s.id === tab);
      if (!sheet?.data) continue;
      const formats = new TabFormats(this.book, tab, index);
      const across = index.ids(tab, axis === 'rows' ? 'cols' : 'rows');
      const writes: RemoteCellChange[] = [];
      for (const id of ids) {
        const p = index.indexOf(tab, axis, id);
        if (p < 0) continue;
        across.forEach((other, q) => {
          const [r, c] = axis === 'rows' ? [p, q] : [q, p];
          const [row, col] = axis === 'rows' ? [id, other] : [other, id];
          const cell = cells.get(`${row}:${col}`);
          const content = cell?.content
            ? toEngineContent(cell.content, tab, resolver)
            : null;
          const joined = joinParts({
            content: content && engineParts(content).content,
            result: cell?.result ?? null,
            format: formats.resolve(r, c, (cell?.format ?? {}) as JsonObject),
          });
          const current = sheet.data![r]?.[c];
          if (isEqual(joined, joinParts(engineParts(current)))) return;
          writes.push({ r, c, v: withDerived(current, joined, true) });
        });
      }
      if (writes.length > 0)
        applyRemoteCells(draft, writes, { id: tab }, (_cell, error) =>
          skip(tab, error),
        );
      setChunkLinks(
        sheet,
        [...cells.values()].filter((cell) => cell.link != null),
        index,
      );
    }
  }

  /** Own formats of the rows a range change covers, read from the store. */
  private async reread(ranges: Map<TabId, RangeRef[]>): Promise<Reread[]> {
    const reads: Reread[] = [];
    for (const [tab, refs] of ranges) {
      const rows = new Set<string>();
      for (const ref of refs) {
        const rect = rectOf(ref, tab, this.index);
        if (!rect) continue;
        for (let r = rect.r[0]; r <= rect.r[1]; r += 1) {
          const id = this.index.idAt(tab, 'rows', r);
          if (id) rows.add(id);
        }
      }
      const own = new Map<string, JsonObject>();
      for (const cell of await this.store.readCells(tab, 'rows', [...rows]))
        if (cell.format)
          own.set(`${cell.row}:${cell.col}`, cell.format as JsonObject);
      reads.push({ tab, refs, own });
    }
    return reads;
  }

  /** Puts the store's range lists in `config` and re-resolves the styles of the cells they cover. */
  private restyle(
    draft: Context,
    reads: Reread[],
    skip: (tab: TabId, error: unknown) => void,
  ): void {
    const index = PositionIndex.fromSheets(draft.luckysheetfile);
    for (const { tab, refs, own } of reads) {
      const sheet = draft.luckysheetfile.find((s) => s.id === tab);
      if (!sheet?.data) continue;
      setRangeLists(draft, tab, this.book);
      const formats = new TabFormats(this.book, tab, index);
      const rects = refs
        .map((ref) => rectOf(ref, tab, index))
        .filter((rect): rect is Rect => rect !== null);
      const writes: RemoteCellChange[] = [];
      for (const rect of rects)
        for (let r = rect.r[0]; r <= rect.r[1]; r += 1) {
          if (!sheet.data[r]) continue;
          for (let c = rect.c[0]; c <= rect.c[1]; c += 1) {
            const row = index.idAt(tab, 'rows', r);
            const col = index.idAt(tab, 'cols', c);
            const current = sheet.data[r][c];
            const parts = engineParts(current);
            const resolved = formats.resolve(
              r,
              c,
              own.get(`${row}:${col}`) ?? {},
            );
            if (isEqual(parts.format, resolved)) continue;
            parts.format = resolved;
            writes.push({
              r,
              c,
              v: withDerived(current, joinParts(parts), false),
            });
          }
        }
      if (writes.length > 0)
        applyRemoteCells(draft, writes, { id: tab }, (_cell, error) =>
          skip(tab, error),
        );
    }
  }
}
