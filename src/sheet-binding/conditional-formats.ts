import isEqual from 'lodash/isEqual';
import omit from 'lodash/omit';
import {
  newEntryId,
  type ChangeBatch,
  type Command,
  type Json,
  type JsonObject,
  type RangeRef,
  type RuleEntry,
  type TabId,
} from '../sheet-store';
import type { Sheet } from '../sheet-engine/core/types';
import { PositionIndex } from './position-index';
import { cellsRange, rectOf, stable, type Rect } from './range-sync';
import { grow, inRect, rangesOf, type RuleBook } from './validation';

type Plain = Record<string, unknown>;
type Selection = { row: [number, number]; column: [number, number] };

const isObject = (value: unknown): value is Plain =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const asList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const json = (value: unknown): Json =>
  JSON.parse(JSON.stringify(value ?? null));

/** Shown rectangles of engine selections (`{ row, column }`, any other keys ignored). */
function rectsOf(list: unknown): Rect[] {
  const out: Rect[] = [];
  for (const sel of asList(list)) {
    if (!isObject(sel) || !Array.isArray(sel.row) || !Array.isArray(sel.column))
      continue;
    const [r1, r2] = sel.row as number[];
    const [c1, c2] = sel.column as number[];
    out.push({
      r: [Math.min(r1, r2), Math.max(r1, r2)],
      c: [Math.min(c1, c2), Math.max(c1, c2)],
    });
  }
  return out;
}

/** What a rule is without its place: everything but the cells it covers and the cells its condition reads. */
const contentOf = (rule: Plain): Json =>
  json(omit(rule, ['cellrange', 'conditionRange']));

/** An engine rule as content plus the rectangles it covers and reads, for matching. */
const engineKey = (rule: Plain) =>
  stable([
    contentOf(rule),
    rectsOf(rule.cellrange),
    rectsOf(rule.conditionRange),
  ]);

const shown = (ranges: unknown, tab: TabId, index: PositionIndex) =>
  asList(ranges)
    .map((range) => rectOf(range as RangeRef, tab, index))
    .filter((rect): rect is Rect => rect !== null);

/** A stored rule as `engineKey` gives it at the positions an index shows. */
const storedKey = (entry: RuleEntry, tab: TabId, index: PositionIndex) =>
  stable([
    contentOf(entry.rule as Plain),
    shown(entry.ranges, tab, index),
    shown((entry.rule as Plain).conditionRange, tab, index),
  ]);

/**
 * Engine selections as store ranges. One that still covers what a stored
 * whole-row or whole-column range of `was` shows keeps that range.
 */
const toRanges = (
  list: unknown,
  tab: TabId,
  index: PositionIndex,
  was: unknown,
) => {
  const whole = (asList(was) as RangeRef[]).filter((r) => r.kind !== 'cells');
  return rectsOf(list)
    .map(
      (rect) =>
        whole.find((range) => isEqual(rectOf(range, tab, index), rect)) ??
        cellsRange(tab, index, rect.r, rect.c),
    )
    .filter((range): range is RangeRef => range !== null);
};

/** An engine rule as a store entry's ranges and rule, or null when it covers no cell. */
function toStore(
  rule: Plain,
  tab: TabId,
  index: PositionIndex,
  was: RuleEntry | undefined,
): { ranges: RangeRef[]; rule: JsonObject } | null {
  const ranges = toRanges(rule.cellrange, tab, index, was?.ranges);
  if (ranges.length === 0) return null;
  const out = contentOf(rule) as JsonObject;
  const condition = toRanges(
    rule.conditionRange,
    tab,
    index,
    (was?.rule as Plain | undefined)?.conditionRange,
  );
  if (condition.length > 0) out.conditionRange = condition as Json;
  return { ranges, rule: out };
}

const selectionsOf = (ranges: unknown, tab: TabId, index: PositionIndex) =>
  shown(ranges, tab, index).map(
    (rect): Selection => ({ row: rect.r, column: rect.c }),
  );

