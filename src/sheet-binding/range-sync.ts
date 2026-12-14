import {
  V1_STYLE_KEYS,
  byPrecedence,
  newEntryId,
  type Command,
  type JsonObject,
  type MapChange,
  type RangeEntry,
  type RangeRef,
  type TabId,
} from '../sheet-store';
import type { PositionIndex } from './position-index';

type Plain = Record<string, unknown>;
export type RangeKind = RangeEntry['kind'];
export type Rect = { r: [number, number]; c: [number, number] };
type Drawn = { range: RangeRef; kind: RangeKind; props: JsonObject };

const FORMAT_PROPS: readonly string[] = [...V1_STYLE_KEYS, 'ct'];

const isObject = (value: unknown): value is Plain =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

const asList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : isObject(value) ? Object.values(value) : [];

/** JSON with object keys sorted, so equal values give equal strings. */
export const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, v) =>
    isObject(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );

/** Shown rows and columns a store range covers, or null when an end is not shown. */
export function rectOf(
  range: RangeRef,
  tab: TabId,
  index: PositionIndex,
): Rect | null {
  const rows = index.ids(tab, 'rows').length;
  const cols = index.ids(tab, 'cols').length;
  const pair = (
    a: string | number,
    b: string | number,
    axis: 'rows' | 'cols',
  ): [number, number] | null => {
    const at = (p: string | number) =>
      typeof p === 'number' ? p : index.indexOf(tab, axis, p);
    const pa = at(a);
    const pb = at(b);
    return pa < 0 || pb < 0 ? null : [Math.min(pa, pb), Math.max(pa, pb)];
  };
  const allRows: [number, number] = [0, rows - 1];
  const allCols: [number, number] = [0, cols - 1];
  switch (range.kind) {
    case 'all':
      return { r: allRows, c: allCols };
    case 'rows': {
      const r = pair(range.r1, range.r2, 'rows');
      return r && { r, c: allCols };
    }
    case 'cols': {
      const c = pair(range.c1, range.c2, 'cols');
      return c && { r: allRows, c };
    }
    case 'cells': {
      const r = pair(range.r1, range.r2, 'rows');
      const c = pair(range.c1, range.c2, 'cols');
      return r && c && { r, c };
    }
  }
}

export function cellsRange(
  tab: TabId,
  index: PositionIndex,
  rows: unknown,
  cols: unknown,
): RangeRef | null {
  if (!Array.isArray(rows) || !Array.isArray(cols)) return null;
  const [ra, rb] = rows;
  const [ca, cb] = cols;
  if (![ra, rb, ca, cb].every(isIndex)) return null;
  const r1 = index.idAt(tab, 'rows', Math.min(ra, rb));
  const r2 = index.idAt(tab, 'rows', Math.max(ra, rb));
  const c1 = index.idAt(tab, 'cols', Math.min(ca, cb));
  const c2 = index.idAt(tab, 'cols', Math.max(ca, cb));
  return r1 && r2 && c1 && c2 ? { kind: 'cells', r1, r2, c1, c2 } : null;
}

/** One engine `cellFormatRanges` or `borderInfo` entry as store range entries, one per selection. */
export function toStoreRanges(
  kind: RangeKind,
  entry: unknown,
  tab: TabId,
  index: PositionIndex,
): Drawn[] {
  if (!isObject(entry)) return [];
  if (kind === 'format') {
    const range = cellsRange(tab, index, entry.row, entry.column);
    const props: JsonObject = {};
    for (const key of FORMAT_PROPS)
      if (entry[key] != null) props[key] = entry[key] as JsonObject[string];
    return range ? [{ range, kind, props }] : [];
  }
  if (entry.rangeType === 'cell' && isObject(entry.value)) {
    const { row_index: r, col_index: c, ...sides } = entry.value;
    const range = cellsRange(tab, index, [r, r], [c, c]);
    return range
      ? [
          {
            range,
            kind,
            props: { rangeType: 'cell', ...(sides as JsonObject) },
          },
        ]
      : [];
  }
  const { range: selections, ...rest } = entry;
  return asList(selections).flatMap((sel) => {
    const range = isObject(sel)
      ? cellsRange(tab, index, sel.row, sel.column)
      : null;
    return range ? [{ range, kind, props: rest as JsonObject }] : [];
  });
}

