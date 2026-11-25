import isEqual from 'lodash/isEqual';
import type { Context } from '../sheet-engine/core/context';
import { cancelNormalSelected } from '../sheet-engine/core/modules/cell';
import type { Selection, Sheet } from '../sheet-engine/core/types';

type Point = { id: string | undefined; at: number };
type Position = {
  row: number[];
  column: number[];
  row_focus: number;
  column_focus: number;
};
type RangeAnchor = {
  range: Selection;
  at: Position;
  rows: [Point, Point];
  cols: [Point, Point];
  focus: [Point, Point];
};
type EditedCell = {
  tab: string;
  at: [number, number];
  row: string | undefined;
  col: string | undefined;
};

/** Where the shown tab's selection is and, on its own tab, the cell being edited, by row and column ID. */
export type Anchors = {
  tab: string;
  ranges: RangeAnchor[];
  editor: EditedCell | null;
};

const sheetOf = (ctx: Context, id: string): Sheet | undefined =>
  ctx.luckysheetfile.find((s) => s.id === id);

/** The cell being edited, on the formula's own tab while a range is picked on another. */
function editedCell(ctx: Context): EditedCell | null {
  const update = ctx.luckysheetCellUpdate;
  if (update?.length !== 2) return null;
  const tab = ctx.formulaCache.rangetosheet || ctx.currentSheetId;
  const sheet = sheetOf(ctx, tab);
  return {
    tab,
    at: [update[0], update[1]],
    row: sheet?.rowIds?.[update[0]],
    col: sheet?.colIds?.[update[1]],
  };
}

/**
 * Names the cell being edited by its tab and its row and column IDs, so it
 * keeps its name when a collaborator's rows or columns move it; by its
 * indices where its tab has no IDs.
 */
export function editedCellKey(ctx: Context): string | null {
  const cell = editedCell(ctx);
  if (!cell) return null;
  return cell.row === undefined || cell.col === undefined
    ? `${cell.at[0]}:${cell.at[1]}`
    : `${cell.tab}:${cell.row}:${cell.col}`;
}

/** `cell` moved to `to` when it is the edited cell `from`, for indices kept beside the editor. */
export function followCell<T extends readonly number[] | null | undefined>(
  cell: T,
  from: readonly number[] | null | undefined,
  to: readonly number[],
): T | [number, number] {
  if (!cell || to.length !== 2 || !isEqual(cell, from) || isEqual(cell, to))
    return cell;
  return [to[0], to[1]];
}

/**
 * Indices kept beside the editor, taken while it edited the cell named `key`
 * at `at`, where they are when a later recipe writes them back: moved with
 * the edited cell when a collaborator's rows or columns moved it since.
 */
export function followEditedCell(
  ctx: Context,
  cell: readonly [number, number],
  key: string | null,
  at: readonly number[] | null | undefined,
): [number, number] {
  const now = ctx.luckysheetCellUpdate;
  const moved =
    key !== null && now && editedCellKey(ctx) === key
      ? followCell(cell, at, now)
      : cell;
  return [moved[0], moved[1]];
}

export function captureAnchors(ctx: Context): Anchors | null {
  const shown = sheetOf(ctx, ctx.currentSheetId);
  const rowIds = shown?.rowIds;
  const colIds = shown?.colIds;
  const row = (at: number): Point => ({ id: rowIds?.[at], at });
  const col = (at: number): Point => ({ id: colIds?.[at], at });
  const ranges =
    rowIds && colIds
      ? (ctx.luckysheet_select_save ?? []).map((range): RangeAnchor => {
          const at = {
            row: [range.row[0], range.row[1]],
            column: [range.column[0], range.column[1]],
            row_focus: range.row_focus ?? range.row[0],
            column_focus: range.column_focus ?? range.column[0],
          };
          return {
            range,
            at,
            rows: [row(at.row[0]), row(at.row[1])],
            cols: [col(at.column[0]), col(at.column[1])],
            focus: [row(at.row_focus), col(at.column_focus)],
          };
        })
      : [];
  const cell = editedCell(ctx);
  const editor =
    cell && cell.row !== undefined && cell.col !== undefined ? cell : null;
  if (ranges.length === 0 && !editor) return null;
  return { tab: ctx.currentSheetId, ranges, editor };
}

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(Math.max(n, lo), hi);

