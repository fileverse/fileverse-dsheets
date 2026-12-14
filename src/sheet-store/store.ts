import * as Y from 'yjs';
import { FormatIndex } from './format-index';
import { RangeEndIndex, updateFormula } from './formula/range-ends';
import { isValidAxisId, isValidTabId } from './ids';
import { sameJson, withoutUndefined } from './json';
import {
  FORMAT_KEY,
  STORE_FORMAT,
  TAB_ARRAYS,
  TAB_MAPS,
  WORKBOOK_MAPS,
  axisPropKey,
  cellKey,
  formatKey,
  parseTypeName,
  tabPropKey,
  tabTypeName,
  workbookTypeName,
  writtenByMigration,
  writtenBySeed,
  seededByKey,
  isSeedKey,
  SEED_TAB_ID,
  SEED_TAB_NAME,
  removedKey,
} from './layout';
import { nameRepairs, tabRenames } from './duplicate-names';
import {
  deleteRawPositions,
  firstRawPosition,
  hiddenRawPositions,
  insertedNextToRepeats,
  reanchored,
  insertPosition,
  previousSurvivors,
  rawPositionsOf,
  runOf,
  visibleOrder,
  type VisibleOrder,
  putBack,
  orderFromIds,
} from './order';
import { STORE_ORIGINS } from './origins';
import {
  keepPositions,
  rangeSpan,
  shrinkEnds,
  sortEnds,
  spanContains,
  spansOverlap,
  updateRange,
  type EndsUpdate,
} from './ranges';
import { resultsEqual } from './results';
import type {
  Axis,
  BatchOrigin,
  CellContent,
  CellRef,
  CellResult,
  ChangeBatch,
  ChunkCell,
  Command,
  DeletedMark,
  Json,
  JsonObject,
  MapChange,
  MergeEntry,
  OrderChange,
  RangeEntry,
  RangeRef,
  RefToken,
  RuleEntry,
  Snapshot,
  StepMeta,
  StoreWarning,
  TabChunk,
  TabId,
  TabMapName,
  WorkbookMapName,
  WorkbookMeta,
} from './types';

const STEP_META = 'step';
const DAY_MS = 24 * 60 * 60 * 1000;

export type SheetStoreOptions = {
  /** Content fingerprint of the doc, from the tracker the editor layer attached. */
  getFingerprint: () => string;
  now?: () => number;
  readOnly?: boolean;
};

export type SheetStore = {
  /** True when the store writes nothing. */
  readonly readOnly: boolean;
  open(): Promise<WorkbookMeta>;
  readTab(
    tab: TabId,
    onChunk: (chunk: TabChunk) => void,
    options?: { firstRow?: number; chunkRows?: number },
  ): Promise<void>;
  /** The shown cells of some rows or columns, as `readTab` gives them, e.g. for rows a batch has just made visible. */
  readCells(tab: TabId, axis: Axis, ids: string[]): Promise<ChunkCell[]>;
  snapshot(): Promise<Snapshot>;
  apply(commands: Command[], meta?: StepMeta): void;
  /**
   * Stores computed results outside undo history, skipping those that match.
   * `exactText` is for results of this client's own edit, which may change
   * only the shown text, as a number format does; a recalculation after a
   * collaborator's change must not set it, since clients can format one value
   * differently.
   */
  writeResults(
    tab: TabId,
    results: Array<CellRef & { result: CellResult | null }>,
    options?: { exactText?: boolean },
  ): void;
  /** Writes comment anchors (null removes one) outside undo history: placing a thread is not an edit to undo. */
  writeAnchors(anchors: Record<string, Json | null>): void;
  /** Writes a tab's entries (null removes one) outside undo history: what a network result registers is not an edit to undo. */
  writeEntries(tab: TabId, entries: Record<string, Json | null>): void;
  /** The IDs of deleted tabs, which a new tab cannot reuse. */
  deletedTabIds(): TabId[];
  undo(): void;
  redo(): void;
  compact(options?: { graceMs?: number }): void;
  onChange(listener: (batch: ChangeBatch) => void): () => void;
  destroy(): void;
};

type TabState = {
  id: TabId;
  maps: Record<TabMapName, Y.Map<unknown>>;
  rows: Y.Array<string>;
  cols: Y.Array<string>;
  rowOrder: VisibleOrder;
  colOrder: VisibleOrder;
  emittedRows: string[];
  emittedCols: string[];
  format: FormatIndex | null;
  /** IDs seen with two live copies at once, which only concurrent edits make. */
  repeated: Record<Axis, Set<string>>;
};

type WorkbookTypes = Record<WorkbookMapName, Y.Map<unknown>> & {
  tabOrder: Y.Array<string>;
};

const UNDO_EXCLUDED: ReadonlySet<TabMapName> = new Set(['results']);

/** The maps whose entries a delete or sort can rewrite. */
const REWRITTEN: ReadonlySet<string> = new Set([
  'cells',
  'ranges',
  'merges',
  'dv',
  'cf',
  'props',
  'names',
]);

const isRange = (value: unknown): value is RangeRef =>
  value !== null &&
  typeof value === 'object' &&
  typeof (value as { kind?: unknown }).kind === 'string';

const sameIds = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

function workbookTypes(doc: Y.Doc, root: string): WorkbookTypes {
  const types = {} as WorkbookTypes;
  for (const name of WORKBOOK_MAPS) {
    types[name] = doc.getMap(workbookTypeName(root, name));
  }
  types.tabOrder = doc.getArray(workbookTypeName(root, 'tabOrder'));
  return types;
}

export function readStoreFormat(doc: Y.Doc, root: string): number {
  const name = workbookTypeName(root, 'meta');
  if (!doc.share.has(name)) return 1;
  const format = doc.getMap(name).get(FORMAT_KEY);
  return typeof format === 'number' ? format : 1;
}

const SEED_NAME_KEY = tabPropKey(SEED_TAB_ID, 'name');

/** Writes a new v2 sheet: the format key and its first tabs, as one transaction. */
const CONTENT_MAPS: readonly TabMapName[] = TAB_MAPS.filter(
  (name) =>
    name !== 'results' && name !== 'deletedRows' && name !== 'deletedCols',
);

/**
 * Whether a v2 sheet holds anything a user put there: a second tab, or any
 * entry on its tab other than results and deleted marks. Creates no types.
 */
export function storeHasContent(doc: Y.Doc, root: string): boolean {
  const orderName = workbookTypeName(root, 'tabOrder');
  if (!doc.share.has(orderName)) return false;
  const deletedName = workbookTypeName(root, 'deletedTabs');
  const deleted = doc.share.has(deletedName) ? doc.getMap(deletedName) : null;
  const tabs = new Set(
    doc
      .getArray<string>(orderName)
      .toArray()
      .filter((tab) => !deleted?.has(tab)),
  );
  if (tabs.size > 1) return true;
  for (const tab of tabs)
    for (const name of CONTENT_MAPS) {
      const typeName = tabTypeName(tab, name);
      if (doc.share.has(typeName) && !doc.getMap(typeName).keys().next().done)
        return true;
    }
  return false;
}