/** A store range entry as the engine keeps it in `config`. */
export function toEngineEntry(
  entry: RangeEntry,
  tab: TabId,
  index: PositionIndex,
): Plain | null {
  const rect = rectOf(entry.range, tab, index);
  if (!rect) return null;
  if (entry.kind === 'format')
    return { row: rect.r, column: rect.c, ...entry.props };
  if (entry.props.rangeType === 'cell') {
    const sides = { ...entry.props };
    delete sides.rangeType;
    return {
      rangeType: 'cell',
      value: { row_index: rect.r[0], col_index: rect.c[0], ...sides },
    };
  }
  return { ...entry.props, range: [{ row: rect.r, column: rect.c }] };
}

/** Row and column IDs a recipe added to a sheet. */
export type InsertedIds = {
  rows: ReadonlySet<string>;
  cols: ReadonlySet<string>;
};

/** True when a range has an end on an inserted row or column. */
export function endsOnInserted(range: RangeRef, ids: InsertedIds): boolean {
  if (range.kind !== 'cells') return false;
  return (
    ids.rows.has(range.r1) ||
    ids.rows.has(range.r2) ||
    ids.cols.has(range.c1) ||
    ids.cols.has(range.c2)
  );
}

const keyOf = (
  kind: RangeKind,
  range: RangeRef,
  props: JsonObject,
  tab: TabId,
  index: PositionIndex,
) => stable([kind, rectOf(range, tab, index), props]);

/** The store's range entries of every tab, kept from the load and from every batch. */
export class RangeBook {
  private tabs = new Map<TabId, Map<string, RangeEntry>>();

  private entries(tab: TabId): Map<string, RangeEntry> {
    const entries = this.tabs.get(tab) ?? new Map<string, RangeEntry>();
    this.tabs.set(tab, entries);
    return entries;
  }

  load(tab: TabId, entries: Record<string, RangeEntry> | undefined): void {
    this.tabs.set(tab, new Map(Object.entries(entries ?? {})));
  }

  /** Records a batch's range changes; returns the ranges they touched, before and after. */
  note(change: MapChange): RangeRef[] {
    if (change.type !== 'ranges' || change.tab === null) return [];
    const entries = this.entries(change.tab);
    const touched: RangeRef[] = [];
    const drop = (id: string) => {
      const old = entries.get(id);
      if (old) touched.push(old.range);
      entries.delete(id);
    };
    for (const id of change.deleted) drop(id);
    for (const [id, value] of Object.entries(change.set)) {
      drop(id);
      const entry = value as RangeEntry | null;
      if (!entry) continue;
      entries.set(id, entry);
      touched.push(entry.range);
    }
    return touched;
  }

  /** Entries of one kind, highest precedence first. */
  sorted(tab: TabId, kind: RangeKind): Array<[string, RangeEntry]> {
    return [...this.entries(tab)]
      .filter(([, entry]) => entry.kind === kind)
      .sort(byPrecedence);
  }

  /** The engine's `config` lists for a tab, lowest precedence first so later entries win. */
  engineLists(
    tab: TabId,
    index: PositionIndex,
  ): { cellFormatRanges: Plain[]; borderInfo: Plain[] } {
    const list = (kind: RangeKind) =>
      this.sorted(tab, kind)
        .reverse()
        .map(([, entry]) => toEngineEntry(entry, tab, index))
        .filter((entry): entry is Plain => entry !== null);
    return { cellFormatRanges: list('format'), borderInfo: list('border') };
  }

