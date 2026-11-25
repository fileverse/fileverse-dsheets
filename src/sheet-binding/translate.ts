import type { Patch } from 'immer';
import isEqual from 'lodash/isEqual';
import type {
  Axis,
  CellContent,
  CellRef,
  CellResult,
  Command,
  FormulaResolver,
  Json,
  TabId,
} from '../sheet-store';
import type { Sheet } from '../sheet-engine/core/types';
import {
  engineParts,
  isFormula,
  sameContent,
  toStoreContent,
} from './engine-cell';
import { AXIS_CONFIG_KEYS, axisPropCommands } from './axis-props';
import { filterCommands } from './filter-sync';
import type { MergeBook } from './merges';
import { PositionIndex } from './position-index';
import type { InsertedIds, RangeBook } from './range-sync';
import { TAB_SHEET_KEYS, tabPropCommands } from './tab-props';
import { validationCommands, type RuleBook } from './validation';
import { conditionFormatCommands } from './conditional-formats';
import { linkCommands } from './links';
import { MEDIA_KEYS, mediaCommands, type EntryBook } from './media';
import { liveQueryWrites } from './queries';

export type ResultWrite = CellRef & { result: CellResult | null };

/** What one engine recipe means for the store: one undo step of commands, and results outside history. */
export type StoreEdit = {
  commands: Command[];
  results: Map<TabId, ResultWrite[]>;
  unknown: string[];
  /** Tabs whose ID lists do not match their grid; nothing of theirs was sent. */
  mismatched: TabId[];
  /** Entry writes made outside undo history (live queries), by tab. */
  outside: Map<TabId, Record<string, Json | null>>;
};

/**
 * Sheet keys that follow from others or are view state: `row` and `column`
 * are the ID list lengths, `order` is sent as tab moves, and a tab switch
 * writes the selection into the sheet it leaves.
 */
const IGNORED_SHEET_KEYS: ReadonlySet<string> = new Set([
  'calcChain',
  'row',
  'column',
  'order',
  'status',
  'luckysheet_select_save',
  'luckysheet_selection_range',
  'scrollLeft',
  'scrollTop',
  'isPivotTable',
  'pivotTable',
  'conditionRules',
]);
const AXIS_KEYS: ReadonlySet<string> = new Set(['rowIds', 'colIds']);

const isEmpty = (value: unknown) =>
  value == null ||
  (typeof value === 'object' && Object.keys(value as object).length === 0);

/** Equal values, counting a missing list and an empty one as the same. */
const same = (a: unknown, b: unknown) =>
  (isEmpty(a) && isEmpty(b)) || isEqual(a, b);

type Touched = Map<number, Map<string, [number, number]>>;

function touch(touched: Touched, sheet: number, r: number, c: number) {
  const cells = touched.get(sheet) ?? new Map<string, [number, number]>();
  cells.set(`${r},${c}`, [r, c]);
  touched.set(sheet, cells);
}

function touchChangedRows(
  touched: Touched,
  sheet: number,
  before: Sheet | undefined,
  after: Sheet | undefined,
  rows: number[],
) {
  for (const r of rows) {
    const a = before?.data?.[r];
    const b = after?.data?.[r];
    if (a === b) continue;
    const width = Math.max(a?.length ?? 0, b?.length ?? 0);
    for (let c = 0; c < width; c += 1)
      if (a?.[c] !== b?.[c]) touch(touched, sheet, r, c);
  }
}

const allRows = (before?: Sheet, after?: Sheet) =>
  Array.from(
    { length: Math.max(before?.data?.length ?? 0, after?.data?.length ?? 0) },
    (_, r) => r,
  );

export function tabNamesOf(
  sheets: Sheet[],
): Array<{ id: TabId; name: string }> {
  return sheets
    .filter((s): s is Sheet & { id: string } => typeof s.id === 'string')
    .map((s) => ({ id: s.id, name: s.name }));
}

/** `config` keys the binding turns into store range entries. */
const RANGE_LISTS = {
  cellFormatRanges: 'format',
  borderInfo: 'border',
} as const;

