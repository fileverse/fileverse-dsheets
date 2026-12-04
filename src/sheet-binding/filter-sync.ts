import isEqual from 'lodash/isEqual';
import omit from 'lodash/omit';
import type { Command, Json, MapChange, RangeRef, TabId } from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import type { Sheet } from '../sheet-engine/core/types';
import { applySheetFilterState } from '../sheet-engine/core/modules/filter';
import type { PositionIndex } from './position-index';
import { rectOf } from './range-sync';

type Plain = Record<string, unknown>;

/** A tab's filter as the store keeps it, in its `filterRange` and `filter` tab values. */
export type StoredFilter = { filterRange: Json | null; filter: Json | null };

const FILTER_KEYS = ['filterRange', 'filter'] as const;
const POSITION_KEYS = ['rowhidden', 'str', 'edr', 'cindex', 'stc', 'edc'];
const NO_FILTER: StoredFilter = { filterRange: null, filter: null };

const json = (value: unknown): Json => JSON.parse(JSON.stringify(value));

/** A sheet's filter by row and column IDs, as the store keeps it. */
export function storedFilter(sheet: Sheet): StoredFilter {
  const rows = sheet.rowIds ?? [];
  const cols = sheet.colIds ?? [];
  const select = sheet.filter_select as
    | { row?: number[]; column?: number[] }
    | undefined;
  const r = select?.row;
  const c = select?.column;
  if (r?.length !== 2 || c?.length !== 2) return NO_FILTER;
  const ends = [rows[r[0]], rows[r[1]], cols[c[0]], cols[c[1]]];
  if (ends.some((id) => id === undefined)) return NO_FILTER;
  const [r1, r2, c1, c2] = ends;
  const filter: Plain = {};
  for (const [key, entry] of Object.entries(
    (sheet.filter ?? {}) as Record<string, Plain | null>,
  )) {
    if (!entry) continue;
    const col =
      typeof entry.cindex === 'number' ? entry.cindex : c[0] + Number(key);
    if (cols[col] === undefined) continue;
    const hiddenRows = Object.keys((entry.rowhidden ?? {}) as Plain)
      .map(Number)
      .sort((x, y) => x - y)
      .map((p) => rows[p])
      .filter((id) => id !== undefined);
    filter[cols[col]] = { ...omit(entry, POSITION_KEYS), hiddenRows };
  }
  return {
    filterRange: { kind: 'cells', r1, r2, c1, c2 },
    filter: Object.keys(filter).length > 0 ? json(filter) : null,
  };
}

/** `setTabValue` for the filter a recipe changed, compared by row and column IDs. */
export function filterCommands(before: Sheet, after: Sheet): Command[] {
  const was = storedFilter(before);
  const now = storedFilter(after);
  return FILTER_KEYS.filter((key) => !isEqual(was[key], now[key])).map(
    (key) => ({
      op: 'setTabValue',
      tab: after.id as TabId,
      key,
      value: now[key],
    }),
  );
}

/** The store's filter of each tab, as this client has seen it. */
export class FilterBook {
  private readonly tabs = new Map<TabId, StoredFilter>();

  load(tab: TabId, props: Record<string, unknown> | undefined): void {
    this.tabs.set(tab, {
      filterRange: (props?.filterRange ?? null) as Json | null,
      filter: (props?.filter ?? null) as Json | null,
    });
  }

  /** Records a batch's filter changes; true when the change was one. */
  note(change: MapChange): boolean {
    if (change.type !== 'props' || change.tab === null) return false;
    const next = { ...this.get(change.tab) };
    let touched = false;
    for (const key of FILTER_KEYS) {
      if (key in change.set) {
        next[key] = (change.set[key] ?? null) as Json | null;
        touched = true;
      } else if (change.deleted.includes(key)) {
        next[key] = null;
        touched = true;
      }
    }
    this.tabs.set(change.tab, next);
    return touched;
  }

  get(tab: TabId): StoredFilter {
    return this.tabs.get(tab) ?? NO_FILTER;
  }
}

/** The engine's filter fields for a stored filter, at the positions the index gives. */
export function engineFilter(
  stored: StoredFilter,
  tab: TabId,
  index: PositionIndex,
): Pick<Sheet, 'filter' | 'filter_select'> | null {
  const rect = stored.filterRange
    ? rectOf(stored.filterRange as RangeRef, tab, index)
    : null;
  if (!rect) return null;
  const filter: Plain = {};
  for (const [colId, entry] of Object.entries(
    (stored.filter ?? {}) as Record<string, Plain>,
  )) {
    const c = index.indexOf(tab, 'cols', colId);
    if (c < 0) continue;
    const rowhidden: Record<number, number> = {};
    for (const id of (entry.hiddenRows ?? []) as string[]) {
      const r = index.indexOf(tab, 'rows', id);
      if (r >= 0) rowhidden[r] = 0;
    }
    filter[c - rect.c[0]] = {
      ...omit(entry, 'hiddenRows'),
      rowhidden,
      str: rect.r[0],
      edr: rect.r[1],
      cindex: c,
      stc: rect.c[0],
      edc: rect.c[1],
    };
  }
  return {
    filter_select: { row: rect.r, column: rect.c } as never,
    filter: (Object.keys(filter).length > 0 ? filter : undefined) as never,
  };
}

/** Rows a stored filter hides, at the positions the index gives. */
export function filterHiddenRows(
  stored: StoredFilter,
  tab: TabId,
  index: PositionIndex,
): Record<number, number> {
  const out: Record<number, number> = {};
  const filter = (engineFilter(stored, tab, index)?.filter ?? {}) as Record<
    string,
    { rowhidden: Record<number, number> }
  >;
  for (const entry of Object.values(filter))
    Object.assign(out, entry.rowhidden);
  return out;
}

/** Shows a tab's stored filter in the engine, through the engine's own remote path, when the two differ. */
export function showFilter(
  ctx: Context,
  tab: TabId,
  stored: StoredFilter,
  index: PositionIndex,
): void {
  const sheet = ctx.luckysheetfile.find((s) => s.id === tab);
  if (!sheet) return;
  const state = engineFilter(stored, tab, index);
  const shown = state
    ? storedFilter({ ...sheet, ...state } as Sheet)
    : NO_FILTER;
  if (isEqual(storedFilter(sheet), shown)) return;
  applySheetFilterState(ctx, tab, {
    filter: state?.filter ?? null,
    filter_select: state?.filter_select ?? null,
  } as never);
}