/** A stored rule as the engine keeps it, or null when none of its cells is shown. */
function toEngine(
  entry: RuleEntry,
  tab: TabId,
  index: PositionIndex,
): Plain | null {
  const { conditionRange, ...rest } = entry.rule as Plain;
  const cellrange = selectionsOf(entry.ranges, tab, index);
  if (cellrange.length === 0) return null;
  const out: Plain = { ...rest, cellrange };
  if (conditionRange !== undefined)
    out.conditionRange = selectionsOf(conditionRange, tab, index);
  return out;
}

/** Index pairs of a longest common subsequence of two key lists; of equal choices, the one keeping earlier items of `a`. */
function common(a: string[], b: string[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  const len = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1)
    for (let j = m - 1; j >= 0; j -= 1)
      len[i][j] =
        a[i] === b[j]
          ? len[i + 1][j + 1] + 1
          : Math.max(len[i + 1][j], len[i][j + 1]);
  const out: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push([i, j]);
      i += 1;
      j += 1;
    } else if (len[i + 1][j] > len[i][j + 1]) i += 1;
    else j += 1;
  }
  return out;
}

type Stored = { id: string; seq: number; moved: boolean };

const below = (x: Stored, y: Stored) =>
  x.seq < y.seq || (x.seq === y.seq && x.id < y.id);

/**
 * New `seq` values by list position for rules in their new order: each is a
 * stored rule (`moved` when the recipe moved it), a new rule, or null for one
 * left out. A stored rule the recipe did not move keeps its value; moved and
 * new rules are placed above every such rule before them and below every one
 * after them, or after `last` at the end. Where equal values leave no room,
 * the next unmoved rule is placed too, unless the list was `stale` (not in
 * stored order before the recipe): then unmoved rules keep their values and
 * the rules without room go after `last`.
 */
function placed(
  items: Array<Stored | 'new' | null>,
  last: number,
  stale: boolean,
) {
  const fixed = items.map(
    (item) => item !== null && item !== 'new' && !item.moved,
  );
  const at = (j: number) => items[j] as Stored;
  const lowest: Array<Stored | null> = [];
  for (let j = items.length - 1, min: Stored | null = null; j >= 0; j -= 1) {
    if (fixed[j] && (!min || below(at(j), min))) min = at(j);
    lowest[j] = min;
  }
  const out = new Map<number, number>();
  let low: Stored | null = null;
  let gap: number[] = [];
  let next = last;
  for (let j = 0; j <= items.length; j += 1) {
    if (j < items.length && !fixed[j]) {
      if (items[j] !== null) gap.push(j);
      continue;
    }
    let high = j < items.length ? lowest[j] : null;
    if (gap.length > 0 && low && high && low.seq >= high.seq) {
      if (!stale) {
        gap.push(j);
        continue;
      }
      high = null;
    }
    gap.forEach((g, k) =>
      out.set(
        g,
        low && high
          ? low.seq + ((high.seq - low.seq) * (k + 1)) / (gap.length + 1)
          : high
            ? high.seq - gap.length + k
            : (next += 1),
      ),
    );
    gap = [];
    if (j < items.length && (!low || below(low, at(j)))) low = at(j);
  }
  return out;
}

/** True when every rectangle of a rule lies in rows, or in columns, that the recipe inserted. */
function inInserted(rule: Plain, rows: Set<number>, cols: Set<number>) {
  const rects = rectsOf(rule.cellrange);
  const within = (set: Set<number>, [a, b]: [number, number]) => {
    for (let p = a; p <= b; p += 1) if (!set.has(p)) return false;
    return true;
  };
  return (
    rects.length > 0 &&
    rects.every((rect) => within(rows, rect.r) || within(cols, rect.c))
  );
}

/** Cells of a rule's rectangles as `r_c` keys; with `rows` and `cols`, only those in these rows or columns. */
function cellsOf(rule: Plain, rows?: Set<number>, cols?: Set<number>) {
  const out = new Set<string>();
  for (const rect of rectsOf(rule.cellrange))
    for (let r = rect.r[0]; r <= rect.r[1]; r += 1) {
      const row = !rows || rows.has(r);
      for (let c = rect.c[0]; c <= rect.c[1]; c += 1)
        if (row || cols?.has(c)) out.add(`${r}_${c}`);
    }
  return out;
}