/** Row and column IDs a recipe added to a sheet. */
function insertedIds(before: Sheet, after: Sheet): InsertedIds {
  const added = (was: string[] = [], now: string[] = []) => {
    const old = new Set(was);
    return new Set(now.filter((id) => !old.has(id)));
  };
  return {
    rows: added(before.rowIds, after.rowIds),
    cols: added(before.colIds, after.colIds),
  };
}

/**
 * Range entry commands for one sheet. In a recipe that shifts rows or columns
 * (a delete, a reorder, or an insert anywhere but the end), the engine's
 * shifted lists are not sent: the store's ranges name row and column IDs and
 * are repaired by the structural command itself. Only the borders, formats
 * and merges the engine added in inserted rows and columns, or grew over
 * them, are sent.
 */
function configCommands(
  before: Sheet,
  after: Sheet,
  index: PositionIndex,
  book: RangeBook,
  merges: MergeBook,
  unknown: Set<string>,
  shifted: boolean,
): Command[] {
  const was = (before.config ?? {}) as Record<string, unknown>;
  const now = (after.config ?? {}) as Record<string, unknown>;
  const tab = after.id as TabId;
  const commands: Command[] = [];
  const inserted = shifted ? insertedIds(before, after) : null;
  let axisProps = false;
  for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (was[key] === now[key]) continue;
    if (AXIS_CONFIG_KEYS.has(key)) {
      axisProps = true;
      continue;
    }
    if (key === 'merge') {
      commands.push(
        ...(inserted
          ? merges.inserted(before, after, inserted)
          : merges.diff(before, after)),
      );
      continue;
    }
    const kind = RANGE_LISTS[key as keyof typeof RANGE_LISTS];
    if (kind && inserted)
      commands.push(...book.inserted(tab, kind, now[key], index, inserted));
    else if (kind)
      commands.push(...book.diff(tab, kind, was[key], now[key], index));
    else if (!same(was[key], now[key]))
      unknown.add(`luckysheetfile.config.${key}`);
  }
  if (axisProps) commands.push(...axisPropCommands(before, after));
  return commands;
}

/**
 * `orderedIds` as a run the store can sort. Rows the store shows between them
 * that this engine has not applied yet (a collaborator's insert) keep their
 * places; rows the same recipe deletes are left out.
 */
function storeRun(
  orderedIds: string[],
  tab: TabId,
  axis: Axis,
  store: PositionIndex,
  removed: ReadonlySet<string>,
): string[] {
  const shown = orderedIds.filter((id) => store.indexOf(tab, axis, id) >= 0);
  const at = shown.map((id) => store.indexOf(tab, axis, id));
  const span = store
    .ids(tab, axis)
    .slice(Math.min(...at), Math.max(...at) + 1)
    .filter((id) => !removed.has(id));
  const sorted = new Set(shown);
  let next = 0;
  return span.map((id) => (sorted.has(id) ? shown[next++] : id));
}

/** A move when `now` is `was` with one block taken out and put back elsewhere, else a sort of the changed span. */
function reorderCommands(
  tab: TabId,
  axis: Axis,
  was: string[],
  now: string[],
  store: PositionIndex,
  removed: ReadonlySet<string>,
): Command[] {
  let i = 0;
  while (i < was.length && was[i] === now[i]) i += 1;
  if (i === was.length) return [];
  let j = was.length - 1;
  while (was[j] === now[j]) j -= 1;
  const span = was.slice(i, j + 1);
  const next = now.slice(i, j + 1);
  const n = span.length;
  const k = next.indexOf(span[0]);
  const rotated = k > 0 && next.every((id, t) => id === span[(t - k + n) % n]);
  if (rotated) {
    const head = span.slice(0, n - k);
    const tail = span.slice(n - k);
    return tail.length <= head.length
      ? [{ op: 'move', tab, axis, ids: tail, after: i > 0 ? was[i - 1] : null }]
      : [{ op: 'move', tab, axis, ids: head, after: span[n - 1] }];
  }
  return [
    {
      op: 'sort',
      tab,
      axis,
      orderedIds: storeRun(next, tab, axis, store, removed),
    },
  ];
}

