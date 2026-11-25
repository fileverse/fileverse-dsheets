import isEqual from 'lodash/isEqual';
import omit from 'lodash/omit';
import {
  newEntryId,
  type ChangeBatch,
  type Command,
  type JsonObject,
  type MapChange,
  type RangeRef,
  type RuleEntry,
  type TabId,
} from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import type { Sheet } from '../sheet-engine/core/types';
import { PositionIndex } from './position-index';
import { rectOf, stable, type Rect } from './range-sync';

type Plain = Record<string, unknown>;
type Cell = [string, string];

/** Item keys that are not the rule: the dialog's range text, and a checkbox's tick, which follows its cell's value. */
const NOT_RULE = ['rangeTxt', 'checked'];

const ruleOf = (item: unknown): JsonObject | null =>
  item !== null && typeof item === 'object'
    ? (omit(item as Plain, NOT_RULE) as JsonObject)
    : null;

/** The store's validation or conditional-format rules, kept from the load and from every batch. */
export class RuleBook {
  private readonly tabs = new Map<TabId, Map<string, RuleEntry>>();

  constructor(private readonly type: 'dv' | 'cf') {}

  load(tab: TabId, entries: Record<string, RuleEntry> | undefined): void {
    this.tabs.set(tab, new Map(Object.entries(entries ?? {})));
  }

  /** Records a batch's rule changes; true when the change was one. */
  note(change: MapChange): boolean {
    if (change.type !== this.type || change.tab === null) return false;
    const entries = this.tabs.get(change.tab) ?? new Map<string, RuleEntry>();
    this.tabs.set(change.tab, entries);
    for (const id of change.deleted) entries.delete(id);
    for (const [id, value] of Object.entries(change.set)) {
      if (value) entries.set(id, value as RuleEntry);
      else entries.delete(id);
    }
    return true;
  }

  /** A tab's entries by `seq`, then ID; where two cover a cell, the later one shows. */
  entries(tab: TabId): Array<[string, RuleEntry]> {
    return [...(this.tabs.get(tab) ?? [])].sort(
      ([a, x], [b, y]) =>
        (x.seq ?? 0) - (y.seq ?? 0) || (a < b ? -1 : a > b ? 1 : 0),
    );
  }
}

export const inRect = (rect: Rect, r: number, c: number) =>
  r >= rect.r[0] && r <= rect.r[1] && c >= rect.c[0] && c <= rect.c[1];

function cellsOf(range: RangeRef, tab: TabId, index: PositionIndex): Cell[] {
  const rect = rectOf(range, tab, index);
  if (!rect) return [];
  const rows = index.ids(tab, 'rows');
  const cols = index.ids(tab, 'cols');
  const out: Cell[] = [];
  for (let r = rect.r[0]; r <= rect.r[1]; r += 1)
    for (let c = rect.c[0]; c <= rect.c[1]; c += 1)
      out.push([rows[r], cols[c]]);
  return out;
}

/** Cells as rectangles in an order: runs down each column, joined across neighbouring columns. */
export function rangesOf(
  cells: Cell[],
  tab: TabId,
  index: PositionIndex,
): RangeRef[] {
  const byCol = new Map<number, Set<number>>();
  for (const [row, col] of cells) {
    const r = index.indexOf(tab, 'rows', row);
    const c = index.indexOf(tab, 'cols', col);
    if (r < 0 || c < 0) continue;
    byCol.set(c, (byCol.get(c) ?? new Set()).add(r));
  }
  const runs: Array<{ r1: number; r2: number; c1: number; c2: number }> = [];
  for (const c of [...byCol.keys()].sort((x, y) => x - y)) {
    const rows = [...byCol.get(c)!].sort((x, y) => x - y);
    let start = 0;
    for (let i = 1; i <= rows.length; i += 1) {
      if (i < rows.length && rows[i] === rows[i - 1] + 1) continue;
      const r1 = rows[start];
      const r2 = rows[i - 1];
      const left = runs.find(
        (x) => x.r1 === r1 && x.r2 === r2 && x.c2 === c - 1,
      );
      if (left) left.c2 = c;
      else runs.push({ r1, r2, c1: c, c2: c });
      start = i;
    }
  }
  const rowIds = index.ids(tab, 'rows');
  const colIds = index.ids(tab, 'cols');
  return runs.map((x) => ({
    kind: 'cells',
    r1: rowIds[x.r1],
    r2: rowIds[x.r2],
    c1: colIds[x.c1],
    c2: colIds[x.c2],
  }));
}