/**
 * Store commands for one sheet's conditional formats across a recipe. List
 * items are matched to stored entries by content (the engine's rules have no
 * IDs): an unchanged rule keeps its entry and sends nothing, unless the
 * recipe moved it, when only its `seq` changes; in each gap between rules that
 * kept their place, a removed rule pairs with an added one as an edit of its
 * entry and keeps its `seq`. Other removed rules are deleted and other added
 * ones become entries. A
 * rule the engine copied into inserted rows or columns (as it does for the row
 * next to an insert) is covered by a stored range, grows one next to it, or
 * becomes a new entry. When the recipe shifted rows or columns, only such
 * copies are sent, and so are the inserted cells a rule's stored ranges do
 * not cover (the engine grows a rule over a row inserted at its edge): the
 * store moves its ranges.
 */
export function conditionFormatCommands(
  before: Sheet,
  after: Sheet,
  book: RuleBook,
  now: PositionIndex,
  shifted: boolean,
): Command[] {
  const tab = after.id as TabId;
  const was = (before.luckysheet_conditionformat_save ?? []) as Plain[];
  const is = (after.luckysheet_conditionformat_save ?? []) as Plain[];
  if (was === is) return [];
  const oldRows = new Set(before.rowIds ?? []);
  const oldCols = new Set(before.colIds ?? []);
  const newRows = new Set<number>();
  const newCols = new Set<number>();
  (after.rowIds ?? []).forEach((id, r) => !oldRows.has(id) && newRows.add(r));
  (after.colIds ?? []).forEach((id, c) => !oldCols.has(id) && newCols.add(c));
  const copies = is.filter((rule) => inInserted(rule, newRows, newCols));
  const listed = is.filter((rule) => !copies.includes(rule));
  const stored = book.entries(tab);
  const last = Math.max(0, ...stored.map(([, entry]) => entry.seq ?? 0));
  let next = last;
  const commands: Command[] = [];
  const set = (id: string, value: RuleEntry | null) =>
    commands.push({
      op: 'setEntry',
      tab,
      type: 'cf',
      id,
      value: value as Json,
    });

  if (!shifted) {
    const wasIndex = PositionIndex.fromSheets([before]);
    const wasKeys = was.map(engineKey);
    const isKeys = listed.map(engineKey);
    const used = new Set<string>();
    const wasIds = wasKeys.map((key) => {
      const hit = stored.find(
        ([id, entry]) =>
          !used.has(id) && storedKey(entry, tab, wasIndex) === key,
      );
      if (hit) used.add(hit[0]);
      return hit?.[0] ?? null;
    });
    const pairs = common(wasKeys, isKeys);
    const from = new Map(pairs.map(([i, j]) => [j, i]));
    const taken = new Set(pairs.map(([i]) => i));
    listed.forEach((_, j) => {
      if (from.has(j)) return;
      const i = wasKeys.findIndex(
        (key, k) => !taken.has(k) && key === isKeys[j],
      );
      if (i < 0) return;
      from.set(j, i);
      taken.add(i);
    });
    const ids = listed.map((_, j) =>
      from.has(j) ? wasIds[from.get(j)!] : null,
    );
    const edited = new Set<number>();
    const removed: string[] = [];
    const span = (a: number, b: number) =>
      Array.from({ length: b - a - 1 }, (_, k) => a + 1 + k);
    let pi = -1;
    let pj = -1;
    for (const [i, j] of [...pairs, [was.length, listed.length]]) {
      const gone = span(pi, i).filter((k) => !taken.has(k));
      const came = span(pj, j).filter((k) => !from.has(k));
      gone.forEach((k, n) => {
        if (n < came.length) {
          ids[came[n]] = wasIds[k];
          edited.add(came[n]);
        } else if (wasIds[k]) removed.push(wasIds[k]!);
      });
      pi = i;
      pj = j;
    }
    const anchors = new Set(pairs.map(([, j]) => j));
    const entryOf = new Map(stored);
    const rank = new Map(stored.map(([id], k) => [id, k]));
    const seqs = placed(
      listed.map((_, j) => {
        const id = ids[j];
        if (id)
          return {
            id,
            seq: entryOf.get(id)!.seq ?? 0,
            moved: from.has(j) && !anchors.has(j),
          };
        return from.has(j) || edited.has(j) ? null : 'new';
      }),
      last,
      wasIds.some(
        (id, k) =>
          id === null || (k > 0 && rank.get(id)! < rank.get(wasIds[k - 1]!)!),
      ),
    );
    next = Math.max(next, ...seqs.values());
    for (const id of removed) set(id, null);
    listed.forEach((rule, j) => {
      const id = ids[j];
      const seq = seqs.get(j);
      if (from.has(j)) {
        if (id && seq !== undefined) set(id, { ...entryOf.get(id)!, seq });
        return;
      }
      if (edited.has(j) && !id) return;
      const value = toStore(rule, tab, now, id ? entryOf.get(id) : undefined);
      if (!value) {
        if (id) set(id, null);
        return;
      }
      set(id ?? newEntryId(), {
        ...value,
        seq: seq ?? entryOf.get(id!)!.seq ?? 0,
      });
    });
  }

  const grown = new Map<string, RangeRef[]>();
  const toPlace = [
    ...copies.map((rule) => ({ rule, left: cellsOf(rule) })),
    ...(shifted
      ? listed.map((rule) => ({ rule, left: cellsOf(rule, newRows, newCols) }))
      : []),
  ];
  for (const { rule: copy, left } of toPlace) {
    if (left.size === 0) continue;
    const content = stable(contentOf(copy));
    const same = stored.filter(
      ([, entry]) => stable(contentOf(entry.rule as Plain)) === content,
    );
    for (const key of [...left]) {
      const [r, c] = key.split('_').map(Number);
      const covered = same.some(([id, entry]) =>
        (grown.get(id) ?? entry.ranges).some((range) => {
          const rect = rectOf(range, tab, now);
          return rect !== null && inRect(rect, r, c);
        }),
      );
      if (covered) left.delete(key);
    }
    for (const [id, entry] of same) {
      if (left.size === 0) break;
      let changed = false;
      const ranges = (grown.get(id) ?? entry.ranges).map((range) => {
        const rect = rectOf(range, tab, now);
        const wider = rect && grow(range, rect, left, tab, now);
        if (wider) changed = true;
        return wider ?? range;
      });
      if (changed) grown.set(id, ranges);
    }
    if (left.size === 0) continue;
    const rows = after.rowIds ?? [];
    const cols = after.colIds ?? [];
    const cells = [...left].map((key) => {
      const [r, c] = key.split('_').map(Number);
      return [rows[r], cols[c]] as [string, string];
    });
    next += 1;
    set(newEntryId(), {
      ranges: rangesOf(cells, tab, now),
      rule: toStore(copy, tab, now, same[0]?.[1])!.rule,
      seq: next,
    });
  }
  for (const [id, ranges] of grown)
    set(id, { ...stored.find(([key]) => key === id)![1], ranges });
  return commands;
}

/** A tab's conditional formats as the engine keeps them, in the store's order. */
export function engineConditionFormats(
  book: RuleBook,
  tab: TabId,
  index: PositionIndex,
): Plain[] {
  return book
    .entries(tab)
    .map(([, entry]) => toEngine(entry, tab, index))
    .filter((rule): rule is Plain => rule !== null);
}

/** Puts a tab's stored conditional formats into its engine sheet. */
export function setConditionFormats(
  sheet: Sheet,
  book: RuleBook,
  index: PositionIndex,
): void {
  const list = engineConditionFormats(book, sheet.id as TabId, index);
  if (!isEqual(list, sheet.luckysheet_conditionformat_save ?? []))
    sheet.luckysheet_conditionformat_save = list;
}

/** Tabs whose conditional formats a batch changed. */
export const formattedTabs = (batch: ChangeBatch): TabId[] =>
  batch.maps
    .filter((change) => change.type === 'cf' && change.tab !== null)
    .map((change) => change.tab as TabId);