const DRAWN = [
  'top',
  'left',
  'width',
  'height',
  'top_move',
  'left_move',
  'width_move',
  'height_move',
] as const;

/**
 * A selection end whose row or column is gone keeps its place within the
 * grid. A range that did not move is put back as it was, drawn fields
 * included; a moved range leaves its drawn fields to be computed again.
 */
function restoreRanges(ctx: Context, ranges: RangeAnchor[]): void {
  const sheet = sheetOf(ctx, ctx.currentSheetId);
  if (ranges.length === 0 || !sheet?.rowIds || !sheet.colIds) return;
  const rowAt = new Map(sheet.rowIds.map((id, i) => [id, i]));
  const colAt = new Map(sheet.colIds.map((id, i) => [id, i]));
  const find = (p: Point, at: Map<string, number>) => {
    const i = p.id === undefined ? undefined : at.get(p.id);
    return i ?? (at.size === 0 ? 0 : Math.min(p.at, at.size - 1));
  };
  const next = ranges.map((a): Selection => {
    const r = [find(a.rows[0], rowAt), find(a.rows[1], rowAt)];
    const c = [find(a.cols[0], colAt), find(a.cols[1], colAt)];
    const row = [Math.min(...r), Math.max(...r)];
    const column = [Math.min(...c), Math.max(...c)];
    const at: Position = {
      row,
      column,
      row_focus: clamp(find(a.focus[0], rowAt), row[0], row[1]),
      column_focus: clamp(find(a.focus[1], colAt), column[0], column[1]),
    };
    if (isEqual(at, a.at)) return a.range;
    const moved: Selection = { ...a.range, ...at };
    for (const key of DRAWN) delete moved[key];
    return moved;
  });
  if (!isEqual(ctx.luckysheet_select_save, next))
    ctx.luckysheet_select_save = next;
}

/** The editor follows its cell on its own tab; an editor whose cell is gone is closed through the engine's cancel. */
function restoreEditor(ctx: Context, editor: EditedCell): void {
  const sheet = sheetOf(ctx, editor.tab);
  if (!sheet?.rowIds || !sheet.colIds) return;
  const row = sheet.rowIds.indexOf(editor.row!);
  const col = sheet.colIds.indexOf(editor.col!);
  if (row < 0 || col < 0) {
    cancelNormalSelected(ctx);
    return;
  }
  const next = [row, col];
  if (isEqual(next, ctx.luckysheetCellUpdate)) return;
  ctx.luckysheetCellUpdate = next;
  ctx.formulaCache.arrowSessionCell = followCell(
    ctx.formulaCache.arrowSessionCell,
    editor.at,
    next,
  );
}

/** Puts the selection and the open editor back on the rows and columns they were on. */
export function restoreAnchors(ctx: Context, anchors: Anchors | null): void {
  if (!anchors) return;
  if (ctx.currentSheetId === anchors.tab) restoreRanges(ctx, anchors.ranges);
  if (anchors.editor) restoreEditor(ctx, anchors.editor);
}

/**
 * A recipe that closes the cell editor again each time React runs it, when
 * its first run closed it. The engine's cancel also resets formula state kept
 * outside the draft, so a later run would no longer see the formula's own tab
 * and could leave the editor open on another tab's cell.
 */
export function closingAgain(
  recipe: (ctx: Context) => void,
): (ctx: Context) => void {
  let closed = false;
  return (ctx) => {
    if (closed && ctx.luckysheetCellUpdate?.length) cancelNormalSelected(ctx);
    const open = !!ctx.luckysheetCellUpdate?.length;
    recipe(ctx);
    if (open && !ctx.luckysheetCellUpdate?.length) closed = true;
  };
}