export function initSheet(
  doc: Y.Doc,
  root: string,
  tabs: Array<{ id: TabId; name?: string; rows: string[]; cols: string[] }>,
  options: {
    /** Other devices seeding this sheet use the same tab, row and column IDs. */
    sharedIds?: boolean;
  } = {},
): void {
  const v1HasSheets = doc.share.has(root) && doc.getArray(root).length > 0;
  if (v1HasSheets || readStoreFormat(doc, root) !== 1) {
    throw new Error('sheet-store: the sheet already has content');
  }
  const wb = workbookTypes(doc, root);
  doc.transact(() => {
    const firstClock = Y.getState(doc.store, doc.clientID);
    wb.meta.set(FORMAT_KEY, STORE_FORMAT);
    for (const tab of tabs) {
      if (!isValidTabId(tab.id))
        throw new Error(`sheet-store: bad tab ID ${tab.id}`);
      if (tab.name !== undefined)
        wb.tabs.set(tabPropKey(tab.id, 'name'), tab.name);
      wb.tabOrder.push([tab.id]);
      doc.getArray<string>(tabTypeName(tab.id, 'rows')).push(tab.rows);
      doc.getArray<string>(tabTypeName(tab.id, 'cols')).push(tab.cols);
    }
    if (options.sharedIds) {
      wb.meta.set(seededByKey(doc.clientID), [
        firstClock,
        Y.getState(doc.store, doc.clientID),
      ]);
    }
  }, STORE_ORIGINS.init);
}

export function createSheetStore(
  doc: Y.Doc,
  root: string,
  options: SheetStoreOptions,
): SheetStore {
  const format = readStoreFormat(doc, root);
  if (format !== STORE_FORMAT) {
    throw new Error(`sheet-store: format ${format} is not ${STORE_FORMAT}`);
  }
  return new Store(doc, root, options);
}

/**
 * Runs the order clean-up on every tab of a v2 sheet now. For a doc about to be
 * copied under a new history: clean-up places rows by the migration records,
 * which such a copy does not keep.
 */
export function settleOrders(doc: Y.Doc, root: string): void {
  const store = new Store(doc, root, { getFingerprint: () => '' });
  store.settle();
  store.destroy();
}

class Store implements SheetStore {
  private wb: WorkbookTypes;
  private tabs = new Map<TabId, TabState>();
  private tabOrder: VisibleOrder;
  private emittedTabOrder: string[];
  private names = new Map<unknown, string>();
  private listeners = new Set<(batch: ChangeBatch) => void>();
  private undoManager: Y.UndoManager;
  private pendingMeta: StepMeta | null = null;
  private replaying: 'undo' | 'redo' | null = null;
  private warnings: StoreWarning[] = [];
  /** Set while the commands being applied delete or sort rows or columns. */
  private restructuring = false;
  private rangeEnds = new RangeEndIndex();
  private ordersToEmit = new Set<TabState>();
  /** Order arrays shown with strays placed, which the doc does not have yet: see `shownOrder`. */
  private unplaced = new Set<Y.Array<string>>();
  /** Deleted marks already compacted in this session, so later compactions skip them. */
  private compacted = new Set<string>();
  private now: () => number;

  constructor(
    private doc: Y.Doc,
    private root: string,
    private options: SheetStoreOptions,
  ) {
    this.now = options.now ?? Date.now;
    this.wb = workbookTypes(doc, root);
    for (const name of WORKBOOK_MAPS)
      this.names.set(this.wb[name], workbookTypeName(root, name));
    this.names.set(this.wb.tabOrder, workbookTypeName(root, 'tabOrder'));
    this.tabOrder = visibleOrder(this.wb.tabOrder, this.wb.deletedTabs);
    this.emittedTabOrder = this.tabOrder.ids;
    this.undoManager = new Y.UndoManager(
      [
        this.wb.tabs,
        this.wb.tabOrder,
        this.wb.deletedTabs,
        this.wb.names,
        this.wb.commentAnchors,
        this.wb.removed,
      ],
      { trackedOrigins: new Set([STORE_ORIGINS.local]), captureTimeout: 0 },
    );
    this.undoManager.on(
      'stack-item-added',
      (event: { stackItem: { meta: Map<string, unknown> } }) => {
        const meta = this.replaying ? this.replayedMeta() : this.pendingMeta;
        if (meta) event.stackItem.meta.set(STEP_META, meta);
      },
    );
    this.restoreTabsOnOpen();
    for (const id of this.tabOrder.ids) this.loadTab(id);
    this.dropRevivedOnOpen();
    this.placeSeedStrays();
    doc.on('afterTransaction', this.onAfterTransaction);
    this.repairNames();
  }

  get readOnly(): boolean {
    return !!this.options.readOnly;
  }

  async open(): Promise<WorkbookMeta> {
    return {
      format: readStoreFormat(this.doc, this.root),
      tabs: this.tabOrder.ids.map((id) => ({ id, props: this.tabProps(id) })),
      names: this.wb.names.toJSON(),
      commentAnchors: this.wb.commentAnchors.toJSON(),
      history: this.history(),
    };
  }

  async readTab(
    tab: TabId,
    onChunk: (chunk: TabChunk) => void,
    {
      firstRow = 0,
      chunkRows = 500,
    }: { firstRow?: number; chunkRows?: number } = {},
  ): Promise<void> {
    const state = this.knownState(tab);
    const byRow = this.cellsByRow(state, () => true);
    const rows = state.rowOrder.ids;
    const start = Math.min(Math.max(firstRow, 0), rows.length);
    const ordered = [...rows.slice(start), ...rows.slice(0, start)];
    const total = Math.max(1, Math.ceil(ordered.length / chunkRows));
    for (let i = 0; i < total; i += 1) {
      const cells: ChunkCell[] = [];
      for (const row of ordered.slice(i * chunkRows, (i + 1) * chunkRows)) {
        byRow.get(row)?.forEach((cell) => cells.push(cell));
      }
      const chunk: TabChunk = {
        tab,
        first: i === 0,
        last: i === total - 1,
        cells,
      };
      if (i === 0) {
        chunk.rows = state.rowOrder.ids;
        chunk.cols = state.colOrder.ids;
        chunk.rowProps = state.maps.rowProps.toJSON();
        chunk.colProps = state.maps.colProps.toJSON();
        chunk.ranges = state.maps.ranges.toJSON() as Record<string, RangeEntry>;
        chunk.merges = state.maps.merges.toJSON() as Record<string, MergeEntry>;
        chunk.dv = state.maps.dv.toJSON() as Record<string, RuleEntry>;
        chunk.cf = state.maps.cf.toJSON() as Record<string, RuleEntry>;
        chunk.entries = state.maps.entries.toJSON();
        chunk.props = state.maps.props.toJSON();
      }
      onChunk(chunk);
    }
  }

  async readCells(tab: TabId, axis: Axis, ids: string[]): Promise<ChunkCell[]> {
    const state = this.knownState(tab);
    const wanted = new Set(ids);
    const byRow = this.cellsByRow(state, (row, col) =>
      wanted.has(axis === 'rows' ? row : col),
    );
    return state.rowOrder.ids.flatMap((row) => [
      ...(byRow.get(row)?.values() ?? []),
    ]);
  }

  async snapshot(): Promise<Snapshot> {
    return {
      update: Y.encodeStateAsUpdate(this.doc),
      stateVector: Y.encodeStateVector(this.doc),
      fingerprint: this.options.getFingerprint(),
    };
  }

  apply(commands: Command[], meta?: StepMeta): void {
    if (this.options.readOnly) {
      this.emit(
        this.emptyBatch('local', [{ code: 'read-only', detail: 'apply' }]),
      );
      return;
    }
    this.pendingMeta = meta ?? null;
    this.restructuring = commands.some(
      ({ op }) => op === 'delete' || op === 'sort',
    );
    try {
      this.placeUnplaced();
      this.doc.transact(() => {
        for (const command of commands) this.run(command);
      }, STORE_ORIGINS.local);
    } finally {
      this.pendingMeta = null;
      this.restructuring = false;
    }
  }

