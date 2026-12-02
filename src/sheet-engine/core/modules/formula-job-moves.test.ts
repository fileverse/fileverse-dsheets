/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enablePatches, produceWithPatches, setAutoFreeze } from 'immer';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { deleteCellsShift, insertCellsShift } from './cell-shift';
import { applyHistoryPatches } from './history-apply';
import { onCellsMoveEnd } from './moveCells';
import { deleteRowCol, insertRowCol } from './rowcol';
import {
  execFunctionGroup,
  groupValuesRefresh,
  runFormulaEvalChunk,
} from './formula';

enablePatches();
// The job runs on the edited state, as the Workbook runs it on a draft.
setAutoFreeze(false);

const fakeDocument = { getElementById: () => null, querySelector: () => null };

beforeAll(() => {
  loadLocale('en');
  vi.stubGlobal('document', fakeDocument);
});
afterAll(() => vi.unstubAllGlobals());

// TEC-3426: drag-move, cell shifts and undo/redo of a row edit also move cells
// while a background formula job is pending.

const ROWS = 30;
const FORMULAS = 20;

/**
 * A holds 1..20; column `col` (B unless given) holds =A{n}*{n}, so a formula
 * names the row it started on.
 */
const makeCtx = (col = 1) => {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  const data = Array.from({ length: ROWS }, () => Array(6).fill(null));
  const calcChain: any[] = [];
  for (let r = 0; r < FORMULAS; r += 1) {
    data[r][0] = { v: r + 1, m: String(r + 1), ct: { fa: 'General', t: 'n' } };
    data[r][col] = { f: `=A${r + 1}*${r + 1}` };
    calcChain.push({ r, c: col, id: 's1' });
  }
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Sheet1',
      order: 0,
      status: 1,
      data,
      config: {},
      calcChain,
      row: ROWS,
      column: 6,
    },
  ];
  ctx.currentSheetId = 's1';
  ctx.config = ctx.luckysheetfile[0].config;
  ctx.hooks = {};
  ctx.luckysheet_select_save = [
    { row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 },
  ];
  return ctx;
};

const startJob = (ctx: any) => {
  execFunctionGroup(
    ctx,
    null as any,
    null as any,
    null,
    undefined,
    undefined,
    true,
  );
  expect(ctx.formulaAsyncEval).not.toBeNull();
  // Part of the job has run.
  runFormulaEvalChunk(ctx, ctx.formulaAsyncEval, 5);
  groupValuesRefresh(ctx);
};

const drain = (ctx: any) => {
  while (ctx.formulaAsyncEval) {
    if (runFormulaEvalChunk(ctx, ctx.formulaAsyncEval, 7)) {
      ctx.formulaAsyncEval = null;
      ctx.isFormulaCalculating = false;
    }
    groupValuesRefresh(ctx);
  }
  groupValuesRefresh(ctx);
};

/**
 * What is wrong with the sheet: a formula whose value is not what its own text
 * gives now, a formula lost, or one that appears twice.
 */
const problems = (ctx: any, expected = FORMULAS) => {
  const data = ctx.luckysheetfile[0].data;
  const bad: string[] = [];
  const seen: string[] = [];
  data.forEach((row: any[], r: number) => {
    row.forEach((cell: any, c: number) => {
      if (cell?.f == null) return;
      seen.push(cell.f);
      const m = /^=A(\d+)\*(\d+)$/.exec(cell.f);
      if (!m) {
        bad.push(`${r},${c}: ${cell.f}`);
        return;
      }
      const want = (data[Number(m[1]) - 1]?.[0]?.v ?? 0) * Number(m[2]);
      if (cell.v !== want)
        bad.push(`${r},${c}: ${cell.f} shows ${cell.v}, wants ${want}`);
    });
  });
  if (seen.length !== expected) bad.push(`${seen.length} formulas`);
  if (new Set(seen).size !== seen.length) bad.push('duplicate formulas');
  return bad;
};

const range = (r1: number, r2: number, c1: number, c2: number) => ({
  row: [r1, r2],
  column: [c1, c2],
});

