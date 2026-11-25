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
} from './layout';
import {
  deleteRawPositions,
  deletedGap,
  nextSurvivor,
  firstRawPosition,
  hiddenRawPositions,
  insertedNextToRepeats,
  insertPosition,
  previousSurvivor,
  rawPositionsOf,
  runOf,
  visibleOrder,
  type VisibleOrder,
} from './order';
import { STORE_ORIGINS } from './origins';
import {
  deletedEnds,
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
  AxisPoint,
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
  writeResults(
    tab: TabId,
    results: Array<CellRef & { result: CellResult | null }>,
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

type RangeHolder = 'ranges' | 'merges' | 'dv' | 'cf' | 'props';
const RANGE_HOLDERS: ReadonlySet<string> = new Set<RangeHolder>([
  'ranges',
  'merges',
  'dv',
  'cf',
  'props',
]);

/** Entry IDs to visit in each map that holds ranges; `props` visits the filter when it lists `filterRange`. */
type EntryKeys = Map<RangeHolder, Set<string>>;

/** Where a batch may have left a range end on a deleted row or column: whole tabs whose deleted marks changed, entries it wrote, and names it wrote. */
type EndScope = { tabs: Map<TabState, EntryKeys | 'all'>; names: Set<string> };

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
      const typeName = tabTypeName(root, tab, name);
      if (doc.share.has(typeName) && !doc.getMap(typeName).keys().next().done)
        return true;
    }
  return false;
}