/** New entries for cells by rule, one per rule, drawn over every entry up to `last`. */
function addedEntries(
  tab: TabId,
  cells: Array<{ cell: Cell; rule: JsonObject }>,
  index: PositionIndex,
  last: number,
): Command[] {
  const groups = new Map<string, { rule: JsonObject; cells: Cell[] }>();
  for (const { cell, rule } of cells) {
    const key = stable(rule);
    const group = groups.get(key) ?? { rule, cells: [] };
    group.cells.push(cell);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ rule, cells: list }, k) => ({
    op: 'setEntry',
    tab,
    type: 'dv',
    id: newEntryId(),
    value: { ranges: rangesOf(list, tab, index), rule, seq: last + 1 + k },
  }));
}

/**
 * Grows a stored range over inserted rows or columns next to it that the
 * engine gave its rule (the engine copies a neighbouring row's validation into
 * rows it inserts). Taken cells are removed from `left`.
 */
export function grow(
  range: RangeRef,
  rect: Rect,
  left: Set<string>,
  tab: TabId,
  index: PositionIndex,
): RangeRef | null {
  if (range.kind !== 'cells') return null;
  const rows = index.ids(tab, 'rows');
  const cols = index.ids(tab, 'cols');
  const has = (r: number, c: number) => left.has(`${r}_${c}`);
  const fullRow = (r: number) => {
    for (let c = rect.c[0]; c <= rect.c[1]; c += 1)
      if (!has(r, c)) return false;
    return true;
  };
  const fullCol = (c: number) => {
    for (let r = rect.r[0]; r <= rect.r[1]; r += 1)
      if (!has(r, c)) return false;
    return true;
  };
  const take = (rs: number[], cs: number[]) => {
    for (const r of rs) for (const c of cs) left.delete(`${r}_${c}`);
  };
  const span = (a: number, b: number) =>
    Array.from({ length: b - a + 1 }, (_, i) => a + i);
  let [top, bottom] = rect.r;
  let [first, last] = rect.c;
  while (fullRow(bottom + 1)) bottom += 1;
  while (top > 0 && fullRow(top - 1)) top -= 1;
  take(span(top, rect.r[0] - 1), span(rect.c[0], rect.c[1]));
  take(span(rect.r[1] + 1, bottom), span(rect.c[0], rect.c[1]));
  while (fullCol(last + 1)) last += 1;
  while (first > 0 && fullCol(first - 1)) first -= 1;
  take(span(rect.r[0], rect.r[1]), span(first, rect.c[0] - 1));
  take(span(rect.r[0], rect.r[1]), span(rect.c[1] + 1, last));
  if (
    top === rect.r[0] &&
    bottom === rect.r[1] &&
    first === rect.c[0] &&
    last === rect.c[1]
  )
    return null;
  return {
    kind: 'cells',
    r1: rows[top],
    r2: rows[bottom],
    c1: cols[first],
    c2: cols[last],
  };
}

/**
 * Store commands for one sheet's validation across a recipe. Cells whose rule
 * changed leave the entries that cover them (worked out in the store's order,
 * so a collaborator's row this engine has not shown yet stays covered) and
 * join one new entry per rule. In rows and columns the recipe inserted, the
 * stored ranges already cover what the store shows inside them; a rule the
 * engine copied next to a range grows that range, and any other a new entry.
 * When the recipe shifted rows or columns, only inserted cells are sent: the
 * store moves its ranges itself.
 */