/** Delete, reorder and insert commands that turn one ID list into another. */
function axisCommands(
  tab: TabId,
  axis: Axis,
  was: string[],
  now: string[],
  store: PositionIndex,
): Command[] {
  if (was === now) return [];
  const wasSet = new Set(was);
  const nowSet = new Set(now);
  const commands: Command[] = [];
  const removed = was.filter((id) => !nowSet.has(id));
  if (removed.length > 0)
    commands.push({ op: 'delete', tab, axis, ids: removed });
  commands.push(
    ...reorderCommands(
      tab,
      axis,
      was.filter((id) => nowSet.has(id)),
      now.filter((id) => wasSet.has(id)),
      store,
      new Set(removed),
    ),
  );
  let run: string[] = [];
  let after: string | null = null;
  for (let i = 0; i <= now.length; i += 1) {
    const id = now[i];
    if (id !== undefined && !wasSet.has(id)) {
      if (run.length === 0) after = i > 0 ? now[i - 1] : null;
      run.push(id);
    } else if (run.length > 0) {
      commands.push({ op: 'insert', tab, axis, after, ids: run });
      run = [];
    }
  }
  return commands;
}

/** `now` keeps every ID of `was` in place, adding only at the end: nothing shifts. */
const appendsOnly = (was: string[], now: string[]) =>
  now.length >= was.length && was.every((id, i) => now[i] === id);

/** Tabs whose rows or columns a recipe inserted, deleted or moved (not only added at the end). */
export function shiftedTabs(before: Sheet[], after: Sheet[]): Set<string> {
  const out = new Set<string>();
  for (const a of after) {
    const b = before.find((s) => s.id === a.id);
    if (!b?.rowIds || !b.colIds || !a.rowIds || !a.colIds) continue;
    if (!appendsOnly(b.rowIds, a.rowIds) || !appendsOnly(b.colIds, a.colIds))
      out.add(a.id!);
  }
  return out;
}

/** Rows and columns a recipe removed, as `tab|axis|id`. */
function removedIds(pairs: Array<[Sheet, Sheet]>) {
  const out = new Set<string>();
  for (const [before, after] of pairs)
    for (const axis of ['rows', 'cols'] as const) {
      const key = axis === 'rows' ? 'rowIds' : 'colIds';
      const now = new Set(after[key] ?? []);
      for (const id of before[key] ?? [])
        if (!now.has(id)) out.add(`${before.id}|${axis}|${id}`);
    }
  return out;
}

/** Tab IDs in the tab bar's order. */
const tabOrder = (sheets: Sheet[]): TabId[] =>
  sheets
    .map((sheet, i) => ({ sheet, i }))
    .filter(({ sheet }) => typeof sheet.id === 'string')
    .sort(
      (x, y) =>
        (x.sheet.order ?? Infinity) - (y.sheet.order ?? Infinity) || x.i - y.i,
    )
    .map(({ sheet }) => sheet.id as TabId);

/** Positions in `values` of one longest increasing run. */
function longestIncreasing(values: number[]): Set<number> {
  const length = values.map(() => 1);
  const prev = values.map(() => -1);
  let end = -1;
  values.forEach((value, i) => {
    for (let j = 0; j < i; j += 1)
      if (values[j] < value && length[j] + 1 > length[i]) {
        length[i] = length[j] + 1;
        prev[i] = j;
      }
    if (end < 0 || length[i] > length[end]) end = i;
  });
  const out = new Set<number>();
  for (let i = end; i >= 0; i = prev[i]) out.add(i);
  return out;
}

/** `moveTab` commands that turn the order `was` into `now` (the same tabs), moving the fewest. */
function tabMoves(was: TabId[], now: TabId[]): Command[] {
  const at = new Map(was.map((id, i) => [id, i]));
  const stay = longestIncreasing(now.map((id) => at.get(id)!));
  return now.flatMap((tab, i): Command[] =>
    stay.has(i)
      ? []
      : [{ op: 'moveTab', tab, after: i > 0 ? now[i - 1] : null }],
  );
}

