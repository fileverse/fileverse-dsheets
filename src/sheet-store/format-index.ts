import * as Y from 'yjs';
import { rangeSpan, spanContains } from './ranges';
import type { VisibleOrder } from './order';
import type { ChunkCell, RangeEntry } from './types';

/** Per-cell format keys of one tab by row and by column, and its highest range `seq`. */
export class FormatIndex {
  private byRow = new Map<string, Set<string>>();
  private byCol = new Map<string, Set<string>>();
  maxSeq = 0;

  static build(format: Y.Map<unknown>, ranges: Y.Map<unknown>): FormatIndex {
    const index = new FormatIndex();
    format.forEach((_value, key) => index.addKey(key));
    ranges.forEach((value) => index.noteSeq((value as RangeEntry)?.seq));
    return index;
  }

  addKey(key: string) {
    const [row, col] = key.split(':');
    if (!this.byRow.has(row)) this.byRow.set(row, new Set());
    this.byRow.get(row)!.add(key);
    if (!this.byCol.has(col)) this.byCol.set(col, new Set());
    this.byCol.get(col)!.add(key);
  }

  removeKey(key: string) {
    const [row, col] = key.split(':');
    this.byRow.get(row)?.delete(key);
    this.byCol.get(col)?.delete(key);
  }

  noteSeq(seq: unknown) {
    if (typeof seq === 'number' && seq > this.maxSeq) this.maxSeq = seq;
  }

  keysInRows(rows: Iterable<string>): string[] {
    const out: string[] = [];
    for (const row of rows) this.byRow.get(row)?.forEach((k) => out.push(k));
    return out;
  }

  keysInCols(cols: Iterable<string>): string[] {
    const out: string[] = [];
    for (const col of cols) this.byCol.get(col)?.forEach((k) => out.push(k));
    return out;
  }

  allKeys(): string[] {
    return this.keysInRows(this.byRow.keys());
  }
}

const seqOf = (entry: RangeEntry) =>
  typeof entry.seq === 'number' ? entry.seq : 0;

/** Range entries of one kind that win over each other: higher seq, then higher ID. A missing seq counts as 0. */
export const byPrecedence = (
  a: [string, RangeEntry],
  b: [string, RangeEntry],
): number =>
  seqOf(b[1]) - seqOf(a[1]) || (b[0] > a[0] ? 1 : b[0] < a[0] ? -1 : 0);

/**
 * Style of one cell: its own keys beat any range entry; between range entries
 * the higher seq wins, then the higher range ID.
 */
export function resolveFormat(
  rows: VisibleOrder,
  cols: VisibleOrder,
  ranges: Record<string, RangeEntry>,
  cell: Pick<ChunkCell, 'row' | 'col' | 'format'>,
  kind: RangeEntry['kind'] = 'format',
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const r = rows.index.get(cell.row);
  const c = cols.index.get(cell.col);
  if (r !== undefined && c !== undefined) {
    const winners = Object.entries(ranges)
      .filter(([, entry]) => entry.kind === kind)
      .sort(byPrecedence);
    for (const [, entry] of winners) {
      const span = rangeSpan(entry.range, rows, cols);
      if (!span || !spanContains(span, r, c)) continue;
      for (const [prop, value] of Object.entries(entry.props)) {
        if (!(prop in out)) out[prop] = value;
      }
    }
  }
  if (kind === 'format') Object.assign(out, cell.format ?? {});
  return out;
}