  writeAnchors(anchors: Record<string, Json | null>): void {
    if (this.options.readOnly) {
      this.emit(
        this.emptyBatch('anchors', [{ code: 'read-only', detail: 'anchors' }]),
      );
      return;
    }
    this.doc.transact(() => {
      for (const [id, value] of Object.entries(anchors))
        if (isValidAxisId(id)) this.setValue(this.wb.commentAnchors, id, value);
    }, STORE_ORIGINS.anchors);
  }

  writeEntries(tab: TabId, entries: Record<string, Json | null>): void {
    if (this.options.readOnly) {
      this.emit(
        this.emptyBatch('entries', [{ code: 'read-only', detail: 'entries' }]),
      );
      return;
    }
    const state = this.tabs.get(tab);
    if (!state) return;
    this.doc.transact(() => {
      for (const [id, value] of Object.entries(entries))
        if (isValidAxisId(id)) this.setValue(state.maps.entries, id, value);
    }, STORE_ORIGINS.entries);
  }

  writeResults(
    tab: TabId,
    results: Array<CellRef & { result: CellResult | null }>,
    { exactText = false }: { exactText?: boolean } = {},
  ): void {
    if (this.options.readOnly) return;
    const state = this.tabs.get(tab);
    if (!state) return;
    this.doc.transact(() => {
      for (const { row, col, result } of results) {
        const key = cellKey(row, col);
        const stored = state.maps.results.get(key) as CellResult | undefined;
        if (result === null) {
          if (stored !== undefined) state.maps.results.delete(key);
        } else if (!resultsEqual(stored, result, exactText)) {
          state.maps.results.set(key, withoutUndefined(result));
        }
      }
    }, STORE_ORIGINS.results);
  }

  deletedTabIds(): TabId[] {
    return [...this.wb.deletedTabs.keys()];
  }

  undo(): void {
    this.replay('undo');
  }

  redo(): void {
    this.replay('redo');
  }

  /** See `settleOrders`. */
  settle(): void {
    this.doc.transact(
      () => this.cleanOrders(this.tabs.values()),
      STORE_ORIGINS.cleanup,
    );
  }

  compact({ graceMs = DAY_MS }: { graceMs?: number } = {}): void {
    if (this.options.readOnly) return;
    const cutoff = this.now() - graceMs;
    const expired = (map: Y.Map<unknown>, scope: string) => {
      const ids = new Set<string>();
      map.forEach((mark, id) => {
        const key = `${scope}|${id}`;
        if (
          !this.compacted.has(key) &&
          ((mark as DeletedMark)?.at ?? 0) <= cutoff
        ) {
          ids.add(id);
          this.compacted.add(key);
        }
      });
      return ids;
    };
    this.doc.transact(() => {
      for (const tab of expired(this.wb.deletedTabs, '')) {
        const state = this.loadTab(tab);
        for (const name of TAB_MAPS) {
          if (name === 'deletedRows' || name === 'deletedCols') continue;
          const map = state.maps[name];
          for (const key of [...map.keys()]) map.delete(key);
        }
        state.rows.delete(0, state.rows.length);
        state.cols.delete(0, state.cols.length);
        for (const key of [...this.wb.tabs.keys()]) {
          if (key.startsWith(`${tab}:`)) this.wb.tabs.delete(key);
        }
      }
      for (const [tab, state] of this.tabs) {
        if (this.wb.deletedTabs.has(tab)) continue;
        const goneRows = expired(state.maps.deletedRows, `${tab}|rows`);
        const goneCols = expired(state.maps.deletedCols, `${tab}|cols`);
        if (goneRows.size === 0 && goneCols.size === 0) continue;
        for (const name of ['cells', 'results', 'format', 'links'] as const) {
          const map = state.maps[name];
          for (const key of [...map.keys()]) {
            const [row, col] = key.split(':');
            if (goneRows.has(row) || goneCols.has(col)) map.delete(key);
          }
        }
        const props = [
          [state.maps.rowProps, goneRows],
          [state.maps.colProps, goneCols],
        ] as const;
        for (const [map, gone] of props) {
          for (const key of [...map.keys()]) {
            if (gone.has(key.split(':')[0])) map.delete(key);
          }
        }
      }
      this.cleanOrders(this.tabs.values());
    }, STORE_ORIGINS.compaction);
  }

  onChange(listener: (batch: ChangeBatch) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    this.doc.off('afterTransaction', this.onAfterTransaction);
    this.undoManager.destroy();
    this.listeners.clear();
  }

  // Commands. Each runs inside the apply transaction.

  private run(command: Command) {
    switch (command.op) {
      case 'addTab':
        return this.addTab(command);
      case 'deleteTab':
        return this.deleteTab(command.tab);
      case 'moveTab':
        return this.moveTab(command.tab, command.after);
      case 'setTabProps': {
        if (!this.knownTab(command.tab)) return;
        for (const [prop, value] of Object.entries(command.props)) {
          this.setValue(this.wb.tabs, tabPropKey(command.tab, prop), value);
        }
        return;
      }
      case 'insert':
        return this.insert(
          command.tab,
          command.axis,
          command.after,
          command.ids,
        );
      case 'delete':
        return this.remove(command.tab, command.axis, command.ids);
      case 'move':
        return this.move(command.tab, command.axis, command.ids, command.after);
      case 'sort':
        return this.sort(command.tab, command.axis, command.orderedIds);
      case 'setCells': {
        const state = this.tabState(command.tab);
        if (!state) return;
        for (const { row, col, content } of command.cells) {
          if (!this.validCell(row, col)) continue;
          const key = cellKey(row, col);
          const next = content === null ? null : withoutUndefined(content);
          // Only a formula's content is rewritten by a delete.
          const stored = state.maps.cells.get(key) as CellContent | undefined;
          // A sort sends the formulas it rewrote as cell writes.
          const written =
            this.restructuring && stored?.fx && next?.fx
              ? { ...next, fx: { ...next.fx, moved: 1 as const } }
              : next;
          if (written === null && !stored?.fx)
            this.setValue(state.maps.cells, key, written);
          else
            this.setRemovable(
              command.tab,
              'cells',
              state.maps.cells,
              key,
              written,
            );
        }
        return;
      }
      case 'setFormat': {
        const state = this.tabState(command.tab);
        if (!state) return;
        const index = this.formatIndex(state);
        for (const { row, col, props } of command.cells) {
          if (!this.validCell(row, col)) continue;
          for (const [prop, value] of Object.entries(props)) {
            const key = formatKey(row, col, prop);
            this.setValue(state.maps.format, key, value);
            if (value === null) index.removeKey(key);
            else index.addKey(key);
          }
        }
        return;
      }
      case 'setRange':
        return this.setRange(
          command.tab,
          command.id,
          command.range,
          command.kind,
          command.props,
        );
      case 'deleteRange': {
        const state = this.tabState(command.tab);
        if (state)
          this.setRemovable(
            command.tab,
            'ranges',
            state.maps.ranges,
            command.id,
            null,
          );
        return;
      }
      case 'setLinks': {
        const state = this.tabState(command.tab);
        if (!state) return;
        for (const { row, col, link } of command.links) {
          if (this.validCell(row, col))
            this.setValue(state.maps.links, cellKey(row, col), link);
        }
        return;
      }
      case 'setAxisProps': {
        const state = this.tabState(command.tab);
        if (!state) return;
        const map =
          command.axis === 'rows' ? state.maps.rowProps : state.maps.colProps;
        for (const { id, prop, value } of command.props) {
          if (isValidAxisId(id))
            this.setValue(map, axisPropKey(id, prop), value);
        }
        return;
      }
      case 'setEntry': {
        const state = this.tabState(command.tab);
        if (state && isValidAxisId(command.id)) {
          const map = state.maps[command.type];
          if (command.type === 'entries')
            this.setValue(map, command.id, command.value);
          else
            this.setRemovable(
              command.tab,
              command.type,
              map,
              command.id,
              command.value,
            );
        }
        return;
      }
      case 'setTabValue': {
        const state = this.tabState(command.tab);
        if (!state) return;
        if (command.key === 'filterRange')
          this.setRemovable(
            command.tab,
            'props',
            state.maps.props,
            command.key,
            command.value,
          );
        else this.setValue(state.maps.props, command.key, command.value);
        return;
      }
      case 'setWorkbookEntry': {
        if (!isValidAxisId(command.id)) return;
        const map = this.wb[command.type];
        if (command.type === 'names')
          this.setRemovable(null, 'names', map, command.id, command.value);
        else this.setValue(map, command.id, command.value);
        return;
      }
    }
  }