export function validationCommands(
  before: Sheet,
  after: Sheet,
  book: RuleBook,
  store: PositionIndex,
  now: PositionIndex,
  shifted: boolean,
): Command[] {
  const tab = after.id as TabId;
  const was = (before.dataVerification ?? {}) as Plain;
  const is = (after.dataVerification ?? {}) as Plain;
  const rows = after.rowIds ?? [];
  const cols = after.colIds ?? [];
  const oldRows = new Set(before.rowIds ?? []);
  const oldCols = new Set(before.colIds ?? []);
  const isNew = (r: number, c: number) =>
    !oldRows.has(rows[r]) || !oldCols.has(cols[c]);
  const order = store.ids(tab, 'rows').length > 0 ? store : now;
  const entries = book.entries(tab);

  const changed = new Map<string, JsonObject | null>();
  const inserted = new Map<string, JsonObject>();
  for (const key of new Set([...Object.keys(was), ...Object.keys(is)])) {
    const [r, c] = key.split('_').map(Number);
    if (!rows[r] || !cols[c]) continue;
    if (isNew(r, c)) {
      const rule = ruleOf(is[key]);
      if (rule) inserted.set(key, rule);
    } else if (!shifted && was[key] !== is[key]) {
      const rule = ruleOf(is[key]);
      if (!isEqual(ruleOf(was[key]), rule))
        changed.set(`${rows[r]}:${cols[c]}`, rule);
    }
  }

  const commands: Command[] = [];
  const ranges = new Map<string, RangeRef[]>();
  if (changed.size > 0)
    for (const [id, entry] of entries) {
      const cells = entry.ranges.flatMap((range) => cellsOf(range, tab, order));
      if (!cells.some(([r, c]) => changed.has(`${r}:${c}`))) continue;
      const kept = new Map<string, Cell>();
      for (const cell of cells)
        if (!changed.has(`${cell[0]}:${cell[1]}`))
          kept.set(`${cell[0]}:${cell[1]}`, cell);
      ranges.set(id, rangesOf([...kept.values()], tab, order));
    }

  const added: Array<{ cell: Cell; rule: JsonObject }> = [];
  for (const [key, rule] of changed)
    if (rule) added.push({ cell: key.split(':') as Cell, rule });

  const groups = new Map<string, Set<string>>();
  for (const [key, rule] of inserted) {
    const [r, c] = key.split('_').map(Number);
    const covered = entries.some(
      ([, entry]) =>
        isEqual(ruleOf(entry.rule), rule) &&
        entry.ranges.some((range) => {
          const rect = rectOf(range, tab, now);
          return rect !== null && inRect(rect, r, c);
        }),
    );
    if (covered) continue;
    const group = stable(rule);
    groups.set(group, (groups.get(group) ?? new Set()).add(key));
  }
  for (const [group, left] of groups) {
    for (const [id, entry] of entries) {
      if (stable(ruleOf(entry.rule)) !== group) continue;
      const list = ranges.get(id) ?? entry.ranges;
      let grown = false;
      const next = list.map((range) => {
        const rect = rectOf(range, tab, now);
        const wider = rect && grow(range, rect, left, tab, now);
        if (wider) grown = true;
        return wider ?? range;
      });
      if (grown) ranges.set(id, next);
    }
    for (const key of left) {
      const [r, c] = key.split('_').map(Number);
      added.push({ cell: [rows[r], cols[c]], rule: inserted.get(key)! });
    }
  }

  for (const [id, list] of ranges) {
    const entry = entries.find(([key]) => key === id)![1];
    commands.push({
      op: 'setEntry',
      tab,
      type: 'dv',
      id,
      value: list.length > 0 ? { ...entry, ranges: list } : null,
    });
  }
  const last = Math.max(0, ...entries.map(([, entry]) => entry.seq ?? 0));
  commands.push(...addedEntries(tab, added, now, last));
  return commands;
}

const ticked = (rule: Plain, cell: unknown) => {
  const { v, m } = (cell ?? {}) as Plain;
  return [v, m].some((x) => x != null && String(x) === String(rule.value1));
};

/** A tab's validation as the engine keeps it: one item per cell; a checkbox is ticked when its cell holds the checked value. */
export function engineValidation(
  book: RuleBook,
  tab: TabId,
  index: PositionIndex,
  data: Sheet['data'],
): Record<string, Plain> {
  const out: Record<string, Plain> = {};
  for (const [, entry] of book.entries(tab)) {
    const rule = ruleOf(entry.rule);
    if (!rule) continue;
    const on = { ...rule, checked: true };
    const off = { ...rule, checked: false };
    for (const range of entry.ranges) {
      const rect = rectOf(range, tab, index);
      if (!rect) continue;
      for (let r = rect.r[0]; r <= rect.r[1]; r += 1)
        for (let c = rect.c[0]; c <= rect.c[1]; c += 1)
          out[`${r}_${c}`] =
            rule.type === 'checkbox'
              ? ticked(rule, data?.[r]?.[c])
                ? on
                : off
              : rule;
    }
  }
  return out;
}

/** Puts a tab's stored validation into its engine sheet. */
export function setValidation(
  sheet: Sheet,
  book: RuleBook,
  index: PositionIndex,
): void {
  const map = engineValidation(book, sheet.id as TabId, index, sheet.data);
  if (!isEqual(map, sheet.dataVerification ?? {})) sheet.dataVerification = map;
}

/** Tabs whose validation a batch changed. */
export const validatedTabs = (batch: ChangeBatch): TabId[] =>
  batch.maps
    .filter((change) => change.type === 'dv' && change.tab !== null)
    .map((change) => change.tab as TabId);

/** Ticks or unticks the checkboxes of cells whose value changed. */
export function retick(
  ctx: Context,
  cells: Array<{ tab: TabId; row: string; col: string }>,
): void {
  const index = PositionIndex.fromSheets(ctx.luckysheetfile);
  for (const sheet of ctx.luckysheetfile) {
    const map = sheet.dataVerification as Record<string, Plain> | undefined;
    if (!map) continue;
    let next: Record<string, Plain> | null = null;
    for (const { tab, row, col } of cells) {
      if (tab !== sheet.id) continue;
      const r = index.indexOf(tab, 'rows', row);
      const c = index.indexOf(tab, 'cols', col);
      const item = map[`${r}_${c}`];
      if (item?.type !== 'checkbox') continue;
      const on = ticked(item, sheet.data?.[r]?.[c]);
      if (!!item.checked === on) continue;
      next ??= { ...map };
      next[`${r}_${c}`] = { ...item, checked: on };
    }
    if (next) sheet.dataVerification = next;
  }
}
