import _ from 'lodash';
import type { Context } from '../context';
import type { Cell, Sheet } from '../types';
import { getSheetIndex } from '../utils';
import {
  getSheetCommentKeyPrefixes,
  notifyCommentAnchorMove,
} from '../utils/comment-anchor-move';
import {
  emitCelldataRangeDiffToYdoc,
  snapshotPersistedCelldataInRange,
} from '../utils/ydoc-celldata-changes';
import { resetFormulaDependencyIndexes } from './formula';
import { jfrefreshgrid } from './refresh';

/** A selection rectangle: `row` and `column` are [start, end]. */
export type CellShiftRange = {
  row: number[];
  column: number[];
};

type Rect = { r1: number; r2: number; c1: number; c2: number };
type Grid = (Cell | null)[][];
type Box = { row: [number, number]; column: [number, number] };
type Axis = keyof Box;

/**
 * What a shift does to the cells' positions: `lost` cells are deleted or pushed
 * off the sheet, then `count` cells from `from` along `axis` move to `to`.
 */
type Shift = {
  axis: Axis;
  lost: Box;
  from: number;
  to: number;
  count: number;
};

/**
 * Move comment threads with a shift. Lost cells are detached first: the moved
 * block need not cover them all.
 */
const notifyShift = (ctx: Context, sheetIndex: number, shift: Shift) => {
  const { axis, lost, from, to, count } = shift;
  const sheet = ctx.luckysheetfile[sheetIndex];
  const move = (source: Box, target: Box) =>
    notifyCommentAnchorMove(ctx, {
      type: 'cells',
      sheetId: String(sheet?.id ?? ctx.currentSheetId),
      sheetKeys: getSheetCommentKeyPrefixes(sheet, sheetIndex),
      source,
      target,
    });
  const along = (start: number, end: number): Box => ({
    ...lost,
    [axis]: [start, end],
  });
  // A move from past the sheet's edge brings nothing in, so it only detaches.
  const [start, end] = lost[axis];
  const size = (axis === 'row' ? sheet.row : sheet.column) ?? end + 1;
  move(along(start + size, end + size), lost);
  if (count > 0) {
    move(along(from, from + count - 1), along(to, to + count - 1));
  }
};

/**
 * Move the calc chain with the cells: the chain decides what is recalculated.
 * Entries inside the shifted block are replaced by one per formula the block
 * now holds, so deleted and pushed-off formulas drop out. The array is
 * replaced, which is what syncs the chain to Yjs.
 */
const moveCalcChain = (sheet: Sheet, id: string, data: Grid, rect: Rect) => {
  const chain = sheet.calcChain ?? [];
  const kept = chain.filter(
    ({ r, c, id: entryId }) =>
      entryId !== id ||
      r < rect.r1 ||
      r > rect.r2 ||
      c < rect.c1 ||
      c > rect.c2,
  );
  const moved: { r: number; c: number; id: string }[] = [];
  for (let r = rect.r1; r <= rect.r2; r += 1) {
    for (let c = rect.c1; c <= rect.c2; c += 1) {
      if (data[r]?.[c]?.f != null) moved.push({ r, c, id });
    }
  }
  if (kept.length === chain.length && moved.length === 0) return;
  sheet.calcChain = kept.concat(moved);
};

/**
 * Shift cells of the current sheet and write the moved block to Yjs (B6).
 * Formula references to shifted cells are not rewritten (unchanged behaviour).
 */
const shiftCells = (
  ctx: Context,
  affected: (totalRows: number, totalCols: number) => Rect,
  mutate: (data: Grid, totalRows: number, totalCols: number) => void,
  positions: (totalRows: number, totalCols: number) => Shift,
) => {
  const sheetIndex = getSheetIndex(ctx, ctx.currentSheetId);
  if (_.isNil(sheetIndex)) return;
  const sheet = ctx.luckysheetfile[sheetIndex];
  const data = sheet?.data as Grid | undefined;
  if (!data?.length || !data[0]?.length) return;
  const totalRows = sheet.row ?? data.length;
  const totalCols = sheet.column ?? data[0].length;

  const rect = affected(totalRows, totalCols);
  const before = snapshotPersistedCelldataInRange(
    data,
    rect.r1,
    rect.r2,
    rect.c1,
    rect.c2,
  );
  mutate(data, totalRows, totalCols);
  moveCalcChain(sheet, ctx.currentSheetId, data, rect);
  // Formula cells moved without being evaluated (C8), so the index still holds
  // their edges under the cells they left, and the cycle check would follow
  // them and report #CIRC! with no cycle (PR 466 round 7, K62). Drop the index,
  // not just the flag; the next full pass or the warm-up rebuilds it.
  resetFormulaDependencyIndexes(ctx);
  emitCelldataRangeDiffToYdoc(
    ctx,
    ctx.currentSheetId,
    data,
    rect.r1,
    rect.r2,
    rect.c1,
    rect.c2,
    before,
  );
  jfrefreshgrid(ctx, null, undefined);
  notifyShift(ctx, sheetIndex, positions(totalRows, totalCols));
};