  private addTab(command: Extract<Command, { op: 'addTab' }>) {
    const { tab } = command;
    if (
      !isValidTabId(tab) ||
      this.tabOrder.index.has(tab) ||
      this.wb.deletedTabs.has(tab)
    ) {
      this.warn('invalid-id', `tab ${tab}`);
      return;
    }
    if (![...command.rows, ...command.cols].every(isValidAxisId)) {
      this.warn('invalid-id', `axis IDs of tab ${tab}`);
      return;
    }
    const { position, anchorMissing } = insertPosition(
      this.wb.tabOrder,
      this.wb.deletedTabs,
      this.tabOrder,
      command.after,
    );
    if (anchorMissing) this.warn('unknown-anchor', `tab ${command.after}`);
    this.wb.tabs.set(tabPropKey(tab, 'name'), command.name);
    this.wb.tabOrder.insert(position, [tab]);
    this.tabOrder = visibleOrder(this.wb.tabOrder, this.wb.deletedTabs);
    const state = this.loadTab(tab);
    state.rows.push(command.rows);
    state.cols.push(command.cols);
    this.refreshOrder(state, 'rows');
    this.refreshOrder(state, 'cols');
  }

  private deleteTab(tab: TabId) {
    if (!this.knownTab(tab)) return;
    const removing = new Set([tab]);
    const mark: DeletedMark = {
      at: this.now(),
      prev: previousSurvivors(this.tabOrder, removing).get(tab) ?? null,
    };
    this.wb.deletedTabs.set(tab, mark);
    deleteRawPositions(
      this.wb.tabOrder,
      rawPositionsOf(this.wb.tabOrder, removing),
    );
    this.tabOrder = visibleOrder(this.wb.tabOrder, this.wb.deletedTabs);
  }

  private moveTab(tab: TabId, after: TabId | null) {
    if (!this.knownTab(tab) || after === tab) return;
    deleteRawPositions(
      this.wb.tabOrder,
      rawPositionsOf(this.wb.tabOrder, new Set([tab])),
    );
    const without = visibleOrder(this.wb.tabOrder, this.wb.deletedTabs);
    const { position, anchorMissing } = insertPosition(
      this.wb.tabOrder,
      this.wb.deletedTabs,
      without,
      after,
    );
    if (anchorMissing) this.warn('unknown-anchor', `tab ${after}`);
    this.wb.tabOrder.insert(position, [tab]);
    this.tabOrder = visibleOrder(this.wb.tabOrder, this.wb.deletedTabs);
  }

  private insert(tab: TabId, axis: Axis, after: string | null, ids: string[]) {
    const state = this.tabState(tab);
    if (!state || ids.length === 0) return;
    const raw = axis === 'rows' ? state.rows : state.cols;
    const order = this.order(state, axis);
    const deleted = this.deletedMarks(state, axis);
    const fresh = ids.every(
      (id) => isValidAxisId(id) && !order.index.has(id) && !deleted.has(id),
    );
    if (!fresh || new Set(ids).size !== ids.length) {
      this.warn('invalid-id', `insert into ${tab}`);
      return;
    }
    const { position, anchorMissing } = insertPosition(
      raw,
      deleted,
      order,
      after,
    );
    if (anchorMissing) this.warn('unknown-anchor', `${axis} ${after}`);
    raw.insert(position, ids);
    this.refreshOrder(state, axis);
  }

  private remove(tab: TabId, axis: Axis, ids: string[]) {
    const state = this.tabState(tab);
    if (!state) return;
    const before = this.order(state, axis);
    const removing = new Set(ids.filter((id) => before.index.has(id)));
    if (removing.size === 0) return;
    if (removing.size !== ids.length)
      this.warn('unknown-id', `delete from ${tab}`);
    const at = this.now();
    const survivors = previousSurvivors(before, removing);
    for (const id of removing) {
      const mark: DeletedMark = {
        at,
        prev: survivors.get(id) ?? null,
      };
      this.deletedMarks(state, axis).set(id, mark);
    }
    const raw = axis === 'rows' ? state.rows : state.cols;
    deleteRawPositions(raw, rawPositionsOf(raw, removing));
    this.refreshOrder(state, axis);
    const shrink: EndsUpdate = (a, b) => shrinkEnds(a, b, before, removing);
    this.updateTabRanges(state, axis, shrink);
    this.updateFormulas(tab, axis, removing, () => ({ ends: shrink }));
    this.updateNames(tab, axis, shrink);
  }

  /** Rewrites the formulas, on any tab, with a range ending on or a cell reference to one of `ids`; `pick` chooses the update for each formula cell. */
  private updateFormulas(
    tab: TabId,
    axis: Axis,
    ids: Iterable<string>,
    pick: (
      formulaTab: TabId,
      key: string,
    ) => {
      ends: EndsUpdate;
      cells?: boolean;
    },
  ) {
    for (const cell of this.rangeEnds.cellsEndingOn(tab, axis, ids)) {
      const cells = this.tabs.get(cell.tab)?.maps.cells;
      const content = cells?.get(cell.key) as CellContent | undefined;
      if (!cells || !content?.fx) continue;
      const { ends, cells: withCells } = pick(cell.tab, cell.key);
      const fx = updateFormula(
        content.fx,
        cell.tab,
        tab,
        axis,
        ends,
        withCells,
      );
      if (!fx) continue;
      const next = { ...content, fx: { ...fx, moved: 1 as const } };
      cells.set(cell.key, next);
      this.rangeEnds.set(cell.tab, cell.key, next);
    }
  }

  private updateTabRanges(state: TabState, axis: Axis, update: EndsUpdate) {
    const updateOne = (range: RangeRef) => updateRange(range, axis, update);
    /** Undefined when no range changes; otherwise the ranges left. */
    const updateList = (ranges: RangeRef[]): RangeRef[] | undefined => {
      let changed = false;
      const out: RangeRef[] = [];
      for (const range of ranges) {
        const next = updateOne(range);
        if (next === undefined) out.push(range);
        else {
          changed = true;
          if (next) out.push(next);
        }
      }
      return changed ? out : undefined;
    };
    const filter = state.maps.props.get('filterRange');
    if (isRange(filter)) {
      const next = updateOne(filter);
      if (next === null) state.maps.props.delete('filterRange');
      else if (next) state.maps.props.set('filterRange', { ...next, moved: 1 });
    }
    state.maps.ranges.forEach((value, id) => {
      const entry = value as RangeEntry;
      const next = updateOne(entry.range);
      if (next === null) state.maps.ranges.delete(id);
      else if (next)
        state.maps.ranges.set(id, { ...entry, range: next, moved: 1 });
    });
    state.maps.merges.forEach((value, id) => {
      const entry = value as MergeEntry;
      const next = updateOne(entry.range);
      if (next === null) state.maps.merges.delete(id);
      else if (next)
        state.maps.merges.set(id, { ...entry, range: next, moved: 1 });
    });
    for (const name of ['dv', 'cf'] as const) {
      const map = state.maps[name];
      map.forEach((value, id) => {
        const entry = value as RuleEntry;
        const ranges = updateList(entry.ranges);
        const rule = entry.rule as JsonObject | null;
        const condition =
          name === 'cf' &&
          rule !== null &&
          typeof rule === 'object' &&
          Array.isArray(rule.conditionRange)
            ? updateList(rule.conditionRange.filter(isRange))
            : undefined;
        if (!ranges && !condition) return;
        if (ranges?.length === 0) {
          map.delete(id);
          return;
        }
        const next: RuleEntry = {
          ...entry,
          ranges: ranges ?? entry.ranges,
          moved: 1,
        };
        if (condition) next.rule = { ...rule, conditionRange: condition };
        map.set(id, next);
      });
    }
  }