/** Tab deletes, moves and adds that turn a recipe's tabs before into its tabs after. */
function tabCommands(before: Sheet[], after: Sheet[]): Command[] {
  const was = tabOrder(before);
  const now = tabOrder(after);
  const wasSet = new Set(was);
  const nowSet = new Set(now);
  const sheets = new Map(after.map((sheet) => [sheet.id, sheet]));
  const commands: Command[] = was
    .filter((tab) => !nowSet.has(tab))
    .map((tab) => ({ op: 'deleteTab', tab }));
  commands.push(
    ...tabMoves(
      was.filter((tab) => nowSet.has(tab)),
      now.filter((tab) => wasSet.has(tab)),
    ),
  );
  now.forEach((tab, i) => {
    const sheet = sheets.get(tab)!;
    if (wasSet.has(tab) || !fits(sheet)) return;
    commands.push({
      op: 'addTab',
      tab,
      name: sheet.name,
      after: i > 0 ? now[i - 1] : null,
      rows: sheet.rowIds!,
      cols: sheet.colIds!,
    });
  });
  return commands;
}

/** An empty sheet with the IDs and name of a tab a recipe added, to compare the new tab against. */
const blankOf = (sheet: Sheet): Sheet =>
  ({
    id: sheet.id,
    name: sheet.name,
    rowIds: sheet.rowIds,
    colIds: sheet.colIds,
    data: sheet.data?.map((row) => row.map(() => null)),
    config: {},
  }) as Sheet;

/** The formula refers to a row or column the recipe removed; the store repairs it in the same step. */
function namesRemoved(
  content: CellContent | null,
  tab: TabId,
  removed: ReadonlySet<string>,
): boolean {
  if (removed.size === 0 || !content?.fx) return false;
  return content.fx.refs.some((ref) => {
    if (ref.t === 'ref-error') return false;
    const on = ref.tab ?? tab;
    const named = (axis: Axis, p: unknown) =>
      typeof p === 'string' && removed.has(`${on}|${axis}|${p}`);
    const r = ref as Record<string, unknown>;
    return (
      named('rows', r.r) ||
      named('rows', r.r1) ||
      named('rows', r.r2) ||
      named('cols', r.c) ||
      named('cols', r.c1) ||
      named('cols', r.c2)
    );
  });
}

const fits = (sheet: Sheet) =>
  !!sheet.rowIds &&
  !!sheet.colIds &&
  sheet.rowIds.length === (sheet.data?.length ?? 0) &&
  sheet.colIds.length === (sheet.data?.[0]?.length ?? sheet.colIds.length);

type CellPair = {
  row: string;
  col: string;
  was: unknown;
  now: unknown;
  /** The cell's row and column were both there before the recipe. */
  existing: boolean;
};

/** Cells a recipe without structural changes touched, by the positions its patches name. */
function touchedPairs(
  before: Sheet,
  after: Sheet,
  cells: Map<string, [number, number]>,
  index: PositionIndex,
  unknown: Set<string>,
): CellPair[] {
  const tab = after.id as TabId;
  const out: CellPair[] = [];
  for (const [r, c] of cells.values()) {
    const row = index.idAt(tab, 'rows', r);
    const col = index.idAt(tab, 'cols', c);
    if (row === null || col === null) {
      unknown.add(`luckysheetfile.data.outside`);
      continue;
    }
    out.push({
      row,
      col,
      was: before.data?.[r]?.[c],
      now: after.data?.[r]?.[c],
      existing: true,
    });
  }
  return out;
}

/** Cells that differ between two grids whose rows or columns were inserted, deleted or reordered, matched by ID. */
function structuralPairs(before: Sheet, after: Sheet): CellPair[] {
  const wasRows = new Map(before.rowIds!.map((id, i) => [id, i]));
  const wasCols = new Map(before.colIds!.map((id, i) => [id, i]));
  const sameCols = before.colIds === after.colIds;
  const out: CellPair[] = [];
  after.rowIds!.forEach((row, r) => {
    const br = wasRows.get(row);
    const nowRow = after.data?.[r];
    const wasRow = br === undefined ? undefined : before.data?.[br];
    if (sameCols && wasRow === nowRow) return;
    after.colIds!.forEach((col, c) => {
      const bc = wasCols.get(col);
      const was = wasRow && bc !== undefined ? wasRow[bc] : null;
      const now = nowRow?.[c] ?? null;
      if (was === now) return;
      out.push({
        row,
        col,
        was,
        now,
        existing: br !== undefined && bc !== undefined,
      });
    });
  });
  return out;
}

