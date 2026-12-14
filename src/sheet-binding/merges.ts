import isEqual from 'lodash/isEqual';
import omit from 'lodash/omit';
import {
  newEntryId,
  type Command,
  type MapChange,
  type MergeEntry,
  type RangeRef,
  type TabId,
} from '../sheet-store';
import type { Context } from '../sheet-engine/core/context';
import type { Sheet } from '../sheet-engine/core/types';
import type { PositionIndex } from './position-index';
import { endsOnInserted, rectOf, type InsertedIds } from './range-sync';

export type EngineMerge = { r: number; c: number; rs: number; cs: number };

const keyOf = (range: RangeRef) =>
  range.kind === 'cells'
    ? `${range.r1}|${range.r2}|${range.c1}|${range.c2}`
    : null;

/** A sheet's engine merges as store ranges, by the row and column IDs of their ends. */
function idRanges(sheet: Sheet): Map<string, RangeRef> {
  const rows = sheet.rowIds ?? [];
  const cols = sheet.colIds ?? [];
  const out = new Map<string, RangeRef>();
  for (const m of Object.values(sheet.config?.merge ?? {}) as EngineMerge[]) {
    const range: RangeRef = {
      kind: 'cells',
      r1: rows[m.r],
      r2: rows[m.r + m.rs - 1],
      c1: cols[m.c],
      c2: cols[m.c + m.cs - 1],
    };
    if (range.r1 && range.r2 && range.c1 && range.c2)
      out.set(keyOf(range)!, range);
  }
  return out;
}

/** The store's merges, as this client has seen them. */
export class MergeBook {
  private readonly tabs = new Map<TabId, Map<string, RangeRef>>();

  load(tab: TabId, entries: Record<string, MergeEntry> | undefined): void {
    this.tabs.set(
      tab,
      new Map(Object.entries(entries ?? {}).map(([id, e]) => [id, e.range])),
    );
  }

  /** Records a batch's merge changes; true when the change was one. */
  note(change: MapChange): boolean {
    if (change.type !== 'merges' || change.tab === null) return false;
    const merges = this.tabs.get(change.tab) ?? new Map<string, RangeRef>();
    this.tabs.set(change.tab, merges);
    for (const id of change.deleted) merges.delete(id);
    for (const [id, value] of Object.entries(change.set)) {
      const range = (value as MergeEntry | null)?.range;
      if (range) merges.set(id, range);
      else merges.delete(id);
    }
    return true;
  }

  /** Entries for the merges a recipe added and removed, compared by the IDs of their ends. */
  diff(before: Sheet, after: Sheet): Command[] {
    const tab = after.id as TabId;
    const was = idRanges(before);
    const now = idRanges(after);
    const stored = this.tabs.get(tab) ?? new Map<string, RangeRef>();
    const commands: Command[] = [];
    for (const key of was.keys()) {
      if (now.has(key)) continue;
      for (const [id, range] of stored)
        if (keyOf(range) === key)
          commands.push({
            op: 'setEntry',
            tab,
            type: 'merges',
            id,
            value: null,
          });
    }
    for (const [key, range] of now)
      if (!was.has(key))
        commands.push({
          op: 'setEntry',
          tab,
          type: 'merges',
          id: newEntryId(),
          value: { range },
        });
    return commands;
  }

  /**
   * Entries for the merges a recipe that shifted rows or columns extended
   * over, or made in, rows or columns it inserted (the engine grows a one-row
   * merge over a row inserted below it). A grown merge keeps its entry.
   */
  inserted(before: Sheet, after: Sheet, ids: InsertedIds): Command[] {
    const tab = after.id as TabId;
    const was = idRanges(before);
    const now = idRanges(after);
    const stored = this.tabs.get(tab) ?? new Map<string, RangeRef>();
    const commands: Command[] = [];
    for (const [key, range] of now) {
      if (range.kind !== 'cells' || was.has(key) || !endsOnInserted(range, ids))
        continue;
      const grown = [...was].find(
        ([old, w]) =>
          w.kind === 'cells' &&
          !now.has(old) &&
          w.r1 === range.r1 &&
          w.c1 === range.c1,
      );
      const id =
        grown && [...stored].find(([, entry]) => keyOf(entry) === grown[0]);
      commands.push({
        op: 'setEntry',
        tab,
        type: 'merges',
        id: id ? id[0] : newEntryId(),
        value: { range },
      });
    }
    return commands;
  }

  /** A tab's merges at the positions the index gives; a merge with an end not shown is left out. */
  engineMerges(tab: TabId, index: PositionIndex): Record<string, EngineMerge> {
    const out: Record<string, EngineMerge> = {};
    for (const range of this.tabs.get(tab)?.values() ?? []) {
      const rect = rectOf(range, tab, index);
      if (!rect) continue;
      const [r, r2] = rect.r;
      const [c, c2] = rect.c;
      if (r === r2 && c === c2) continue;
      out[`${r}_${c}`] = { r, c, rs: r2 - r + 1, cs: c2 - c + 1 };
    }
    return out;
  }
}

function eachCell(
  data: unknown[][],
  m: EngineMerge,
  visit: (r: number, c: number) => void,
) {
  for (let r = m.r; r < m.r + m.rs && r < data.length; r += 1)
    for (let c = m.c; c < m.c + m.cs && c < data[r].length; c += 1) visit(r, c);
}

/**
 * Puts `merges` in a sheet's `config` and marks the cells they cover as the
 * engine's own merge does; `ctx.config` too when the sheet is the active one.
 */
export function setSheetMerges(
  ctx: Context | null,
  sheet: Sheet,
  merges: Record<string, EngineMerge>,
): void {
  const old = (sheet.config?.merge ?? {}) as Record<string, EngineMerge>;
  if (isEqual(old, merges)) return;
  const data = (sheet.data ?? []) as Array<
    Array<Record<string, unknown> | null>
  >;
  for (const m of Object.values(old))
    eachCell(data, m, (r, c) => {
      const cell = data[r][c];
      if (!cell?.mc) return;
      const rest = omit(cell, 'mc');
      data[r][c] = Object.keys(rest).length > 0 ? rest : null;
    });
  for (const m of Object.values(merges))
    eachCell(data, m, (r, c) => {
      const mc = r === m.r && c === m.c ? { ...m } : { r: m.r, c: m.c };
      data[r][c] = { ...data[r][c], mc };
    });
  sheet.config = { ...sheet.config, merge: merges } as never;
  if (ctx && sheet.id === ctx.currentSheetId)
    ctx.config = { ...ctx.config, merge: merges } as never;
}