  /** Rewrites the defined names whose reference is on `tab`; `cells` updates single-cell references too. */
  private updateNames(
    tab: TabId,
    axis: Axis,
    update: EndsUpdate,
    cells = false,
  ) {
    this.wb.names.forEach((value, id) => {
      const entry = value as { ref?: RefToken } | null;
      const ref = entry?.ref;
      if (!ref || typeof ref !== 'object' || !('tab' in ref) || ref.tab !== tab)
        return;
      const fx = updateFormula(
        { s: [0], refs: [ref] },
        tab,
        tab,
        axis,
        update,
        cells,
      );
      if (fx) this.wb.names.set(id, { ...entry, ref: fx.refs[0], moved: 1 });
    });
  }

  private move(tab: TabId, axis: Axis, ids: string[], after: string | null) {
    const state = this.tabState(tab);
    if (!state || ids.length === 0) return;
    const before = this.order(state, axis);
    const moving = new Set(ids);
    if (
      moving.size !== ids.length ||
      !ids.every((id) => before.index.has(id))
    ) {
      this.warn('unknown-id', `move in ${tab}`);
      return;
    }
    if (after !== null && moving.has(after)) {
      this.warn('unknown-anchor', `${axis} ${after} is moving`);
      return;
    }
    const raw = axis === 'rows' ? state.rows : state.cols;
    deleteRawPositions(raw, rawPositionsOf(raw, moving));
    const deleted = this.deletedMarks(state, axis);
    const without = visibleOrder(raw, deleted);
    const { position, anchorMissing } = insertPosition(
      raw,
      deleted,
      without,
      after,
    );
    if (anchorMissing) this.warn('unknown-anchor', `${axis} ${after}`);
    raw.insert(position, ids);
    this.refreshOrder(state, axis);
  }

  private sort(tab: TabId, axis: Axis, orderedIds: string[]) {
    const state = this.tabState(tab);
    if (!state) return;
    const order = this.order(state, axis);
    const run = runOf(order, orderedIds);
    if (!run) {
      this.warn('not-a-run', `sort in ${tab}`);
      return;
    }
    const raw = axis === 'rows' ? state.rows : state.cols;
    const first = rawPositionsOf(raw, new Set([order.ids[run[0]]]))[0];
    const last = rawPositionsOf(raw, new Set([order.ids[run[1]]]))[0];
    raw.delete(first, last - first + 1);
    raw.insert(first, orderedIds);
    this.refreshOrder(state, axis);
    const after = this.order(state, axis);
    const sorted = new Set(orderedIds);
    const keep: EndsUpdate = (a, b) => sortEnds(a, b, order, after, sorted);
    const positions: EndsUpdate = (a, b) =>
      keepPositions(a, b, order, after, sorted);
    this.updateTabRanges(state, axis, keep);
    this.updateFormulas(tab, axis, sorted, (formulaTab, key) => {
      const [row, col] = key.split(':');
      const inside =
        formulaTab === tab && sorted.has(axis === 'rows' ? row : col);
      return inside ? { ends: keep } : { ends: positions, cells: true };
    });
    this.updateNames(tab, axis, positions, true);
  }

  private setRange(
    tab: TabId,
    id: string,
    range: RangeRef,
    kind: RangeEntry['kind'],
    props: RangeEntry['props'],
  ) {
    const state = this.tabState(tab);
    if (!state || !isValidAxisId(id)) return;
    const span = rangeSpan(range, state.rowOrder, state.colOrder);
    if (!span) {
      this.warn('unknown-id', `range ${id}`);
      return;
    }
    const index = this.formatIndex(state);
    const seq = index.maxSeq + 1;
    index.noteSeq(seq);
    state.maps.ranges.set(id, { range, kind, props, seq });
    if (kind !== 'format') return;
    const propNames = new Set(Object.keys(props));
    const keys = span.r
      ? index.keysInRows(state.rowOrder.ids.slice(span.r[0], span.r[1] + 1))
      : span.c
        ? index.keysInCols(state.colOrder.ids.slice(span.c[0], span.c[1] + 1))
        : index.allKeys();
    for (const key of keys) {
      const [row, col, prop] = key.split(':');
      if (!propNames.has(prop)) continue;
      const r = state.rowOrder.index.get(row);
      const c = state.colOrder.index.get(col);
      if (r === undefined || c === undefined || !spanContains(span, r, c))
        continue;
      state.maps.format.delete(key);
      index.removeKey(key);
    }
  }

  // Helpers.

  private setValue(map: Y.Map<unknown>, key: string, value: unknown) {
    if (value === null || value === undefined) {
      if (map.has(key)) map.delete(key);
      return;
    }
    if (!sameJson(map.get(key), value)) map.set(key, value);
  }

  /**
   * `setValue` for an entry a delete or sort can rewrite. A removal is also
   * recorded, and writing the entry again forgets it.
   */
  private setRemovable(
    tab: TabId | null,
    name: TabMapName | WorkbookMapName,
    map: Y.Map<unknown>,
    key: string,
    value: unknown,
  ) {
    const mark = removedKey(tab, name, key);
    if (value === null || value === undefined) {
      if (map.has(key)) this.wb.removed.set(mark, 1);
    } else if (this.wb.removed.has(mark)) this.wb.removed.delete(mark);
    this.setValue(map, key, value);
  }

  /**
   * Whether the removed entry `mark` names is there again only because a
   * collaborator's delete or sort rewrote it at the same time. Any other
   * write of it, such as an edit, is kept.
   */
  private revived(mark: string): boolean {
    const [tab, name, key] = mark.split('|');
    const map = this.mapOf(tab, name);
    const value = map?.get(key) as
      | { moved?: 1; fx?: { moved?: 1 } }
      | undefined;
    return !!(name === 'cells' ? value?.fx?.moved : value?.moved);
  }

  private mapOf(tab: string, name: string): Y.Map<unknown> | undefined {
    return tab === ''
      ? this.wb[name as WorkbookMapName]
      : this.tabs.get(tab)?.maps[name as TabMapName];
  }

  private dropRevived(marks: Iterable<string>) {
    for (const mark of marks) {
      const [tab, name, key] = mark.split('|');
      this.mapOf(tab, name)?.delete(key);
    }
  }

  /** For docs that merged while no store was open, as `placeSeedStrays` is. */
  private dropRevivedOnOpen() {
    if (this.options.readOnly) return;
    const marks = [...this.wb.removed.keys()].filter((m) => this.revived(m));
    if (marks.length === 0) return;
    this.doc.transact(() => this.dropRevived(marks), STORE_ORIGINS.cleanup);
    for (const mark of marks) {
      const [tab, name, key] = mark.split('|');
      if (name === 'cells') this.rangeEnds.set(tab, key, undefined);
    }
  }

