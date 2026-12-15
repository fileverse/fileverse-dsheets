/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { defaultContext } from '../../sheet-engine/core/context';
import {
  deleteCellsShift,
  insertCellsShift,
} from '../../sheet-engine/core/modules/cell-shift';
import {
  deleteRowCol,
  insertRowCol,
} from '../../sheet-engine/core/modules/rowcol';
import {
  type AnchorAction,
  notifyCommentAnchorMove,
  runWithAnchorMoves,
} from '../../sheet-engine/core/utils/comment-anchor-move';
import { applyCommentAnchorMove } from './comment-anchor-history';
import {
  applyYdocCommentAnchors,
  getCommentAnchorsYMap,
} from './comment-anchors-ydoc';
import { remapCommentAnchors } from './remap-comment-anchors';

const ROWS = 8;
const COLS = 8;

type Host = Record<string, { id: string; key: string }>;

/** An engine with a thread on each cell, wired to the hook as the editor is. */
const setup = (cells: string[]) => {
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
  const ydoc = new Y.Doc();
  let host: Host = Object.fromEntries(
    cells.map((cell) => [`s1_${cell}`, { id: cell, key: `s1_${cell}` }]),
  );
  // A host that keeps its own keys, as the demo does.
  const onCellPositionsChanged = vi.fn((move) => {
    host = remapCommentAnchors(host, move);
  });
  ctx.hooks = {
    afterCommentAnchorMove: (move: any) =>
      applyCommentAnchorMove({
        ydoc,
        dsheetId: 'd1',
        commentsData: host,
        move,
        onCellPositionsChanged,
      }),
  };

  let action: AnchorAction = { restores: [], done: false };
  const short = (key: string) =>
    key.startsWith('WITHOUT_CELL_') ? 'detached' : key.slice('s1_'.length);
  return {
    ctx,
    ydoc,
    map: getCommentAnchorsYMap(ydoc, 'd1'),
    run(op: (c: any) => void) {
      action = { restores: [], done: false };
      runWithAnchorMoves(action, () => op(ctx));
    },
    /** What React does when it runs the same state updater again. */
    rerun(op: (c: any) => void) {
      runWithAnchorMoves(action, () => op(ctx));
    },
    undo: () => [...action.restores].reverse().forEach((r) => r('undo')),
    redo: () => action.restores.forEach((r) => r('redo')),
    /** thread → the cell the editor shows it on. */
    shown: () =>
      Object.fromEntries(
        Object.values(applyYdocCommentAnchors(host, ydoc, 'd1')).map(
          ({ id, key }) => [id, short(key!)],
        ),
      ),
    /** thread → the cell the host's own key names. */
    hosted: () =>
      Object.fromEntries(
        Object.values(host).map(({ id, key }) => [id, short(key)]),
      ),
  };
};

const at = (row: number, column: number) => ({
  row: [row, row] as [number, number],
  column: [column, column] as [number, number],
});

const move = (m: object) => (ctx: any) =>
  notifyCommentAnchorMove(ctx, { sheetId: 's1', ...m } as any);