  /** Commands that make the store's entries of a kind follow the engine's list across one recipe. */
  diff(
    tab: TabId,
    kind: RangeKind,
    before: unknown,
    after: unknown,
    index: PositionIndex,
  ): Command[] {
    const counted = (list: unknown) => {
      const out = new Map<string, Drawn[]>();
      for (const entry of asList(list))
        for (const drawn of toStoreRanges(kind, entry, tab, index)) {
          const key = keyOf(kind, drawn.range, drawn.props, tab, index);
          const same = out.get(key);
          if (same) same.push(drawn);
          else out.set(key, [drawn]);
        }
      return out;
    };
    const was = counted(before);
    const now = counted(after);
    const commands: Command[] = [];
    let stored: Map<string, string[]> | null = null;
    /** Stored entry IDs by key, highest precedence first. */
    const storedIds = () => {
      if (stored) return stored;
      stored = new Map();
      for (const [id, entry] of this.sorted(tab, kind)) {
        const key = keyOf(kind, entry.range, entry.props, tab, index);
        const ids = stored.get(key);
        if (ids) ids.push(id);
        else stored.set(key, [id]);
      }
      return stored;
    };
    for (const [key, list] of was) {
      const extra = list.length - (now.get(key)?.length ?? 0);
      if (extra <= 0) continue;
      for (const id of (storedIds().get(key) ?? []).slice(0, extra))
        commands.push({ op: 'deleteRange', tab, id });
    }
    for (const [key, list] of now) {
      const extra = list.length - (was.get(key)?.length ?? 0);
      for (const drawn of list.slice(0, Math.max(0, extra)))
        commands.push({ op: 'setRange', tab, id: newEntryId(), ...drawn });
    }
    return commands;
  }

  /**
   * `setRange` for the entries of an engine list that end on a row or column
   * the recipe inserted: what the engine copied into them (cell borders and
   * formats of the row next to an insert). The store moves its other entries
   * itself, and a format its ranges already give those cells is not sent.
   */
  inserted(
    tab: TabId,
    kind: RangeKind,
    after: unknown,
    index: PositionIndex,
    ids: InsertedIds,
  ): Command[] {
    const commands: Command[] = [];
    const formats = kind === 'format' ? new TabFormats(this, tab, index) : null;
    const shown = (drawn: Drawn) => {
      const rect = formats && rectOf(drawn.range, tab, index);
      if (!formats || !rect) return false;
      for (let r = rect.r[0]; r <= rect.r[1]; r += 1)
        for (let c = rect.c[0]; c <= rect.c[1]; c += 1)
          for (const [prop, value] of Object.entries(drawn.props))
            if (stable(formats.rangeValue(r, c, prop)) !== stable(value))
              return false;
      return true;
    };
    for (const entry of asList(after))
      for (const drawn of toStoreRanges(kind, entry, tab, index))
        if (endsOnInserted(drawn.range, ids) && !shown(drawn))
          commands.push({ op: 'setRange', tab, id: newEntryId(), ...drawn });
    return commands;
  }
}

/** Resolves a cell's style the store's way: its own keys beat any format range; higher precedence ranges win. */
export class TabFormats {
  private winners: Array<{ rect: Rect; props: JsonObject }>;

  constructor(book: RangeBook, tab: TabId, index: PositionIndex) {
    this.winners = book
      .sorted(tab, 'format')
      .map(([, entry]) => ({
        rect: rectOf(entry.range, tab, index),
        props: entry.props,
      }))
      .filter((w): w is { rect: Rect; props: JsonObject } => w.rect !== null);
  }

  get rects(): Rect[] {
    return this.winners.map((w) => w.rect);
  }

  /** The value the winning format range gives a property at a cell, or undefined. */
  rangeValue(
    r: number,
    c: number,
    prop: string,
  ): JsonObject[string] | undefined {
    for (const { rect, props } of this.winners) {
      if (r < rect.r[0] || r > rect.r[1] || c < rect.c[0] || c > rect.c[1])
        continue;
      if (prop in props) return props[prop];
    }
    return undefined;
  }

  resolve(r: number, c: number, own: JsonObject): JsonObject {
    const out: JsonObject = {};
    for (const { rect, props } of this.winners) {
      if (r < rect.r[0] || r > rect.r[1] || c < rect.c[0] || c > rect.c[1])
        continue;
      for (const [prop, value] of Object.entries(props))
        if (!(prop in out)) out[prop] = value;
    }
    return Object.assign(out, own);
  }
}
