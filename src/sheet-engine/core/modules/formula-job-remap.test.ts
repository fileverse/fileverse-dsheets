/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { deleteRowCol, insertRowCol } from './rowcol';
import { sortSelection } from './sort';
import {
  execFunctionGroup,
  groupValuesRefresh,
  runFormulaEvalChunk,
} from './formula';

beforeAll(() => loadLocale('en'));

// TEC-3426: a local insert, delete or sort while a background formula job is
// pending left the job's remaining cells at their old positions, so formulas
// and values were written one row off.

const ROWS = 30;
const FORMULAS = 20; // above FORMULA_ASYNC_EVAL_THRESHOLD (15)

/**
 * Column A holds the numbers 1..FORMULAS; column B holds =A{n}*{n} on each
 * row. The constant travels with the row, so a formula moved by an edit no
 * longer matches the text of the position it left.
 */
const makeCtx = () => {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  const data = Array.from({ length: ROWS }, () => Array(4).fill(null));
  const calcChain: any[] = [];
  for (let r = 0; r < FORMULAS; r += 1) {
    data[r][0] = { v: r + 1, m: String(r + 1), ct: { fa: 'General', t: 'n' } };
    data[r][1] = { f: `=A${r + 1}*${r + 1}` };
    calcChain.push({ r, c: 1, id: 's1' });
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
      column: 4,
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

/** Starts the background job without running any chunk of it. */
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
};

/** Runs the job to the end, flushing queued values after each chunk as the Workbook does. */
const drain = (ctx: any, chunk = 7) => {
  while (ctx.formulaAsyncEval) {
    const job = ctx.formulaAsyncEval;
    if (runFormulaEvalChunk(ctx, job, chunk)) {
      ctx.formulaAsyncEval = null;
      ctx.isFormulaCalculating = false;
    }
    groupValuesRefresh(ctx);
  }
  groupValuesRefresh(ctx);
};

const cell = (ctx: any, r: number, c: number) =>
  ctx.luckysheetfile[0].data[r]?.[c];

/**
 * Every formula in column B must read A on its own row, and its constant
 * must equal the number beside it (they started on the same row and moved
 * together); anything else was written to the wrong row.
 */
const consistent = (ctx: any) => {
  const bad: string[] = [];
  ctx.luckysheetfile[0].data.forEach((row: any[], r: number) => {
    const b = row?.[1];
    if (b?.f == null) return;
    const a = row[0]?.v;
    const m = /^=A(\d+)\*(\d+)$/.exec(b.f);
    if (
      typeof a !== 'number' ||
      !m ||
      Number(m[1]) !== r + 1 ||
      Number(m[2]) !== a
    )
      bad.push(`row ${r + 1}: A=${a} f=${b.f}`);
    else if (b.v !== a * Number(m[2]))
      bad.push(`row ${r + 1}: A=${a} B=${b.v} f=${b.f}`);
  });
  return bad;
};

describe('a local row edit while a background formula job is pending', () => {
  it('insert above the pending formulas: every value lands on its own row', () => {
    const ctx = makeCtx();
    startJob(ctx);
    // Part of the job has run already.
    runFormulaEvalChunk(ctx, ctx.formulaAsyncEval, 5);
    groupValuesRefresh(ctx);

    insertRowCol(ctx, {
      type: 'row',
      index: 2,
      count: 1,
      direction: 'lefttop',
      id: 's1',
    });
    drain(ctx);

    expect(consistent(ctx)).toEqual([]);
    expect(cell(ctx, 2, 1)?.f).toBeUndefined();
    expect(cell(ctx, 3, 1)?.v).toBe(3 * 3);
    expect(cell(ctx, FORMULAS, 1)?.v).toBe(FORMULAS * FORMULAS);
  });

  it('delete a row among the pending formulas: the rest land on their own rows', () => {
    const ctx = makeCtx();
    startJob(ctx);
    runFormulaEvalChunk(ctx, ctx.formulaAsyncEval, 5);
    groupValuesRefresh(ctx);

    deleteRowCol(ctx, { type: 'row', start: 10, end: 10, id: 's1' });
    drain(ctx);

    expect(consistent(ctx)).toEqual([]);
    expect(cell(ctx, 10, 1)?.v).toBe(12 * 12);
    expect(cell(ctx, FORMULAS - 1, 1)).toBeFalsy();
    expect(cell(ctx, FORMULAS - 2, 1)?.v).toBe(FORMULAS * FORMULAS);
  });

  it('sort over the pending formulas (the sort starts a job of its own): every value lands on its own row', () => {
    const ctx = makeCtx();
    startJob(ctx);
    runFormulaEvalChunk(ctx, ctx.formulaAsyncEval, 5);
    groupValuesRefresh(ctx);

    ctx.luckysheet_select_save = [
      { row: [0, FORMULAS - 1], column: [0, 1], row_focus: 0, column_focus: 0 },
    ];
    sortSelection(ctx, false, 0);
    drain(ctx);

    expect(consistent(ctx)).toEqual([]);
    expect(cell(ctx, 0, 0)?.v).toBe(FORMULAS);
    expect(cell(ctx, 0, 1)?.v).toBe(FORMULAS * FORMULAS);
  });

  it('a job whose pending formulas were all deleted finishes', () => {
    const ctx = makeCtx();
    startJob(ctx);
    runFormulaEvalChunk(ctx, ctx.formulaAsyncEval, 5);
    groupValuesRefresh(ctx);

    deleteRowCol(ctx, { type: 'row', start: 5, end: FORMULAS - 1, id: 's1' });
    drain(ctx);

    expect(ctx.formulaAsyncEval).toBeNull();
    expect(ctx.isFormulaCalculating).toBe(false);
    expect(consistent(ctx)).toEqual([]);
  });

  it('without a job, an insert leaves the context free of one', () => {
    const ctx = makeCtx();
    insertRowCol(ctx, {
      type: 'row',
      index: 2,
      count: 1,
      direction: 'lefttop',
      id: 's1',
    });
    expect(ctx.formulaAsyncEval ?? null).toBeNull();
  });
});

describe('review follow-ups', () => {
  it('a job the edit itself starts is not shifted a second time', () => {
    const ctx = makeCtx();
    // A running total (B1 = A1, B2 = B1 + A2, ...): every formula depends on
    // the one above, so the delete's own recalculation builds a job.
    ctx.luckysheetfile[0].data.forEach((row: any[], r: number) => {
      if (row[1]?.f) row[1] = { f: r === 0 ? '=A1' : `=B${r}+A${r + 1}` };
    });
    // Settle every value first, so no job is pending before the edit.
    execFunctionGroup(
      ctx,
      null as any,
      null as any,
      null,
      undefined,
      undefined,
      true,
    );
    drain(ctx);
    expect(ctx.formulaAsyncEval ?? null).toBeNull();

    deleteRowCol(ctx, { type: 'row', start: 5, end: 5, id: 's1' });

    // The edit's own recalculation may have started a job, already at the
    // post-delete positions: each of its items must sit on a formula with
    // the same text, and the last formula row must still be in it.
    const job = ctx.formulaAsyncEval;
    expect(job).not.toBeNull();
    const rows = job.formulaRunList.map((i: any) => i.r);
    job.formulaRunList.forEach((i: any) => {
      expect(cell(ctx, i.r, i.c)?.f).toBe(i.calc_funcStr);
    });
    expect(Math.max(...rows)).toBe(FORMULAS - 2);
    drain(ctx);
    expect(ctx.formulaAsyncEval ?? null).toBeNull();
  });

  it('keeps the job and its snapshot key when the edit moved nothing', () => {
    const ctx = makeCtx();
    startJob(ctx);
    const job = ctx.formulaAsyncEval;
    const key = job.workerSnapshotKey;

    insertRowCol(ctx, {
      type: 'row',
      index: ROWS - 2,
      count: 1,
      direction: 'lefttop',
      id: 's1',
    });

    expect(ctx.formulaAsyncEval).toBe(job);
    expect(ctx.formulaAsyncEval.workerSnapshotKey).toBe(key);
  });

  it('keeps pending items of a tab that was demoted to sparse celldata', () => {
    const ctx = makeCtx();
    const s1 = ctx.luckysheetfile[0];
    const s2data = s1.data.map((row: any[]) => row.map((c) => c && { ...c }));
    ctx.luckysheetfile.push({
      id: 's2',
      name: 'Sheet2',
      order: 1,
      status: 0,
      data: s2data,
      config: {},
      calcChain: s1.calcChain.map((c: any) => ({ ...c, id: 's2' })),
      row: ROWS,
      column: 4,
    });
    startJob(ctx);
    const itemsOn = (id: string) =>
      ctx.formulaAsyncEval.formulaRunList
        .slice(ctx.formulaAsyncEval.nextIndex)
        .filter((i: any) => i.id === id).length;
    const before = itemsOn('s2');
    expect(before).toBeGreaterThan(0);

    // Demote Sheet2 the way an inactive tab is.
    const s2 = ctx.luckysheetfile[1];
    s2.celldata = s2.data.flatMap((row: any[], r: number) =>
      row.flatMap((v, c) => (v ? [{ r, c, v }] : [])),
    );
    delete s2.data;

    insertRowCol(ctx, {
      type: 'row',
      index: 2,
      count: 1,
      direction: 'lefttop',
      id: 's1',
    });

    expect(itemsOn('s2')).toBe(before);
  });
});