describe('comment threads under v1 undo and redo', () => {
  it.each([
    {
      name: 'insert cells, shift right',
      op: (d: any) => insertCellsShift(d, 'right', at(1, 1)),
      after: '1_2',
    },
    {
      name: 'insert cells, shift down',
      op: (d: any) => insertCellsShift(d, 'down', at(1, 1)),
      after: '2_1',
    },
    {
      name: 'delete cells, shift left',
      op: (d: any) => deleteCellsShift(d, 'left', at(1, 1)),
      after: 'detached',
    },
    {
      name: 'delete cells, shift up',
      op: (d: any) => deleteCellsShift(d, 'up', at(1, 1)),
      after: 'detached',
    },
    {
      name: 'insert row',
      op: (d: any) =>
        insertRowCol(d, {
          type: 'row',
          index: 1,
          count: 1,
          direction: 'lefttop',
          id: 's1',
        }),
      after: '2_1',
    },
    {
      name: 'insert column',
      op: (d: any) =>
        insertRowCol(d, {
          type: 'column',
          index: 1,
          count: 1,
          direction: 'lefttop',
          id: 's1',
        }),
      after: '1_2',
    },
    {
      name: 'delete row',
      op: (d: any) =>
        deleteRowCol(d, { type: 'row', start: 1, end: 1, id: 's1' }),
      after: 'detached',
    },
    {
      name: 'delete column',
      op: (d: any) =>
        deleteRowCol(d, { type: 'column', start: 1, end: 1, id: 's1' }),
      after: 'detached',
    },
    {
      name: 'row drag',
      op: move({ type: 'row', indexMap: { 1: 4, 2: 1, 3: 2, 4: 3 } }),
      after: '4_1',
    },
    {
      name: 'column drag',
      op: move({ type: 'column', indexMap: { 1: 3, 2: 1, 3: 2 } }),
      after: '1_3',
    },
    {
      name: 'cell drag',
      op: move({ type: 'cells', source: at(1, 1), target: at(3, 3) }),
      after: '3_3',
    },
  ])('$name: undo and redo move the thread with its cell', ({ op, after }) => {
    const sheet = setup(['1_1']);
    sheet.run(op);
    expect(sheet.shown()).toEqual({ '1_1': after });
    sheet.undo();
    expect(sheet.shown()).toEqual({ '1_1': '1_1' });
    expect(sheet.hosted()).toEqual({ '1_1': '1_1' });
    sheet.redo();
    expect(sheet.shown()).toEqual({ '1_1': after });
    expect(sheet.hosted()).toEqual({ '1_1': after });
  });

  it('a thread a cell drag lands on is detached, and reattaches on undo', () => {
    const sheet = setup(['1_1', '3_3']);
    sheet.run(move({ type: 'cells', source: at(1, 1), target: at(3, 3) }));
    expect(sheet.shown()).toEqual({ '1_1': '3_3', '3_3': 'detached' });
    sheet.undo();
    expect(sheet.shown()).toEqual({ '1_1': '1_1', '3_3': '3_3' });
    expect(sheet.hosted()).toEqual({ '1_1': '1_1', '3_3': '3_3' });
  });

  it('leaves no anchor under a cell key that a new thread there would follow', () => {
    const sheet = setup(['1_1']);
    sheet.run((d) => insertCellsShift(d, 'right', at(1, 1)));
    sheet.undo();
    expect(sheet.map.has('s1_1_1')).toBe(false);
  });

  it('leaves a thread where someone else has since moved it', () => {
    const sheet = setup(['1_1']);
    sheet.run((d) => insertCellsShift(d, 'right', at(1, 1)));
    sheet.map.set('1_1', 's1_5_5');
    sheet.undo();
    expect(sheet.shown()).toEqual({ '1_1': '5_5' });
    expect(sheet.hosted()).toEqual({ '1_1': '1_2' });
  });

  it('gives no restore for a move that touches no thread', () => {
    const sheet = setup(['1_1']);
    const action: AnchorAction = { restores: [], done: false };
    runWithAnchorMoves(action, () =>
      insertCellsShift(sheet.ctx, 'right', at(5, 5)),
    );
    expect(action.restores).toEqual([]);
  });

  // Writing the anchors re-stamps the markers at once, which runs a recipe
  // inside the one still collecting.
  it('keeps collecting after a recipe nested in the hook has finished', () => {
    const sheet = setup(['1_1']);
    const hook = sheet.ctx.hooks.afterCommentAnchorMove;
    sheet.ctx.hooks.afterCommentAnchorMove = (m: any) => {
      const restore = hook(m);
      runWithAnchorMoves(null, () => {});
      return restore;
    };
    sheet.run((d) => insertCellsShift(d, 'right', at(1, 1)));
    sheet.undo();
    expect(sheet.shown()).toEqual({ '1_1': '1_1' });
  });

  it('moves the threads once when React runs the recipe again', () => {
    const sheet = setup(['1_1']);
    const drag = move({ type: 'column', indexMap: { 1: 2, 2: 1 } });
    sheet.run(drag);
    sheet.rerun(drag);
    expect(sheet.shown()).toEqual({ '1_1': '1_2' });
    expect(sheet.hosted()).toEqual({ '1_1': '1_2' });
    sheet.undo();
    expect(sheet.shown()).toEqual({ '1_1': '1_1' });
  });
});