/** Delete the selected cells and shift the rest left or up. */
export function deleteCellsShift(
  ctx: Context,
  direction: 'left' | 'up',
  range: CellShiftRange,
) {
  const [rowStart, rowEnd] = range.row;
  const [colStart, colEnd] = range.column;
  const rowCount = rowEnd - rowStart + 1;
  const colCount = colEnd - colStart + 1;

  shiftCells(
    ctx,
    (totalRows, totalCols) =>
      direction === 'left'
        ? { r1: rowStart, r2: rowEnd, c1: colStart, c2: totalCols - 1 }
        : { r1: rowStart, r2: totalRows - 1, c1: colStart, c2: colEnd },
    (data, totalRows, totalCols) => {
      if (direction === 'left') {
        for (let r = rowStart; r <= rowEnd; r += 1) {
          const row = data[r];
          if (!row) continue;
          row.splice(colStart, colCount);
          while (row.length < totalCols) {
            row.push(null);
          }
        }
      } else {
        for (let c = colStart; c <= colEnd; c += 1) {
          for (let r = rowStart; r <= totalRows - rowCount - 1; r += 1) {
            data[r][c] = data[r + rowCount]?.[c] ?? null;
          }
          for (let r = totalRows - rowCount; r < totalRows; r += 1) {
            data[r][c] = null;
          }
        }
      }
    },
    (totalRows, totalCols) => {
      const left = direction === 'left';
      return {
        axis: left ? 'column' : 'row',
        lost: { row: [rowStart, rowEnd], column: [colStart, colEnd] },
        from: left ? colEnd + 1 : rowEnd + 1,
        to: left ? colStart : rowStart,
        count: left ? totalCols - 1 - colEnd : totalRows - 1 - rowEnd,
      };
    },
  );
}

/** Insert empty cells at the selection and shift the rest right or down. */
export function insertCellsShift(
  ctx: Context,
  direction: 'right' | 'down',
  range: CellShiftRange,
) {
  const [rowStart, rowEnd] = range.row;
  const [colStart, colEnd] = range.column;
  const rowCount = rowEnd - rowStart + 1;
  const colCount = colEnd - colStart + 1;

  shiftCells(
    ctx,
    (totalRows, totalCols) =>
      direction === 'right'
        ? { r1: rowStart, r2: rowEnd, c1: colStart, c2: totalCols - 1 }
        : { r1: rowStart, r2: totalRows - 1, c1: colStart, c2: colEnd },
    (data, totalRows, totalCols) => {
      if (direction === 'right') {
        for (let r = rowStart; r <= rowEnd; r += 1) {
          const row = data[r];
          if (!row) continue;
          row.splice(colStart, 0, ...new Array(colCount).fill(null));
          row.length = totalCols;
        }
      } else {
        for (let c = colStart; c <= colEnd; c += 1) {
          for (let r = totalRows - 1; r >= rowStart + rowCount; r -= 1) {
            data[r][c] = data[r - rowCount]?.[c] ?? null;
          }
          for (let r = rowStart; r < rowStart + rowCount; r += 1) {
            data[r][c] = null;
          }
        }
      }
    },
    (totalRows, totalCols) => {
      const right = direction === 'right';
      const start = right ? colStart : rowStart;
      const size = right ? totalCols : totalRows;
      const inserted = right ? colCount : rowCount;
      // The last `inserted` cells from the insertion point go off the sheet.
      const off: [number, number] = [
        Math.max(start, size - inserted),
        size - 1,
      ];
      return {
        axis: right ? 'column' : 'row',
        lost: {
          row: right ? [rowStart, rowEnd] : off,
          column: right ? off : [colStart, colEnd],
        },
        from: start,
        to: start + inserted,
        count: size - start - inserted,
      };
    },
  );
}