  private knownTab(tab: TabId): boolean {
    if (this.tabOrder.index.has(tab)) return true;
    this.warn('unknown-tab', tab);
    return false;
  }

  private tabState(tab: TabId): TabState | null {
    return this.knownTab(tab) ? this.loadTab(tab) : null;
  }

  private knownState(tab: TabId): TabState {
    const state = this.tabs.get(tab);
    if (!state) throw new Error(`sheet-store: unknown tab ${tab}`);
    return state;
  }

  /** Shown cells that `include` accepts, by row, then by column. */
  private cellsByRow(
    state: TabState,
    include: (row: string, col: string) => boolean,
  ): Map<string, Map<string, ChunkCell>> {
    const byRow = new Map<string, Map<string, ChunkCell>>();
    const cellAt = (key: string): ChunkCell | null => {
      const [row, col] = key.split(':');
      if (
        !state.rowOrder.index.has(row) ||
        !state.colOrder.index.has(col) ||
        !include(row, col)
      )
        return null;
      let cols = byRow.get(row);
      if (!cols) byRow.set(row, (cols = new Map()));
      let cell = cols.get(col);
      if (!cell) cols.set(col, (cell = { row, col }));
      return cell;
    };
    state.maps.cells.forEach((v, k) => {
      const cell = cellAt(k);
      if (cell) cell.content = v as CellContent;
    });
    state.maps.results.forEach((v, k) => {
      const cell = cellAt(k);
      if (cell) cell.result = v as CellResult;
    });
    state.maps.links.forEach((v, k) => {
      const cell = cellAt(k);
      if (cell) cell.link = v;
    });
    state.maps.format.forEach((v, k) => {
      const prop = k.split(':')[2];
      const cell = cellAt(k);
      if (cell && prop) (cell.format ??= {})[prop] = v;
    });
    return byRow;
  }

  private validCell(row: string, col: string): boolean {
    if (isValidAxisId(row) && isValidAxisId(col)) return true;
    this.warn('invalid-id', `${row}:${col}`);
    return false;
  }

  private warn(code: StoreWarning['code'], detail: string) {
    this.warnings.push({ code, detail });
  }

  private order(state: TabState, axis: Axis) {
    return axis === 'rows' ? state.rowOrder : state.colOrder;
  }

  private deletedMarks(state: TabState, axis: Axis) {
    return axis === 'rows' ? state.maps.deletedRows : state.maps.deletedCols;
  }

  private refreshOrder(state: TabState, axis: Axis) {
    const raw = axis === 'rows' ? state.rows : state.cols;
    if (axis === 'rows')
      state.rowOrder = this.shownOrder(state.rows, state.maps.deletedRows);
    else state.colOrder = this.shownOrder(state.cols, state.maps.deletedCols);
    const visible = this.order(state, axis);
    if (raw.length > visible.ids.length) {
      const seen = new Set<string>();
      raw.forEach((id) => {
        if (seen.has(id)) state.repeated[axis].add(id);
        seen.add(id);
      });
    }
    this.ordersToEmit.add(state);
  }

  /**
   * Puts back IDs that a remote change left with no copy and no deleted mark,
   * after the nearest ID before them that is still there. Concurrent
   * clean-ups on devices with different partial views can each delete the
   * copy the other keeps; only IDs seen repeated are restored, so undoing an
   * insert still removes the row.
   */
  private restoreLost(
    lost: Array<{
      state: TabState;
      axis: Axis;
      prev: VisibleOrder;
      ids: string[];
    }>,
  ) {
    for (const { state, axis, prev, ids } of lost)
      putBack(axis === 'rows' ? state.rows : state.cols, prev, ids);
  }

  /**
   * Tabs missing from the order that still hold rows and columns and have no
   * deleted mark: concurrent clean-ups of moved tabs can each delete the copy
   * the other keeps. Unlike `restoreLost` it needs no copy seen repeated, so
   * it also finds a tab lost while no store was open. Undoing a new tab
   * removes its rows and columns with it, so that tab stays gone.
   */
  private lostTabs(): TabId[] {
    const known = new Set([SEED_TAB_ID]);
    for (const key of this.wb.tabs.keys())
      known.add(key.slice(0, key.indexOf(':')));
    return [...known]
      .filter(
        (tab) =>
          !this.tabOrder.index.has(tab) &&
          !this.wb.deletedTabs.has(tab) &&
          TAB_ARRAYS.every((name) => {
            const full = tabTypeName(tab, name);
            // Not getArray alone: it would add the type to a doc without it.
            return (
              this.doc.share.has(full) && this.doc.getArray(full).length > 0
            );
          }),
      )
      .sort();
  }

  /** Puts lost tabs back before the store listens, as `placeSeedStrays` does. */
  private restoreTabsOnOpen() {
    if (this.options.readOnly) return;
    const lost = this.lostTabs();
    if (lost.length === 0) return;
    this.doc.transact(
      () => putBack(this.wb.tabOrder, this.tabOrder, lost),
      STORE_ORIGINS.cleanup,
    );
    this.tabOrder = visibleOrder(this.wb.tabOrder, this.wb.deletedTabs);
    this.emittedTabOrder = this.tabOrder.ids;
  }

  private formatIndex(state: TabState): FormatIndex {
    state.format ??= FormatIndex.build(state.maps.format, state.maps.ranges);
    return state.format;
  }

  private tabProps(tab: TabId): Record<string, unknown> {
    const props: Record<string, unknown> = {};
    const prefix = `${tab}:`;
    this.wb.tabs.forEach((value, key) => {
      if (key.startsWith(prefix)) props[key.slice(prefix.length)] = value;
    });
    if (tab === SEED_TAB_ID) props.name ??= SEED_TAB_NAME;
    return props;
  }

  private history() {
    return {
      undo: this.undoManager.undoStack.length,
      redo: this.undoManager.redoStack.length,
    };
  }

  private loadTab(tab: TabId): TabState {
    const existing = this.tabs.get(tab);
    if (existing) return existing;
    const maps = {} as Record<TabMapName, Y.Map<unknown>>;
    for (const name of TAB_MAPS) {
      const full = tabTypeName(tab, name);
      maps[name] = this.doc.getMap(full);
      this.names.set(maps[name], full);
    }
    const [rows, cols] = TAB_ARRAYS.map((name) => {
      const full = tabTypeName(tab, name);
      const array = this.doc.getArray<string>(full);
      this.names.set(array, full);
      return array;
    });
    const rowOrder = this.shownOrder(rows, maps.deletedRows);
    const colOrder = this.shownOrder(cols, maps.deletedCols);
    const state: TabState = {
      id: tab,
      maps,
      rows,
      cols,
      rowOrder,
      colOrder,
      emittedRows: rowOrder.ids,
      emittedCols: colOrder.ids,
      format: null,
      repeated: { rows: new Set(), cols: new Set() },
    };
    this.tabs.set(tab, state);
    maps.cells.forEach((content, key) =>
      this.rangeEnds.set(tab, key, content as CellContent),
    );
    this.undoManager.addToScope([
      rows,
      cols,
      ...TAB_MAPS.filter((name) => !UNDO_EXCLUDED.has(name)).map(
        (name) => maps[name],
      ),
    ]);
    return state;
  }

  /** Names of the changed types, read before loadTab replaces placeholder types. */
  private namesOf(tr: Y.Transaction): Array<[string, Set<string | null>]> {
    let reverse: Map<unknown, string> | null = null;
    const out: Array<[string, Set<string | null>]> = [];
    tr.changed.forEach((keys, type) => {
      let name = this.names.get(type);
      if (!name) {
        if (!reverse) {
          reverse = new Map();
          this.doc.share.forEach((shared, n) => reverse!.set(shared, n));
        }
        name = reverse.get(type);
      }
      if (name) out.push([name, keys]);
    });
    return out;
  }

