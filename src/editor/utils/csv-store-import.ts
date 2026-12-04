import last from 'lodash/last';
import type { Context } from '../../sheet-engine/core/context';
import type { Cell, Sheet } from '../../sheet-engine/core/types';
import { setCellLinks } from '../../sheet-binding/links';

/** A parsed CSV cell, 0-based from the CSV's first row and column. */
export type CsvCell = { r: number; c: number; v: Record<string, unknown> };
export type CsvLink = { linkType: string; linkAddress: string };

function lastUsedRow(data: Sheet['data']): number {
  for (let r = (data?.length ?? 0) - 1; r >= 0; r -= 1)
    if (data![r]?.some((cell) => cell != null)) return r;
  return -1;
}

/** Adds empty rows and columns at the end until the grid has `rows` by `cols`. */
function grow(sheet: Sheet, rows: number, cols: number): void {
  const data = sheet.data!;
  const width = Math.max(cols, data[0]?.length ?? 0);
  for (const row of data) while (row.length < width) row.push(null);
  while (data.length < rows) data.push(Array(width).fill(null));
}

/**
 * Writes parsed CSV cells into the shown tab, as one recorded edit: in place
 * of the tab's content (its cells, links, validation, conditional formats,
 * filter and settings, as the v1 import clears them), after its last used
 * row, or at the selected cell. Rows and columns are added at the end when
 * the cells need them.
 */
export function writeCsvIntoSheet(
  draft: Context,
  cells: CsvCell[],
  links: Record<string, CsvLink>,
  mode: 'replace' | 'append' | 'at-selection',
): void {
  const sheet = draft.luckysheetfile.find((s) => s.id === draft.currentSheetId);
  if (!sheet?.data) return;
  let dr = 0;
  let dc = 0;
  if (mode === 'append') dr = lastUsedRow(sheet.data) + 1;
  if (mode === 'at-selection') {
    const selection = last(draft.luckysheet_select_save);
    dr = selection?.row_focus ?? selection?.row?.[0] ?? 0;
    dc = selection?.column_focus ?? selection?.column?.[0] ?? 0;
  }
  if (mode === 'replace') {
    sheet.data = sheet.data.map((row) => row.map(() => null));
    sheet.hyperlink = {};
    sheet.dataVerification = {};
    sheet.luckysheet_conditionformat_save = [];
    sheet.filter = undefined;
    sheet.filter_select = undefined;
    sheet.config = { merge: {} };
    draft.config = sheet.config;
  }
  let rows = 0;
  let cols = 0;
  for (const cell of cells) {
    rows = Math.max(rows, cell.r + dr + 1);
    cols = Math.max(cols, cell.c + dc + 1);
  }
  grow(sheet, rows, cols);
  for (const cell of cells)
    sheet.data[cell.r + dr][cell.c + dc] = { ...cell.v } as Cell;
  setCellLinks(
    sheet,
    Object.entries(links).map(([key, link]) => {
      const [r, c] = key.split('_').map(Number);
      return { r: r + dr, c: c + dc, link };
    }),
  );
}
