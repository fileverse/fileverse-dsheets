import isEqual from 'lodash/isEqual';
import omit from 'lodash/omit';
import { newEntryId, type Json, type TabId } from '../sheet-store';
import type { LiveQueryData, Sheet } from '../sheet-engine/core/types';
import type { EntryBook } from './media';
import type { PositionIndex } from './position-index';

type Plain = Record<string, unknown>;

/** A data block as the editor keeps it: its cell and the cells it reads, by position. */
export type DataBlock = {
  row: number;
  column: number;
  rowRefrenced?: number[];
  columnRefrenced?: number[];
  [key: string]: unknown;
};

/** Every entry of `kind` stored for one cell, first (the cell's own) to last, by the cell's row and column IDs. */
function entriesAt(
  book: EntryBook,
  tab: TabId,
  kind: string,
  row: string,
  col: string,
): string[] {
  return book
    .of(tab, kind)
    .filter(([, value]) => value.row === row && value.col === col)
    .map(([id]) => id);
}

/** Positions of an entry's cell, or null when its row or column is not shown. */
function cellOf(
  value: Plain,
  tab: TabId,
  index: PositionIndex,
): [number, number] | null {
  if (typeof value.row !== 'string' || typeof value.col !== 'string')
    return null;
  const r = index.indexOf(tab, 'rows', value.row);
  const c = index.indexOf(tab, 'cols', value.col);
  return r < 0 || c < 0 ? null : [r, c];
}

/** A sheet's live queries from its stored entries, keyed by the cell's place as the engine keys them. */
export function setLiveQueries(
  sheet: Sheet,
  book: EntryBook,
  index: PositionIndex,
): void {
  const tab = sheet.id as TabId;
  const next: Record<string, LiveQueryData> = {};
  for (const [, value] of book.of(tab, 'liveQuery')) {
    const cell = cellOf(value, tab, index);
    if (!cell) continue;
    const [row, column] = cell;
    const id = `${row}_${column}`;
    if (next[id]) continue;
    next[id] = {
      data: {
        ...((value.data ?? {}) as Plain),
        row,
        column,
        id,
        subSheetId: tab,
      } as LiveQueryData['data'],
      cellData: (value.cellData ?? {}) as LiveQueryData['cellData'],
    };
  }
  const was = sheet.liveQueryList ?? {};
  if (isEqual(next, was)) return;
  sheet.liveQueryList = next;
}

/**
 * Entry writes for the live queries a recipe added, refreshed or removed on
 * one sheet, by the IDs of their cells. A live query is a network result's
 * registration, so these are written outside undo history.
 */
export function liveQueryWrites(
  before: Sheet,
  after: Sheet,
  book: EntryBook,
): Record<string, Json | null> {
  const tab = after.id as TabId;
  const writes: Record<string, Json | null> = {};
  const was = before.liveQueryList ?? {};
  const is = after.liveQueryList ?? {};
  const idsAt = (sheet: Sheet, query: LiveQueryData) => {
    const row = sheet.rowIds?.[query.data.row];
    const col = sheet.colIds?.[query.data.column];
    return row && col ? { row, col } : null;
  };
  for (const [key, query] of Object.entries(was)) {
    if (is[key]) continue;
    const at = idsAt(before, query);
    if (at)
      for (const id of entriesAt(book, tab, 'liveQuery', at.row, at.col))
        writes[id] = null;
  }
  for (const [key, query] of Object.entries(is)) {
    if (isEqual(was[key], query)) continue;
    const at = idsAt(after, query);
    if (!at) continue;
    const [id = newEntryId(), ...extra] = entriesAt(
      book,
      tab,
      'liveQuery',
      at.row,
      at.col,
    );
    for (const other of extra) writes[other] = null;
    writes[id] = {
      kind: 'liveQuery',
      row: at.row,
      col: at.col,
      data: JSON.parse(
        JSON.stringify(omit(query.data, ['row', 'column', 'id', 'subSheetId'])),
      ) as Json,
      cellData: JSON.parse(JSON.stringify(query.cellData ?? {})) as Json,
    };
  }
  return writes;
}

/** Every tab's data blocks at the positions the index shows, keyed `<row>_<column>` as the editor keys them. */
export function readDataBlocks(
  book: EntryBook,
  index: PositionIndex,
  tabs: readonly TabId[],
): Record<string, Record<string, DataBlock>> {
  const out: Record<string, Record<string, DataBlock>> = {};
  for (const tab of tabs) {
    for (const [, value] of book.of(tab, 'dataBlock')) {
      const cell = cellOf(value, tab, index);
      if (!cell) continue;
      const refs = ((value.referenced ?? []) as Plain[])
        .map((ref) => cellOf(ref, tab, index))
        .filter((ref): ref is [number, number] => ref !== null);
      const key = `${cell[0]}_${cell[1]}`;
      if (out[tab]?.[key]) continue;
      const block: DataBlock = {
        ...(omit(value, ['kind', 'row', 'col', 'referenced', 'seq']) as Plain),
        row: cell[0],
        column: cell[1],
        rowRefrenced: refs.map(([r]) => r),
        columnRefrenced: refs.map(([, c]) => c),
      };
      out[tab] = { ...out[tab], [key]: block };
    }
  }
  return out;
}

/** Entry writes for data blocks the editor registered on one tab (null removes one), by the IDs of their cells. */
export function dataBlockWrites(
  tab: TabId,
  blocks: Record<string, DataBlock | null>,
  book: EntryBook,
  index: PositionIndex,
): Record<string, Json | null> {
  const writes: Record<string, Json | null> = {};
  for (const [key, block] of Object.entries(blocks)) {
    const [r, c] = block
      ? [block.row, block.column]
      : key.split('_').map(Number);
    const row = index.idAt(tab, 'rows', r);
    const col = index.idAt(tab, 'cols', c);
    if (!row || !col) continue;
    const [existing, ...extra] = entriesAt(book, tab, 'dataBlock', row, col);
    if (!block) {
      for (const id of [existing, ...extra]) if (id) writes[id] = null;
      continue;
    }
    for (const other of extra) writes[other] = null;
    const referenced = (block.rowRefrenced ?? [])
      .map((rr, i) => ({
        row: index.idAt(tab, 'rows', rr),
        col: index.idAt(tab, 'cols', block.columnRefrenced?.[i] ?? -1),
      }))
      .filter((ref) => ref.row && ref.col);
    writes[existing ?? newEntryId()] = JSON.parse(
      JSON.stringify({
        ...omit(block, ['row', 'column', 'rowRefrenced', 'columnRefrenced']),
        kind: 'dataBlock',
        row,
        col,
        referenced,
      }),
    ) as Json;
  }
  return writes;
}

/** The cells, as `<tab>:<row>:<column>` at the positions shown, whose results come from the network: data blocks and live queries. */
export function networkCells(
  book: EntryBook,
  index: PositionIndex,
  tabs: readonly TabId[],
): Set<string> {
  const out = new Set<string>();
  for (const tab of tabs)
    for (const kind of ['dataBlock', 'liveQuery'])
      for (const [, value] of book.of(tab, kind)) {
        const cell = cellOf(value, tab, index);
        if (cell) out.add(`${tab}:${cell[0]}:${cell[1]}`);
      }
  return out;
}
