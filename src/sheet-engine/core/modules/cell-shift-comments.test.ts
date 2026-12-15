/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  applyYdocCommentAnchors,
  writeCommentAnchorsToYdoc,
} from '../../../editor/utils/comment-anchors-ydoc';
import {
  commentKeyMovesById,
  remapCommentAnchors,
} from '../../../editor/utils/remap-comment-anchors';
import { defaultContext } from '../context';
import { deleteCellsShift, insertCellsShift } from './cell-shift';

// Insert and delete cells with shift moved the cells but not their comment
// threads, so a moved cell's marker opened no thread.

const ROWS = 8;
const COLS = 10;

/**
 * Runs a shift with a thread on each given cell, handling each anchor move as
 * the editor does: the host's comments stay as they were, and positions go
 * through the Yjs anchor map. Returns thread → its cell, or `detached`.
 */
const shift = (
  run: (ctx: any) => void,
  cells: Array<[number, number]>,
): Record<string, string> => {
  const ctx: any = defaultContext({} as any);
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Sheet1',
      order: 0,
      status: 1,
      data: Array.from({ length: ROWS }, () => Array(COLS).fill(null)),
      config: {},
      row: ROWS,
      column: COLS,
    },
  ];
  ctx.currentSheetId = 's1';
  const host: Record<string, { id: string; key: string }> = {};
  for (const [r, c] of cells)
    host[`s1_${r}_${c}`] = { id: `${r},${c}`, key: `s1_${r}_${c}` };
  const ydoc = new Y.Doc();
  ctx.hooks = {
    afterCommentAnchorMove: (move: any) => {
      const current = applyYdocCommentAnchors(host, ydoc, 'd1');
      const remapped = remapCommentAnchors(current, move);
      writeCommentAnchorsToYdoc({
        ydoc,
        dsheetId: 'd1',
        commentsData: remapped,
        keyMoves: commentKeyMovesById(current, remapped),
      });
    },
  };

  run(ctx);
  const comments = applyYdocCommentAnchors(host, ydoc, 'd1');

  return Object.fromEntries(
    Object.values(comments).map(({ id, key }) => [
      id,
      key.startsWith('WITHOUT_CELL_')
        ? 'detached'
        : key.split('_').slice(1).join(','),
    ]),
  );
};

/** Cells along row 0 at these columns. */
const inRow = (...cols: number[]) => cols.map((c): [number, number] => [0, c]);
/** Cells down column 0 at these rows. */
const inColumn = (...rows: number[]) =>
  rows.map((r): [number, number] => [r, 0]);

describe('comment threads under insert and delete cells with shift', () => {
  it('insert, shift right: threads at and after the selection move; one pushed off the sheet is detached', () => {
    const threads = shift(
      (ctx) => insertCellsShift(ctx, 'right', { row: [0, 0], column: [2, 3] }),
      [...inRow(1, 2, 7, 9), [1, 2]],
    );
    expect(threads).toEqual({
      '0,1': '0,1',
      '0,2': '0,4',
      '0,7': '0,9',
      '0,9': 'detached',
      '1,2': '1,2',
    });
  });

  it('insert, shift down: threads move with their cells', () => {
    const threads = shift(
      (ctx) => insertCellsShift(ctx, 'down', { row: [2, 3], column: [0, 0] }),
      [...inColumn(1, 2, 5, 7), [2, 1]],
    );
    expect(threads).toEqual({
      '1,0': '1,0',
      '2,0': '4,0',
      '5,0': '7,0',
      '7,0': 'detached',
      '2,1': '2,1',
    });
  });

  it('delete, shift left: threads on deleted cells are detached, later ones move', () => {
    const threads = shift(
      (ctx) => deleteCellsShift(ctx, 'left', { row: [0, 0], column: [2, 3] }),
      [...inRow(1, 2, 3, 4, 9), [1, 3]],
    );
    expect(threads).toEqual({
      '0,1': '0,1',
      '0,2': 'detached',
      '0,3': 'detached',
      '0,4': '0,2',
      '0,9': '0,7',
      '1,3': '1,3',
    });
  });

  it('delete, shift up: threads on deleted cells are detached, later ones move', () => {
    const threads = shift(
      (ctx) => deleteCellsShift(ctx, 'up', { row: [2, 3], column: [0, 0] }),
      inColumn(2, 3, 4, 7),
    );
    expect(threads).toEqual({
      '2,0': 'detached',
      '3,0': 'detached',
      '4,0': '2,0',
      '7,0': '5,0',
    });
  });

  // Fewer cells remain after the selection than are deleted, so the moved
  // block does not cover every deleted cell.
  it('delete, shift left, near the last column: every deleted cell loses its thread', () => {
    const threads = shift(
      (ctx) => deleteCellsShift(ctx, 'left', { row: [0, 0], column: [6, 8] }),
      inRow(6, 7, 8, 9),
    );
    expect(threads).toEqual({
      '0,6': 'detached',
      '0,7': 'detached',
      '0,8': 'detached',
      '0,9': '0,6',
    });
  });

  it('delete, shift up, through the last row: every deleted cell loses its thread', () => {
    const threads = shift(
      (ctx) => deleteCellsShift(ctx, 'up', { row: [6, 7], column: [0, 0] }),
      inColumn(5, 6, 7),
    );
    expect(threads).toEqual({
      '5,0': '5,0',
      '6,0': 'detached',
      '7,0': 'detached',
    });
  });

  it('insert, shift right, near the last column: no thread is left on an inserted cell', () => {
    const threads = shift(
      (ctx) => insertCellsShift(ctx, 'right', { row: [0, 0], column: [7, 8] }),
      inRow(7, 8, 9),
    );
    expect(threads).toEqual({
      '0,7': '0,9',
      '0,8': 'detached',
      '0,9': 'detached',
    });
  });
});