  private replay(mode: 'undo' | 'redo') {
    const stack =
      mode === 'undo' ? this.undoManager.undoStack : this.undoManager.redoStack;
    if (stack.length === 0) return;
    this.replaying = mode;
    try {
      if (mode === 'undo') this.undoManager.undo();
      else this.undoManager.redo();
    } finally {
      this.replaying = null;
    }
  }

  /** Meta of the step being undone or redone. Yjs skips steps that change nothing, so this is the one it applies, not the top of the stack. */
  private replayedMeta(): StepMeta | null {
    const item = this.undoManager.currStackItem;
    return (item?.meta.get(STEP_META) as StepMeta | undefined) ?? null;
  }

  private originOf(tr: Y.Transaction): BatchOrigin {
    if (tr.origin === this.undoManager) return this.replaying ?? 'undo';
    for (const [name, origin] of Object.entries(STORE_ORIGINS)) {
      if (tr.origin === origin) return name as BatchOrigin;
    }
    return 'remote';
  }

  private emptyBatch(
    origin: BatchOrigin,
    warnings: StoreWarning[] = [],
  ): ChangeBatch {
    return {
      origin,
      maps: [],
      orders: [],
      tabsAdded: [],
      meta: null,
      warnings,
      history: this.history(),
    };
  }

  private onAfterTransaction = (tr: Y.Transaction) => {
    const origin = this.originOf(tr);
    const batch = this.emptyBatch(origin, this.warnings);
    this.warnings = [];
    batch.meta =
      origin === 'local'
        ? this.pendingMeta
        : origin === 'undo' || origin === 'redo'
          ? this.replayedMeta()
          : null;
    const tabsBefore = this.emittedTabOrder;
    let tabOrderChanged = false;
    const orderTouched = new Set<TabState>();
    const mergeTabs = new Set<TabState>();
    const mapChanges: Array<{
      tab: TabId | null;
      name: string;
      keys: Set<string | null>;
    }> = [];

    for (const [full, keys] of this.namesOf(tr)) {
      const parsed = parseTypeName(this.root, full);
      if (!parsed) continue;
      if (parsed.tab === null) {
        if (parsed.name === 'tabOrder' || parsed.name === 'deletedTabs')
          tabOrderChanged = true;
        if (parsed.name !== 'tabOrder')
          mapChanges.push({ tab: null, name: parsed.name, keys });
        continue;
      }
      const state = this.loadTab(parsed.tab);
      if (
        ['rows', 'cols', 'deletedRows', 'deletedCols'].includes(parsed.name)
      ) {
        orderTouched.add(state);
      }
      if (parsed.name === 'rows' || parsed.name === 'cols') continue;
      if (parsed.name === 'merges') mergeTabs.add(state);
      mapChanges.push({ tab: parsed.tab, name: parsed.name, keys });
    }

    if (tabOrderChanged) {
      const known = new Set(this.emittedTabOrder);
      this.tabOrder = visibleOrder(this.wb.tabOrder, this.wb.deletedTabs);
      for (const id of this.tabOrder.ids) {
        if (!known.has(id)) {
          batch.tabsAdded.push(id);
          this.loadTab(id);
        }
      }
      if (!sameIds(this.tabOrder.ids, this.emittedTabOrder)) {
        batch.orders.push({
          tab: null,
          type: 'tabOrder',
          order: this.tabOrder.ids,
          previous: this.emittedTabOrder,
        });
        this.emittedTabOrder = this.tabOrder.ids;
      }
    }

    for (const { tab, name, keys } of mapChanges) {
      const map =
        tab === null
          ? this.wb[name as WorkbookMapName]
          : this.tabs.get(tab)!.maps[name as TabMapName];
      if (!map) continue;
      const change: MapChange = {
        tab,
        type: name as MapChange['type'],
        set: {},
        deleted: [],
      };
      keys.forEach((key) => {
        if (key === null) return;
        if (map.has(key)) change.set[key] = map.get(key);
        // Undoing the first rename of a new sheet's first tab removes its
        // name; readers are told the name it has instead.
        else if (tab === null && name === 'tabs' && key === SEED_NAME_KEY)
          change.set[key] = SEED_TAB_NAME;
        else change.deleted.push(key);
      });
      if (tab !== null)
        this.noteMapChange(
          tab,
          this.tabs.get(tab)!,
          name as TabMapName,
          change,
        );
      batch.maps.push(change);
    }

    const before = new Map(
      [...orderTouched].map((state) => [
        state,
        { rows: state.rowOrder, cols: state.colOrder },
      ]),
    );
    for (const state of orderTouched) {
      this.refreshOrder(state, 'rows');
      this.refreshOrder(state, 'cols');
    }
    const lost: Array<{
      state: TabState;
      axis: Axis;
      prev: VisibleOrder;
      ids: string[];
    }> = [];
    if (origin === 'remote' && !this.options.readOnly) {
      for (const [state, prev] of before) {
        for (const axis of ['rows', 'cols'] as const) {
          const now = this.order(state, axis);
          const deleted = this.deletedMarks(state, axis);
          const ids = prev[axis].ids.filter(
            (id) =>
              !now.index.has(id) &&
              !deleted.has(id) &&
              state.repeated[axis].has(id),
          );
          if (ids.length > 0) lost.push({ state, axis, prev: prev[axis], ids });
        }
      }
    }
    const toEmit = [...this.ordersToEmit];
    this.ordersToEmit.clear();
    for (const state of toEmit) {
      const tab = state.id;
      for (const axis of ['rows', 'cols'] as const) {
        const live = this.order(state, axis).ids;
        const emitted = axis === 'rows' ? state.emittedRows : state.emittedCols;
        if (sameIds(live, emitted)) continue;
        const change: OrderChange = {
          tab,
          type: axis,
          order: live,
          previous: emitted,
        };
        batch.orders.push(change);
        if (axis === 'rows') state.emittedRows = live;
        else state.emittedCols = live;
      }
    }

    const empty =
      batch.maps.length === 0 &&
      batch.orders.length === 0 &&
      batch.tabsAdded.length === 0 &&
      batch.warnings.length === 0;
    if (!empty) this.emit(batch);

    if (
      !this.options.readOnly &&
      (origin === 'remote' || origin === 'undo' || origin === 'redo')
    ) {
      const namesTouched =
        tabOrderChanged ||
        mapChanges.some(
          ({ tab, name }) =>
            tab === null && (name === 'tabs' || name === 'names'),
        );
      const lostTabs = tabOrderChanged ? this.lostTabs() : [];
      const revived = new Set<string>();
      // An undo or redo that brings an entry back without lifting its removal
      // is replaying a write from before the removal arrived.
      const replayed = origin === 'undo' || origin === 'redo';
      const marksChanged = mapChanges.find(({ name }) => name === 'removed');
      for (const { tab, name, keys } of this.wb.removed.size
        ? mapChanges
        : []) {
        if (name !== 'removed' && !REWRITTEN.has(name)) continue;
        for (const key of keys) {
          if (key === null) continue;
          const mark =
            name === 'removed' ? key : removedKey(tab, name as TabMapName, key);
          if (!this.wb.removed.has(mark)) continue;
          const restored =
            replayed &&
            name !== 'removed' &&
            !marksChanged?.keys.has(mark) &&
            !!this.mapOf(tab ?? '', name)?.has(key);
          if (restored || this.revived(mark)) revived.add(mark);
        }
      }
      if (
        lost.length > 0 ||
        lostTabs.length > 0 ||
        revived.size > 0 ||
        this.needsCleanup(orderTouched, tabOrderChanged, mergeTabs)
      ) {
        const states = new Set([...orderTouched, ...mergeTabs]);
        this.doc.transact(() => {
          putBack(this.wb.tabOrder, orderFromIds(tabsBefore), lostTabs);
          this.restoreLost(lost);
          this.dropRevived(revived);
          this.cleanOrders(states);
        }, STORE_ORIGINS.cleanup);
      }
      if (namesTouched) this.repairNames();
    }
  };

