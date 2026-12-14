export type TabId = string;
export type RowId = string;
export type ColId = string;
export type Axis = 'rows' | 'cols';

export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };

export type JsonObject = { [key: string]: Json };

export type CellRef = { row: RowId; col: ColId };

/** An ID, or a 0-based position past the last row or column. */
export type AxisPoint = string | number;

export type RangeRef =
  | { kind: 'cells'; r1: RowId; r2: RowId; c1: ColId; c2: ColId }
  | { kind: 'rows'; r1: RowId; r2: RowId }
  | { kind: 'cols'; c1: ColId; c2: ColId }
  | { kind: 'all' };

export type RefToken =
  | { t: 'cell'; tab?: TabId; r: AxisPoint; c: AxisPoint; ar?: 1; ac?: 1 }
  | {
      t: 'range';
      tab?: TabId;
      r1: AxisPoint;
      c1: AxisPoint;
      r2: AxisPoint;
      c2: AxisPoint;
      ar1?: 1;
      ac1?: 1;
      ar2?: 1;
      ac2?: 1;
    }
  | { t: 'rows'; tab?: TabId; r1: AxisPoint; r2: AxisPoint; ar1?: 1; ar2?: 1 }
  | { t: 'cols'; tab?: TabId; c1: AxisPoint; c2: AxisPoint; ac1?: 1; ac2?: 1 }
  | { t: 'ref-error' };

/** Formula text split into literal segments and indexes into `refs`. */
export type StoredFormula = {
  s: Array<string | number>;
  refs: RefToken[];
  /** See `Moved`. */
  moved?: 1;
};

/**
 * Saved content of one cell. `f` is A1 text kept as typed when the formula
 * could not be stored as tokens; `fx` is the tokenized form. Other keys are
 * owned by the binding and stored as given.
 */
export type CellContent = {
  v?: string | number | boolean | null;
  m?: string | number;
  ct?: Json;
  f?: string;
  fx?: StoredFormula;
  [extra: string]: unknown;
};

export type CellResult = {
  v: string | number | boolean | null;
  m?: string | number;
};

/**
 * Set on an entry the store rewrote for a delete or sort: if the entry was
 * removed meanwhile, that rewrite does not bring it back.
 */
export type Moved = { moved?: 1 };

export type RangeEntry = Moved & {
  range: RangeRef;
  kind: 'format' | 'border';
  props: JsonObject;
  seq: number;
};

export type MergeEntry = Moved & { range: RangeRef };
export type RuleEntry = Moved & {
  ranges: RangeRef[];
  rule: Json;
  seq?: number;
};

export type DeletedMark = { at: number; prev: string | null };

export type TabMapName =
  | 'cells'
  | 'results'
  | 'format'
  | 'links'
  | 'rowProps'
  | 'colProps'
  | 'ranges'
  | 'merges'
  | 'dv'
  | 'cf'
  | 'entries'
  | 'props'
  | 'deletedRows'
  | 'deletedCols';

export type WorkbookMapName =
  | 'meta'
  | 'tabs'
  | 'deletedTabs'
  | 'names'
  | 'commentAnchors'
  | 'removed';

export type Command =
  | {
      op: 'addTab';
      tab: TabId;
      name: string;
      after: TabId | null;
      rows: RowId[];
      cols: ColId[];
    }
  | { op: 'deleteTab'; tab: TabId }
  | { op: 'moveTab'; tab: TabId; after: TabId | null }
  | { op: 'setTabProps'; tab: TabId; props: Record<string, Json> }
  | {
      op: 'insert';
      tab: TabId;
      axis: Axis;
      after: string | null;
      ids: string[];
    }
  | { op: 'delete'; tab: TabId; axis: Axis; ids: string[] }
  | { op: 'move'; tab: TabId; axis: Axis; ids: string[]; after: string | null }
  | { op: 'sort'; tab: TabId; axis: Axis; orderedIds: string[] }
  | {
      op: 'setCells';
      tab: TabId;
      cells: Array<CellRef & { content: CellContent | null }>;
    }
  | {
      op: 'setFormat';
      tab: TabId;
      cells: Array<CellRef & { props: Record<string, Json> }>;
    }
  | {
      op: 'setRange';
      tab: TabId;
      id: string;
      range: RangeRef;
      kind: 'format' | 'border';
      props: JsonObject;
    }
  | { op: 'deleteRange'; tab: TabId; id: string }
  | { op: 'setLinks'; tab: TabId; links: Array<CellRef & { link: Json }> }
  | {
      op: 'setAxisProps';
      tab: TabId;
      axis: Axis;
      props: Array<{ id: string; prop: string; value: Json }>;
    }
  | {
      op: 'setEntry';
      tab: TabId;
      type: 'merges' | 'dv' | 'cf' | 'entries';
      id: string;
      value: Json;
    }
  | { op: 'setTabValue'; tab: TabId; key: string; value: Json }
  | {
      op: 'setWorkbookEntry';
      type: 'names' | 'commentAnchors';
      id: string;
      value: Json;
    };

/** Opaque data the caller attaches to an undo step, e.g. the selection. */
export type StepMeta = Record<string, unknown>;

export type StoreWarning = {
  code:
    | 'unknown-tab'
    | 'unknown-anchor'
    | 'unknown-id'
    | 'not-a-run'
    | 'invalid-id'
    | 'read-only';
  detail: string;
};

export type BatchOrigin =
  | 'local'
  | 'remote'
  | 'undo'
  | 'redo'
  | 'results'
  | 'cleanup'
  | 'compaction'
  | 'init'
  | 'migration'
  | 'inbox'
  | 'anchors'
  | 'entries';

export type MapChange = {
  tab: TabId | null;
  type: TabMapName | WorkbookMapName;
  set: Record<string, unknown>;
  deleted: string[];
};

export type OrderChange = {
  tab: TabId | null;
  type: 'rows' | 'cols' | 'tabOrder';
  order: string[];
  previous: string[];
};

export type ChangeBatch = {
  origin: BatchOrigin;
  maps: MapChange[];
  orders: OrderChange[];
  tabsAdded: TabId[];
  meta: StepMeta | null;
  warnings: StoreWarning[];
  history: { undo: number; redo: number };
};

export type TabInfo = { id: TabId; props: Record<string, unknown> };

export type WorkbookMeta = {
  format: number;
  tabs: TabInfo[];
  names: Record<string, unknown>;
  commentAnchors: Record<string, unknown>;
  history: { undo: number; redo: number };
};

export type ChunkCell = {
  row: RowId;
  col: ColId;
  content?: CellContent;
  result?: CellResult;
  format?: Record<string, unknown>;
  link?: unknown;
};

export type TabChunk = {
  tab: TabId;
  first: boolean;
  last: boolean;
  rows?: RowId[];
  cols?: ColId[];
  rowProps?: Record<string, unknown>;
  colProps?: Record<string, unknown>;
  ranges?: Record<string, RangeEntry>;
  merges?: Record<string, MergeEntry>;
  dv?: Record<string, RuleEntry>;
  cf?: Record<string, RuleEntry>;
  entries?: Record<string, unknown>;
  props?: Record<string, unknown>;
  cells: ChunkCell[];
};

export type Snapshot = {
  update: Uint8Array;
  stateVector: Uint8Array;
  fingerprint: string;
};