/** Translates the patches of one engine recipe, given the sheets before and after it, into store writes. */
export function translateRecipe(
  before: Sheet[],
  after: Sheet[],
  patches: Patch[],
  store: PositionIndex,
  book: RangeBook,
  merges: MergeBook,
  rules: RuleBook,
  conditions: RuleBook,
  entries: EntryBook,
): StoreEdit {
  const unknown = new Set<string>();
  const touched: Touched = new Map();
  const configs = new Set<number>();
  const validations = new Set<number>();
  const formats = new Set<number>();
  const links = new Set<number>();
  const media = new Set<number>();
  const queries = new Set<number>();
  const structural = new Set<number>();
  const tabProps = new Set<number>();
  const filters = new Set<number>();
  const wasById = new Map(before.map((sheet) => [sheet.id, sheet]));
  const blanks = new Map<number, Sheet>();
  /** The sheet before the recipe with the same tab ID, or a blank one for a tab the recipe added. */
  const was = (sheet: number): Sheet => {
    const found = wasById.get(after[sheet].id);
    if (found) return found;
    if (!blanks.has(sheet)) blanks.set(sheet, blankOf(after[sheet]));
    return blanks.get(sheet)!;
  };
  const note = (sheet: number, path: Patch['path']) => {
    const key = path[2];
    const b = was(sheet);
    const a = after[sheet];
    if (key === 'data') {
      const r = path[3];
      const c = path[4];
      if (typeof r === 'number' && typeof c === 'number')
        touch(touched, sheet, r, c);
      else if (typeof r === 'number')
        touchChangedRows(touched, sheet, b, a, [r]);
      else touchChangedRows(touched, sheet, b, a, allRows(b, a));
    } else if (key === 'config') {
      configs.add(sheet);
    } else if (typeof key === 'string' && AXIS_KEYS.has(key)) {
      structural.add(sheet);
    } else if (typeof key === 'string' && TAB_SHEET_KEYS.has(key)) {
      tabProps.add(sheet);
    } else if (key === 'filter' || key === 'filter_select') {
      filters.add(sheet);
    } else if (key === 'dataVerification') {
      validations.add(sheet);
    } else if (key === 'luckysheet_conditionformat_save') {
      formats.add(sheet);
    } else if (key === 'hyperlink') {
      links.add(sheet);
    } else if (typeof key === 'string' && MEDIA_KEYS.has(key)) {
      media.add(sheet);
    } else if (key === 'liveQueryList') {
      queries.add(sheet);
    } else if (
      typeof key !== 'string' ||
      (!IGNORED_SHEET_KEYS.has(key) &&
        !same(b[key as keyof Sheet], a[key as keyof Sheet]))
    ) {
      unknown.add(`luckysheetfile.${String(key)}`);
    }
  };
  /** Tabs were added, deleted or reordered: the list itself changed, so sheets are matched by ID. */
  const listChanged = patches.some(
    ({ path }) => path[0] === 'luckysheetfile' && path.length <= 2,
  );
  for (const { path } of patches) {
    const sheet = path[1];
    if (path[0] !== 'luckysheetfile') {
      unknown.add(path.slice(0, 3).join('.'));
    } else if (listChanged) {
      continue;
    } else if (
      typeof sheet !== 'number' ||
      before[sheet]?.id !== after[sheet]?.id
    ) {
      unknown.add(`luckysheetfile.${String(sheet)}`);
    } else {
      note(sheet, path);
    }
  }
  if (listChanged)
    after.forEach((a, sheet) => {
      if (typeof a.id !== 'string') return;
      const b = was(sheet);
      if (b === a) return;
      for (const key of new Set([...Object.keys(b), ...Object.keys(a)]))
        if (b[key as keyof Sheet] !== a[key as keyof Sheet])
          note(sheet, ['luckysheetfile', sheet, key]);
    });

  const now = PositionIndex.fromSheets(after);
  const resolver: FormulaResolver = now.resolver(tabNamesOf(after));
  const wasResolver: FormulaResolver = PositionIndex.fromSheets(
    before,
  ).resolver(tabNamesOf(before));
  const removed = removedIds(
    [...structural].map((sheet) => [was(sheet), after[sheet]]),
  );
  const commands: Command[] = tabCommands(before, after);
  const results = new Map<TabId, ResultWrite[]>();
  const mismatched: TabId[] = [];
  const outside = new Map<TabId, Record<string, Json | null>>();
  for (const sheet of tabProps)
    commands.push(...tabPropCommands(was(sheet), after[sheet]));
  const sheets = [
    ...new Set([
      ...structural,
      ...touched.keys(),
      ...configs,
      ...filters,
      ...validations,
      ...formats,
      ...links,
      ...media,
      ...queries,
    ]),
  ];
  for (const sheet of sheets) {
    const b = was(sheet);
    const a = after[sheet];
    const tab = a.id as TabId;
    if (!fits(b) || !fits(a)) {
      mismatched.push(tab);
      continue;
    }
    const moved = structural.has(sheet);
    const shifted =
      moved &&
      !(appendsOnly(b.rowIds!, a.rowIds!) && appendsOnly(b.colIds!, a.colIds!));
    if (moved)
      commands.push(
        ...axisCommands(tab, 'rows', b.rowIds!, a.rowIds!, store),
        ...axisCommands(tab, 'cols', b.colIds!, a.colIds!, store),
      );
    const pairs = moved
      ? structuralPairs(b, a)
      : touchedPairs(b, a, touched.get(sheet) ?? new Map(), now, unknown);
    const setCells: Array<
      CellRef & { content: ReturnType<typeof toStoreContent> | null }
    > = [];
    const setFormat: Array<CellRef & { props: Record<string, Json> }> = [];
    const writes: ResultWrite[] = [];
    for (const pair of pairs) {
      const { row, col } = pair;
      const wasParts = engineParts(pair.was);
      const nowParts = engineParts(pair.now);
      const wasContent = wasParts.content
        ? toStoreContent(wasParts.content, tab, wasResolver)
        : null;
      const nowContent = nowParts.content
        ? toStoreContent(nowParts.content, tab, resolver)
        : null;
      const contentChanged =
        !sameContent(wasContent, nowContent) &&
        !(
          pair.existing &&
          isFormula(nowParts.content) &&
          namesRemoved(wasContent, tab, removed)
        );
      if (contentChanged) setCells.push({ row, col, content: nowContent });
      const props: Record<string, Json> = {};
      for (const key of new Set([
        ...Object.keys(wasParts.format),
        ...Object.keys(nowParts.format),
      ]))
        if (!isEqual(wasParts.format[key], nowParts.format[key]))
          props[key] = nowParts.format[key] ?? null;
      if (Object.keys(props).length > 0) setFormat.push({ row, col, props });
      if (isFormula(nowParts.content)) {
        if (contentChanged || !isEqual(wasParts.result, nowParts.result))
          writes.push({ row, col, result: nowParts.result });
      } else if (wasParts.result && pair.existing) {
        writes.push({ row, col, result: null });
      }
    }
    if (setCells.length > 0)
      commands.push({ op: 'setCells', tab, cells: setCells });
    if (setFormat.length > 0)
      commands.push({ op: 'setFormat', tab, cells: setFormat });
    if (writes.length > 0) results.set(tab, writes);
    if (filters.has(sheet) && !shifted) commands.push(...filterCommands(b, a));
    if (configs.has(sheet))
      commands.push(
        ...configCommands(b, a, now, book, merges, unknown, shifted),
      );
    if (validations.has(sheet))
      commands.push(...validationCommands(b, a, rules, store, now, shifted));
    if (formats.has(sheet))
      commands.push(...conditionFormatCommands(b, a, conditions, now, shifted));
    if (links.has(sheet)) commands.push(...linkCommands(b, a, shifted));
    if (media.has(sheet)) commands.push(...mediaCommands(b, a, entries));
    if (queries.has(sheet) && !shifted) {
      const writes = liveQueryWrites(b, a, entries);
      if (Object.keys(writes).length > 0) outside.set(tab, writes);
    }
  }
  return { commands, results, unknown: [...unknown], mismatched, outside };
}