describe('cell shift while a job is pending', () => {
  it('insert cells, shift down', () => {
    const ctx = makeCtx();
    startJob(ctx);
    insertCellsShift(ctx, 'down', range(8, 8, 1, 1));
    drain(ctx);
    expect(problems(ctx)).toEqual([]);
  });

  it('insert cells, shift right', () => {
    const ctx = makeCtx();
    startJob(ctx);
    insertCellsShift(ctx, 'right', range(8, 12, 1, 1));
    drain(ctx);
    expect(problems(ctx)).toEqual([]);
  });

  it('delete cells, shift up', () => {
    const ctx = makeCtx();
    startJob(ctx);
    deleteCellsShift(ctx, 'up', range(8, 8, 1, 1));
    drain(ctx);
    expect(problems(ctx, FORMULAS - 1)).toEqual([]);
  });

  it('delete cells, shift left', () => {
    const ctx = makeCtx(2);
    startJob(ctx);
    deleteCellsShift(ctx, 'left', range(8, 12, 1, 1));
    drain(ctx);
    expect(problems(ctx)).toEqual([]);
  });
});

const CELL = 20;
const dragTo = (ctx: any, from: [number, number], to: [number, number]) => {
  ctx.rowHeaderWidth = 0;
  ctx.columnHeaderHeight = 0;
  ctx.toolbarHeight = 0;
  ctx.calculatebarHeight = 0;
  ctx.visibledatarow = Array.from({ length: ROWS }, (_, i) => (i + 1) * CELL);
  ctx.visibledatacolumn = Array.from({ length: 6 }, (_, i) => (i + 1) * CELL);
  ctx.luckysheet_select_save = [
    {
      row: [from[0], from[0]],
      column: [from[1], from[1]],
      row_focus: from[0],
      column_focus: from[1],
    },
  ];
  ctx.luckysheet_cell_selected_move = true;
  ctx.luckysheet_cell_selected_move_index = from;
  const container: any = {
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: 10000,
      height: 10000,
    }),
    ownerDocument: fakeDocument,
    querySelector: () => null,
  };
  const scroll: any = { scrollLeft: 0, scrollTop: 0 };
  const e: any = {
    pageX: to[1] * CELL + CELL / 2,
    pageY: to[0] * CELL + CELL / 2,
  };
  onCellsMoveEnd(ctx, {} as any, e, scroll, scroll, container);
};

describe('drag-move while a job is pending', () => {
  it('a pending formula dragged away is computed where it lands', () => {
    const ctx = makeCtx();
    startJob(ctx);
    dragTo(ctx, [14, 1], [24, 3]);
    expect(ctx.luckysheetfile[0].data[24][3]?.f).toBe('=A15*15');
    drain(ctx);
    expect(ctx.luckysheetfile[0].data[14][1]?.f).toBeUndefined();
    expect(problems(ctx)).toEqual([]);
  });

  it('a formula dropped onto a pending one replaces it', () => {
    const ctx = makeCtx();
    startJob(ctx);
    dragTo(ctx, [2, 1], [14, 1]);
    drain(ctx);
    expect(ctx.luckysheetfile[0].data[14][1]?.f).toBe('=A3*3');
    expect(problems(ctx, FORMULAS - 1)).toEqual([]);
  });
});

/** Runs an edit the way the Workbook records it, giving the patches to undo it. */
const recorded = (ctx: any, edit: (draft: any) => void) =>
  (produceWithPatches as any)(ctx, edit) as [any, any[], any[]];

const sheetPatches = (patches: any[]) =>
  patches.filter((p) => p.path[0] === 'luckysheetfile');

describe('undo and redo of a row edit while a job is pending', () => {
  const edits = {
    insert: (d: any) =>
      insertRowCol(d, {
        type: 'row',
        index: 3,
        count: 1,
        direction: 'lefttop',
        id: 's1',
      }),
    delete: (d: any) =>
      deleteRowCol(d, { type: 'row', start: 3, end: 3, id: 's1' }),
  };

  for (const [name, edit] of Object.entries(edits)) {
    const formulas = name === 'delete' ? FORMULAS - 1 : FORMULAS;

    it(`undo of a row ${name}`, () => {
      const [after, , inverse] = recorded(makeCtx(), edit);
      startJob(after);
      const undone: any = applyHistoryPatches(after, sheetPatches(inverse));
      drain(undone);
      expect(problems(undone)).toEqual([]);
    });

    it(`redo of a row ${name}`, () => {
      const before = makeCtx();
      const [, patches] = recorded(makeCtx(), edit);
      startJob(before);
      const redone: any = applyHistoryPatches(before, sheetPatches(patches));
      drain(redone);
      expect(problems(redone, formulas)).toEqual([]);
    });
  }

  it('without a job, undo starts none', () => {
    const [after, , inverse] = recorded(makeCtx(), edits.insert);
    const undone: any = applyHistoryPatches(after, sheetPatches(inverse));
    expect(undone.formulaAsyncEval ?? null).toBeNull();
  });
});