export function initSheet(
  doc: Y.Doc,
  root: string,
  tabs: Array<{ id: TabId; name: string; rows: string[]; cols: string[] }>,
): void {
  const v1HasSheets = doc.share.has(root) && doc.getArray(root).length > 0;
  if (v1HasSheets || readStoreFormat(doc, root) !== 1) {
    throw new Error('sheet-store: the sheet already has content');
  }
  const wb = workbookTypes(doc, root);
  doc.transact(() => {
    wb.meta.set(FORMAT_KEY, STORE_FORMAT);
    for (const tab of tabs) {
      if (!isValidTabId(tab.id))
        throw new Error(`sheet-store: bad tab ID ${tab.id}`);
      wb.tabs.set(tabPropKey(tab.id, 'name'), tab.name);
      wb.tabOrder.push([tab.id]);
      doc.getArray<string>(tabTypeName(root, tab.id, 'rows')).push(tab.rows);
      doc.getArray<string>(tabTypeName(root, tab.id, 'cols')).push(tab.cols);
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
  private rangeEnds = new RangeEndIndex();
  private ordersToEmit = new Set<TabState>();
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
    for (const id of this.tabOrder.ids) this.loadTab(id);
    doc.on('afterTransaction', this.onAfterTransaction);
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
    try {
      this.doc.transact(() => {
        for (const command of commands) this.run(command);
      }, STORE_ORIGINS.local);
    } finally {
      this.pendingMeta = null;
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
        } else if (!resultsEqual(stored, result)) {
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
          this.setValue(
            state.maps.cells,
            cellKey(row, col),
            content === null ? null : withoutUndefined(content),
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
        if (state) this.setValue(state.maps.ranges, command.id, null);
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
          this.setValue(state.maps[command.type], command.id, command.value);
        }
        return;
      }
      case 'setTabValue': {
        const state = this.tabState(command.tab);
        if (state) this.setValue(state.maps.props, command.key, command.value);
        return;
      }
      case 'setWorkbookEntry':
        if (isValidAxisId(command.id))
          this.setValue(this.wb[command.type], command.id, command.value);
        return;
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
      prev: previousSurvivor(this.tabOrder, tab, removing),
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
    for (const id of removing) {
      const mark: DeletedMark = {
        at,
        prev: previousSurvivor(before, id, removing),
        next: nextSurvivor(before, id, removing),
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
      const next = { ...content, fx };
      cells.set(cell.key, next);
      this.rangeEnds.set(cell.tab, cell.key, next);
    }
  }

  /** Rewrites the tab's ranges, merges, rules and filter with `update`: all of them, or only the entries `keys` lists. */
  private updateTabRanges(
    state: TabState,
    axis: Axis,
    update: EndsUpdate,
    keys?: EntryKeys,
  ) {
    const visit = (
      name: RangeHolder,
      each: (value: unknown, id: string) => void,
    ) => {
      const map = state.maps[name];
      if (!keys) map.forEach(each);
      else
        for (const id of keys.get(name) ?? [])
          if (map.has(id)) each(map.get(id), id);
    };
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
    if (isRange(filter) && (!keys || keys.get('props')?.has('filterRange'))) {
      const next = updateOne(filter);
      if (next === null) state.maps.props.delete('filterRange');
      else if (next) state.maps.props.set('filterRange', next);
    }
    visit('ranges', (value, id) => {
      const entry = value as RangeEntry;
      const next = updateOne(entry.range);
      if (next === null) state.maps.ranges.delete(id);
      else if (next) state.maps.ranges.set(id, { ...entry, range: next });
    });
    visit('merges', (value, id) => {
      const entry = value as MergeEntry;
      const next = updateOne(entry.range);
      if (next === null) state.maps.merges.delete(id);
      else if (next) state.maps.merges.set(id, { ...entry, range: next });
    });
    for (const name of ['dv', 'cf'] as const) {
      const map = state.maps[name];
      visit(name, (value, id) => {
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
        const next: RuleEntry = { ...entry, ranges: ranges ?? entry.ranges };
        if (condition) next.rule = { ...rule, conditionRange: condition };
        map.set(id, next);
      });
    }
  }

  /** Rewrites the defined names, or the ones `ids` lists, whose reference is on `tab`; `cells` updates single-cell references too. */
  private updateNames(
    tab: TabId,
    axis: Axis,
    update: EndsUpdate,
    cells = false,
    ids?: Iterable<string>,
  ) {
    const each = (value: unknown, id: string) => {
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
      if (fx) this.wb.names.set(id, { ...entry, ref: fx.refs[0] });
    };
    if (!ids) this.wb.names.forEach(each);
    else
      for (const id of ids)
        if (this.wb.names.has(id)) each(this.wb.names.get(id), id);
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
      state.rowOrder = visibleOrder(state.rows, state.maps.deletedRows);
    else state.colOrder = visibleOrder(state.cols, state.maps.deletedCols);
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
    for (const { state, axis, prev, ids } of lost) {
      const raw = axis === 'rows' ? state.rows : state.cols;
      const present = new Set(raw.toArray());
      for (const id of ids) {
        let at = 0;
        for (let j = (prev.index.get(id) ?? 0) - 1; j >= 0; j -= 1) {
          if (present.has(prev.ids[j])) {
            at = firstRawPosition(raw, prev.ids[j]) + 1;
            break;
          }
        }
        raw.insert(at, [id]);
        present.add(id);
      }
    }
  }

  private endScope(
    changes: Array<{
      tab: TabId | null;
      name: string;
      keys: Set<string | null>;
    }>,
  ): EndScope {
    const scope: EndScope = { tabs: new Map(), names: new Set() };
    for (const { tab, name, keys } of changes) {
      const ids = [...keys].filter((key): key is string => key !== null);
      if (tab === null) {
        if (name === 'names') ids.forEach((id) => scope.names.add(id));
        continue;
      }
      const state = this.tabs.get(tab);
      if (!state || this.wb.deletedTabs.has(tab)) continue;
      if (name === 'deletedRows' || name === 'deletedCols') {
        scope.tabs.set(state, 'all');
        continue;
      }
      if (!RANGE_HOLDERS.has(name)) continue;
      let entries = scope.tabs.get(state);
      if (entries === 'all') continue;
      if (!entries) scope.tabs.set(state, (entries = new Map()));
      const holder = name as RangeHolder;
      const set = entries.get(holder) ?? new Set<string>();
      ids.forEach((id) => set.add(id));
      entries.set(holder, set);
    }
    return scope;
  }

  /**
   * Moves each range end in `scope` that names a deleted row or column inward
   * to the nearest one shown, as a delete does to the ranges it sees. This
   * repairs ranges written at the same time as a delete; every client works it
   * out from the doc alone, so two that repair one entry write the same value.
   * With `dry`, writes nothing and says whether any end would move.
   */
  private repairDeletedEnds(scope: EndScope, dry: boolean): boolean {
    let moves = false;
    const updates = new Map<TabState, Partial<Record<Axis, EndsUpdate>>>();
    const updateFor = (state: TabState, axis: Axis): EndsUpdate | null => {
      const deleted = this.deletedMarks(state, axis);
      if (deleted.size === 0) return null;
      const known = updates.get(state) ?? {};
      updates.set(state, known);
      if (known[axis]) return known[axis];
      const raw = axis === 'rows' ? state.rows : state.cols;
      const named = (p: AxisPoint) => typeof p === 'string' && deleted.has(p);
      let repair: EndsUpdate | null = null;
      return (known[axis] = (a, b) => {
        if (!named(a) && !named(b)) return undefined;
        if (!repair) {
          const order = visibleOrder(raw, deleted);
          const gap = (id: string) => deletedGap(id, deleted, order);
          repair = (x, y) => deletedEnds(x, y, order, gap);
        }
        const next = repair(a, b);
        if (next !== undefined) moves = true;
        return dry ? undefined : next;
      });
    };
    const wholeTabs = new Set<TabId>();
    for (const [state, keys] of scope.tabs) {
      if (keys === 'all') wholeTabs.add(state.id);
      for (const axis of ['rows', 'cols'] as const) {
        const update = updateFor(state, axis);
        if (!update) continue;
        this.updateTabRanges(
          state,
          axis,
          update,
          keys === 'all' ? undefined : keys,
        );
        if (keys === 'all') this.updateNames(state.id, axis, update);
      }
    }
    for (const id of scope.names) {
      const tab = (this.wb.names.get(id) as { ref?: { tab?: unknown } } | null)
        ?.ref?.tab;
      if (typeof tab !== 'string' || wholeTabs.has(tab)) continue;
      const state = this.tabs.get(tab);
      if (!state || this.wb.deletedTabs.has(tab)) continue;
      for (const axis of ['rows', 'cols'] as const) {
        const update = updateFor(state, axis);
        if (update) this.updateNames(tab, axis, update, false, [id]);
      }
    }
    return moves;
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
      const full = tabTypeName(this.root, tab, name);
      maps[name] = this.doc.getMap(full);
      this.names.set(maps[name], full);
    }
    const [rows, cols] = TAB_ARRAYS.map((name) => {
      const full = tabTypeName(this.root, tab, name);
      const array = this.doc.getArray<string>(full);
      this.names.set(array, full);
      return array;
    });
    const rowOrder = visibleOrder(rows, maps.deletedRows);
    const colOrder = visibleOrder(cols, maps.deletedCols);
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
      const scope = this.endScope(mapChanges);
      const repair = this.repairDeletedEnds(scope, true);
      if (
        lost.length > 0 ||
        repair ||
        this.needsCleanup(orderTouched, tabOrderChanged, mergeTabs)
      ) {
        const states = new Set([...orderTouched, ...mergeTabs]);
        this.doc.transact(() => {
          this.restoreLost(lost);
          if (repair) this.repairDeletedEnds(scope, false);
          this.cleanOrders(states);
        }, STORE_ORIGINS.cleanup);
      }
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

  /** Moves rows inserted next to a migrated copy that clean-up is about to remove to the same side of the copy readers keep. */
  private reanchor(raw: Y.Array<string>) {
    const migrated = (client: number, clock: number) =>
      writtenByMigration(this.wb.meta, client, clock);
    for (const { anchor, before, ids } of insertedNextToRepeats(
      raw,
      migrated,
    )) {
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