  /** Keeps the in-memory indexes in step with every change, local or remote. */
  private noteMapChange(
    tab: TabId,
    state: TabState,
    name: TabMapName,
    change: MapChange,
  ) {
    if (name === 'cells') {
      for (const [key, content] of Object.entries(change.set))
        this.rangeEnds.set(tab, key, content as CellContent);
      for (const key of change.deleted) this.rangeEnds.set(tab, key, undefined);
      return;
    }
    if (!state.format) return;
    if (name === 'format') {
      for (const key of Object.keys(change.set)) state.format.addKey(key);
      for (const key of change.deleted) state.format.removeKey(key);
    } else if (name === 'ranges') {
      for (const value of Object.values(change.set))
        state.format.noteSeq((value as RangeEntry)?.seq);
    }
  }

  private needsCleanup(
    orderTouched: Set<TabState>,
    tabOrderChanged: boolean,
    mergeTabs: Set<TabState>,
  ) {
    if (
      tabOrderChanged &&
      hiddenRawPositions(this.wb.tabOrder, this.wb.deletedTabs).length > 0
    )
      return true;
    if (mergeTabs.size > 0) return true;
    for (const state of orderTouched) {
      if (hiddenRawPositions(state.rows, state.maps.deletedRows).length > 0)
        return true;
      if (hiddenRawPositions(state.cols, state.maps.deletedCols).length > 0)
        return true;
    }
    return false;
  }

  /** Renames or removes what two devices added under one name. */
  private repairNames() {
    if (this.options.readOnly) return;
    const tabs = tabRenames(
      this.tabOrder.ids
        .map((id) => ({
          id,
          name: String(this.tabProps(id).name ?? ''),
        }))
        .filter((tab) => tab.name !== ''),
    );
    const names = nameRepairs([...this.wb.names.entries()]);
    if (tabs.length === 0 && names.length === 0) return;
    this.doc.transact(() => {
      for (const { id, name } of tabs)
        this.wb.tabs.set(tabPropKey(id as TabId, 'name'), name);
      for (const [id, value] of names)
        this.setValue(this.wb.names, id, value as Json);
    }, STORE_ORIGINS.cleanup);
  }

  /**
   * Deletes repeated and deleted IDs from the order arrays, after moving the
   * rows inserted next to a repeated migrated copy to the copy that stays,
   * and of two overlapping merges the one with the higher ID. Clients that
   * have seen the same updates pick the same items. Clients with different
   * partial views can each keep a copy the other deletes, so a row moved on
   * three devices at once can lose every copy; `restoreLost` puts it back.
   */
  private cleanOrders(states: Iterable<TabState>) {
    const hiddenTabs = hiddenRawPositions(
      this.wb.tabOrder,
      this.wb.deletedTabs,
    );
    if (hiddenTabs.length > 0) deleteRawPositions(this.wb.tabOrder, hiddenTabs);
    for (const state of states) {
      for (const [raw, deleted] of [
        [state.rows, state.maps.deletedRows],
        [state.cols, state.maps.deletedCols],
      ] as const) {
        this.reanchor(raw);
        const hidden = hiddenRawPositions(raw, deleted);
        if (hidden.length > 0) deleteRawPositions(raw, hidden);
      }
      this.refreshOrder(state, 'rows');
      this.refreshOrder(state, 'cols');
      if (state.maps.merges.size > 0) this.dropOverlappingMerges(state);
    }
    this.tabOrder = visibleOrder(this.wb.tabOrder, this.wb.deletedTabs);
  }

  /**
   * Cleans the orders of a sheet that two devices seeded, when it holds rows
   * or columns inserted next to a copy readers skip. Docs that merged while no
   * store was open bring no remote change to start clean-up. Runs before the
   * store listens, so what it leaves is the first state anyone reads.
   */
  private placeSeedStrays() {
    if (this.options.readOnly) return;
    const seeds = [...this.wb.meta.keys()].filter(isSeedKey);
    if (seeds.length < 2) return;
    const seeded = (client: number, clock: number) =>
      writtenBySeed(this.wb.meta, client, clock);
    const stray = [...this.tabs.values()].filter((state) =>
      [state.rows, state.cols].some(
        (raw) => insertedNextToRepeats(raw, seeded).length > 0,
      ),
    );
    if (stray.length === 0) return;
    this.doc.transact(() => this.cleanOrders(stray), STORE_ORIGINS.cleanup);
    for (const state of stray) {
      state.emittedRows = state.rowOrder.ids;
      state.emittedCols = state.colOrder.ids;
    }
    this.ordersToEmit.clear();
  }

  /** Rows inserted next to a migrated or seeded copy that clean-up removes, and where they go. */
  private strays(raw: Y.Array<string>) {
    return insertedNextToRepeats(
      raw,
      (client, clock) =>
        writtenByMigration(this.wb.meta, client, clock) ||
        writtenBySeed(this.wb.meta, client, clock),
    );
  }

  /**
   * The order shown. A read-only store cannot run clean-up, so it works out
   * where clean-up would put the strays.
   */
  private shownOrder(
    raw: Y.Array<string>,
    deleted: Y.Map<unknown>,
  ): VisibleOrder {
    const order = visibleOrder(raw, deleted);
    if (!this.options.readOnly || raw.length === order.ids.length) return order;
    const moves = this.strays(raw);
    if (moves.length === 0) return order;
    this.unplaced.add(raw);
    return visibleOrder(reanchored(raw, moves), deleted);
  }

  /** A store that became writable cleans what it was only showing cleaned, so edits land where they appear. */
  private placeUnplaced() {
    if (this.unplaced.size === 0) return;
    const states = [...this.tabs.values()].filter(
      ({ rows, cols }) => this.unplaced.has(rows) || this.unplaced.has(cols),
    );
    this.unplaced.clear();
    this.doc.transact(() => this.cleanOrders(states), STORE_ORIGINS.cleanup);
  }

  /** Moves rows inserted next to a migrated or seeded copy that clean-up is about to remove to the same side of the copy readers keep. */
  private reanchor(raw: Y.Array<string>) {
    for (const { anchor, before, ids } of this.strays(raw)) {
      deleteRawPositions(raw, rawPositionsOf(raw, new Set(ids)));
      raw.insert(firstRawPosition(raw, anchor) + (before ? 0 : 1), ids);
    }
  }

  private dropOverlappingMerges(state: TabState) {
    const merges = [...state.maps.merges.entries()]
      .map(([id, value]) => ({
        id,
        span: rangeSpan(
          (value as MergeEntry).range,
          state.rowOrder,
          state.colOrder,
        ),
      }))
      .filter(
        (m): m is { id: string; span: NonNullable<typeof m.span> } =>
          m.span !== null,
      )
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const kept: typeof merges = [];
    for (const merge of merges) {
      if (kept.some((k) => spansOverlap(k.span, merge.span)))
        state.maps.merges.delete(merge.id);
      else kept.push(merge);
    }
  }

  private emit(batch: ChangeBatch) {
    for (const listener of this.listeners) {
      try {
        listener(batch);
      } catch (error) {
        console.error('sheet-store: change listener failed', error);
      }
    }
  }
}
