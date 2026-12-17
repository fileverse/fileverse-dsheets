/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultContext } from '../context';
import { loadLocale } from '../locale';
import { updateCell } from './cell';
import {
  applyWorkerFormulaChunkResults,
  execfunction,
  execFunctionGroup,
  finishFullFormulaPass,
  groupValuesRefresh,
  runFormulaEvalChunk,
} from './formula';
import { prepareFormulaText } from './formula-common';
import { clearRangeValuePassCache } from './formula-range-cache';
import { evalFormulasInSnapshot } from './formula-snapshot-eval';
import { isFormulaWorkerUnsafe } from './formula-async-eval';

// One evaluator: a result must not depend on whether the main thread or the
// formula worker computed it, or result repair would make clients overwrite
// each other's values.

beforeAll(async () => {
  await loadLocale('en');
});

const fixtures = () => {
  const data: any[][] = Array.from({ length: 10 }, () => Array(6).fill(null));
  data[0][0] = { v: 6, m: '6.00 ETH', ct: { fa: 'General', t: 'n' } };
  data[1][0] = { v: 6, m: '6.00 ETH', ct: { fa: 'General', t: 'n' } };
  data[2][0] = {
    v: 'ignored',
    ct: { t: 'inlineStr', s: [{ v: 'ab' }, { v: 'c' }] },
  };
  data[3][0] = { v: 4, m: '4', ct: { fa: 'General', t: 'n' } };
  data[4][0] = { v: 0, m: '0', ct: { fa: 'General', t: 'n' } };
  data[0][2] = { v: 5, m: 5, ct: { fa: 'General', t: 'n' } };
  data[1][2] = { v: 6, m: '6', ct: { fa: 'General', t: 'n' } };
  return data;
};

const definedNames = [
  {
    name: 'Rate',
    sheetId: 's1',
    range: {
      row: [0, 0] as [number, number],
      column: [0, 0] as [number, number],
    },
  },
  {
    name: 'Coins',
    sheetId: 's1',
    range: {
      row: [0, 1] as [number, number],
      column: [0, 0] as [number, number],
    },
  },
];

function makeCtx(data: any[][], calcChain: any[] = []) {
  const ctx: any = defaultContext({
    globalCache: { undoList: [], redoList: [] },
    cellInput: { current: null },
    fxInput: { current: null },
    canvas: { current: null },
    cellArea: { current: null },
    workbookContainer: { current: null },
  } as any);
  ctx.luckysheetfile = [
    {
      id: 's1',
      name: 'Sheet1',
      order: 0,
      status: 1,
      data,
      config: {},
      calcChain,
    },
  ];
  ctx.currentSheetId = 's1';
  ctx.config = ctx.luckysheetfile[0].config;
  ctx.hooks = {};
  ctx.definedNames = definedNames;
  return ctx;
}

function mainResults(formulas: string[]) {
  const ctx = makeCtx(fixtures());
  return formulas.map(
    (formula, i) =>
      execfunction(ctx, formula, 8 + i, 5, 's1', undefined, false, true)[1],
  );
}

function workerOutput(formulas: string[]) {
  return evalFormulasInSnapshot({
    sheets: [{ id: 's1', name: 'Sheet1', data: fixtures() } as any],
    execFunctionGlobalData: {},
    definedNames,
    formulas: formulas.map(
      (formula, i) =>
        ({ r: 8 + i, c: 5, id: 's1', calc_funcStr: formula }) as any,
    ),
  });
}

function workerResults(formulas: string[]) {
  return workerOutput(formulas).results.map((result) => result.v);
}

describe("the formula worker gives the main thread's results", () => {
  for (const [what, formula] of [
    ['an error', '=A4/A5'],
    ['an unknown function', '=NOSUCHFUNCTION(1)'],
    ['a sum of crypto amounts', '=SUM(A1:A2)'],
    ['a sum of crypto amounts over a named range', '=SUM(Coins)'],
    ['a range holding a cell whose display value is a number', '=SUM(C1:C2)'],
    ['inline rich text read as text', '=A3'],
    ['a text test on inline rich text', '=ISTEXT(A3)'],
    ['date arithmetic on TODAY()', '=TODAY()+1'],
    ['a dotted function name', '=WORKDAY.INTL(DATE(2024,1,1),5)'],
    ['a formula holding #REF!', '=A4+#REF!'],
    ['a formula missing its closing bracket', '=SUM(A4,1'],
    ['a function returning a date', '=DATE(2024,1,2)'],
    ['plain arithmetic', '=A4*2+1'],
  ] as const)
    it(what, () => {
      expect(workerResults([formula])).toEqual(mainResults([formula]));
    });

  // E1 is empty: both evaluators read it as blank, as Google Sheets does.
  for (const [what, formula, expected] of [
    ['ISBLANK of an empty cell', '=ISBLANK(E1)', true],
    ['LEN of an empty cell', '=LEN(E1)', 0],
    ['ISNUMBER of an empty cell', '=ISNUMBER(E1)', false],
    ['ISDATE of an empty cell', '=ISDATE(E1)', false],
    ['an empty cell added to', '=E1+1', 1],
    ['an empty cell joined to text', '=E1&"x"', 'x'],
    ['an empty cell equal to empty text', '=E1=""', true],
    ['an empty cell equal to zero', '=E1=0', true],
    ['ISBLANK of a real zero', '=ISBLANK(A5)', false],
    ['TYPE of an empty cell', '=TYPE(E1)', 1],
    ['YEAR of an empty cell', '=YEAR(E1)', 1899],
    ['UPPER of an empty cell', '=UPPER(E1)', ''],
    ['MAX of an empty cell and -1', '=MAX(E1,-1)', -1],
    ['AND of an empty cell and TRUE', '=AND(E1,TRUE)', true],
  ] as const)
    it(`${what}: both evaluators show ${JSON.stringify(expected)}`, () => {
      expect(mainResults([formula])).toEqual([expected]);
      expect(workerResults([formula])).toEqual([expected]);
    });

  it('a formula after a crypto sum carries no crypto suffix of its own', () => {
    const formulas = ['=SUM(A1:A2)', '=A4*2+1'];
    expect(mainResults(formulas)).toEqual(['12.00 ETH', 9]);
    expect(workerResults(formulas)).toEqual(mainResults(formulas));
  });
});

describe('a single-cell reference to a crypto cell carries its unit', () => {
  // A1 and A2 show "6.00 ETH"; A4 is a plain 4; C1 holds a number in `m`.
  for (const [what, formula, expected] of [
    ['a bare reference', '=A1', '6.00 ETH'],
    ['arithmetic on it', '=A1*2', '12.00 ETH'],
    ['arithmetic with a plain cell', '=A1+A4', '10.00 ETH'],
    ['two crypto cells added', '=A1+A2', '12.00 ETH'],
    ['an absolute reference', '=$A$1*2', '12.00 ETH'],
    ['a range of one crypto cell', '=SUM(A1:A1)', '6.00 ETH'],
    ['plain cells carry no unit', '=A4*2+1', 9],
    ['a cell whose display value is a number', '=C1+C2', 11],
  ] as const)
    it(`${what}: both evaluators show ${JSON.stringify(expected)}`, () => {
      expect(mainResults([formula])).toEqual([expected]);
      expect(workerResults([formula])).toEqual([expected]);
    });

  // A1 shows "6.00 ETH": a result that is not a number takes no unit.
  for (const [what, formula, expected] of [
    ['a text from a test on it', '=IF(A1>5,"big","small")', 'big'],
    ['a text joined to it', '="Total: "&A1', 'Total: 6'],
    ['an empty text', '=IF(A1>5,"","x")', ''],
    ['a text beside a crypto sum', '=IF(SUM(A1:A2)>5,"big","small")', 'big'],
  ] as const)
    it(`${what}: both evaluators show ${JSON.stringify(expected)}`, () => {
      expect(mainResults([formula])).toEqual([expected]);
      expect(workerResults([formula])).toEqual([expected]);
    });

  for (const [what, formula, expected] of [
    ['a condition on a crypto cell', '=IF(A1>0,1,0)', 1],
    ['a count over crypto cells', '=COUNT(A1:A2)', 2],
    ['a ratio of two crypto cells', '=A1/A2', 1],
    ['a division keeps two decimals', '=A1/4', '1.50 ETH'],
    ['a range then a reference', '=SUM(A4:A4)+A1', '10.00 ETH'],
    ['a reference then a range', '=A1+SUM(A4:A4)', '10.00 ETH'],
    ['a single-cell name', '=Rate*2', '12.00 ETH'],
  ] as const)
    it(`${what}: both evaluators show ${JSON.stringify(expected)}`, () => {
      expect(mainResults([formula])).toEqual([expected]);
      expect(workerResults([formula])).toEqual([expected]);
    });

  // D1 shows BTC, D2 ETH, D3 is ordinary text that holds "SOL".
  const mixedFixtures = () => {
    const data = fixtures();
    data[0][3] = { v: 1, m: '1.00 BTC', ct: { fa: 'General', t: 'n' } };
    data[1][3] = { v: 1, m: '1.00 ETH', ct: { fa: 'General', t: 'n' } };
    data[2][3] = { v: 'SOLD OUT', m: 'SOLD OUT', ct: { fa: '@', t: 's' } };
    return data;
  };

  for (const [what, formula, expected] of [
    ['text holding a ticker is read as text', '=LEN(D3)', 8],
    ['two units added', '=A1+D1', 7],
    ['a mixed range then a reference', '=SUM(D1:D2)+A1', 8],
  ] as const)
    it(`${what}: both evaluators show ${JSON.stringify(expected)}`, () => {
      const main = execfunction(
        makeCtx(mixedFixtures()),
        formula,
        8,
        5,
        's1',
        undefined,
        false,
        true,
      )[1];
      const worker = evalFormulasInSnapshot({
        sheets: [{ id: 's1', name: 'Sheet1', data: mixedFixtures() } as any],
        execFunctionGlobalData: {},
        definedNames,
        formulas: [{ r: 8, c: 5, id: 's1', calc_funcStr: formula } as any],
      }).results[0].v;
      expect(main).toBe(expected);
      expect(worker).toBe(expected);
    });

  it('the unit does not leak into the next formula, on either evaluator', () => {
    const formulas = ['=A1*2', '=A4*2+1', '=A1+A4', '=C1+C2'];
    const expected = ['12.00 ETH', 9, '10.00 ETH', 11];
    expect(mainResults(formulas)).toEqual(expected);
    expect(workerResults(formulas)).toEqual(expected);
  });
});

describe('a crypto result keeps up to 8 decimals', () => {
  // A1 shows "6.00 ETH".
  for (const [what, formula, expected] of [
    ['a long division is cut at 8', '=A1/9', '0.66666667 ETH'],
    ['only the decimals needed are shown', '=A1/16', '0.375 ETH'],
    ['an exact result keeps the usual two', '=A1/4', '1.50 ETH'],
    ['floating point noise is dropped', '=A1*0.1', '0.60 ETH'],
  ] as const)
    it(`${what}: both evaluators show ${expected}`, () => {
      expect(mainResults([formula])).toEqual([expected]);
      expect(workerResults([formula])).toEqual([expected]);
    });
});

describe('a crypto result read by a formula in the same pass', () => {
  it('is an amount with its unit in the worker', () => {
    // C6 reads C7, evaluated just before it, from the pass's own results.
    const results = evalFormulasInSnapshot({
      sheets: [{ id: 's1', name: 'Sheet1', data: fixtures() } as any],
      execFunctionGlobalData: {},
      definedNames,
      formulas: [
        { r: 6, c: 2, id: 's1', calc_funcStr: '=A1*2' } as any,
        { r: 5, c: 2, id: 's1', calc_funcStr: '=C7*3' } as any,
      ],
    }).results.map((result) => result.v);
    expect(results).toEqual(['12.00 ETH', '36.00 ETH']);
  });
});

describe("the main thread's results the shared helpers give", () => {
  for (const [what, formula, expected] of [
    ['an unknown function shows #ERROR', '=NOSUCHFUNCTION(1)', '#ERROR'],
    ['inline rich text reads as its text', '=A3', 'abc'],
    ['inline rich text is text', '=ISTEXT(A3)', true],
    ['a missing closing bracket is added', '=SUM(A4,1', 5],
    ['a crypto sum over a named range', '=SUM(Coins)', '12.00 ETH'],
  ] as const)
    it(what, () => {
      expect(mainResults([formula])).toEqual([expected]);
    });

  it('a dotted function name is renamed', () => {
    expect(prepareFormulaText('=WORKDAY.INTL(DATE(2024,1,1),5)').text).toBe(
      '=WORKDAY_INTL(DATE(2024,1,1),5)',
    );
  });
});

describe('a formula showing the name of an object property', () => {
  for (const formula of [
    '="constructor"',
    '="toString"',
    '="valueOf"',
    '="__proto__"',
  ])
    it(`${formula} gives a worker result that can be posted back`, () => {
      const output = workerOutput([formula]);
      expect(() => structuredClone(output)).not.toThrow();
      expect(output.results[0].errorMessage).toBeUndefined();
      expect(output.results[0].v).toEqual(mainResults([formula])[0]);
    });
});

describe('two tabs with the same name', () => {
  it('resolve to the first of them on the main thread and the worker', () => {
    const grid = (v: number) => {
      const data: any[][] = Array.from({ length: 3 }, () =>
        Array(3).fill(null),
      );
      data[0][0] = { v, m: String(v), ct: { fa: 'General', t: 'n' } };
      return data;
    };
    const sheets = [
      { id: 's1', name: 'Sheet1', data: grid(0) },
      { id: 'x1', name: 'Dup', data: grid(1) },
      { id: 'x2', name: 'Dup', data: grid(2) },
    ];
    const ctx = makeCtx(grid(0));
    ctx.luckysheetfile = sheets.map((sheet, i) => ({
      ...sheet,
      order: i,
      status: i === 0 ? 1 : 0,
      config: {},
      calcChain: [],
    }));
    const main = execfunction(
      ctx,
      '=Dup!A1*10',
      2,
      2,
      's1',
      undefined,
      false,
      true,
    )[1];
    const worker = evalFormulasInSnapshot({
      sheets,
      execFunctionGlobalData: {},
      definedNames: [],
      formulas: [{ r: 2, c: 2, id: 's1', calc_funcStr: '=Dup!A1*10' }],
    }).results[0].v;
    expect(main).toBe(10);
    expect(worker).toBe(10);
  });
});

const forcedPass = (ctx: any) =>
  execFunctionGroup(
    ctx,
    null as any,
    null as any,
    null,
    undefined,
    undefined,
    true,
  );

function settle(ctx: any) {
  while (ctx.formulaAsyncEval) {
    if (runFormulaEvalChunk(ctx, ctx.formulaAsyncEval, 50)) {
      ctx.formulaAsyncEval = null;
      ctx.isFormulaCalculating = false;
    }
  }
  groupValuesRefresh(ctx);
}

describe('a crypto sum typed into a cell that has a dependent', () => {
  it('keeps its denomination, and the dependent reads its amount and carries the unit', () => {
    const data = fixtures();
    data[0][1] = { v: 0, m: '0', f: '=A7*2' };
    const ctx = makeCtx(data, [{ r: 0, c: 1, id: 's1' }]);
    forcedPass(ctx);
    settle(ctx);
    updateCell(ctx, 6, 0, null, '=SUM(A1:A2)');
    settle(ctx);
    expect(data[6][0]).toMatchObject({ v: 12, m: '12.00 ETH' });
    // A single-cell reference to a crypto cell sets the unit (TEC-3416).
    expect(data[0][1]).toMatchObject({ v: 24, m: '24.00 ETH' });
  });
});

describe('a formula reading a cell an edit made circular', () => {
  it('is #CIRC! even before its own dependencies are recorded', () => {
    const data = fixtures();
    data[0][1] = { v: 1, m: '1', f: '=LEN(A4)' };
    const ctx = makeCtx(data, [{ r: 0, c: 1, id: 's1' }]);
    updateCell(ctx, 3, 0, null, '=A4');
    settle(ctx);
    expect(data[3][0]?.v).toBe('#CIRC!');
    expect(data[0][1]?.v).toBe('#CIRC!');
  });
});

describe('cell errors from worker results', () => {
  for (const formula of ['=NOSUCHFUNCTION(1)', '=A4/A5', '=A4*2+1'])
    it(`match the main thread's for ${formula}`, () => {
      const main = makeCtx(fixtures());
      execfunction(main, formula, 8, 5, 's1', undefined, false, true);
      const worker = makeCtx(fixtures());
      worker.groupValuesRefreshData = [];
      applyWorkerFormulaChunkResults(
        worker,
        workerOutput([formula]),
        new Set(),
        new Set(),
        [],
        worker.luckysheetfile[0].data,
      );
      expect(worker.luckysheetfile[0].data[8][5]?.error).toEqual(
        main.luckysheetfile[0].data[8][5]?.error,
      );
    });
});

/** Runs the job `ctx` holds through the worker evaluator, `chunk` formulas at a time. */
function drainThroughWorker(ctx: any, chunk: number) {
  const job = ctx.formulaAsyncEval;
  expect(job).toBeTruthy();
  const snapshot = JSON.parse(JSON.stringify(ctx.luckysheetfile[0].data));
  for (let start = 0; start < job.formulaRunList.length; start += chunk) {
    const output = evalFormulasInSnapshot({
      sheets: [{ id: 's1', name: 'Sheet1', data: snapshot }],
      execFunctionGlobalData: {
        ...(ctx.formulaCache.execFunctionGlobalData ?? {}),
      },
      formulas: job.formulaRunList.slice(start, start + chunk),
      definedNames: ctx.definedNames,
    });
    applyWorkerFormulaChunkResults(
      ctx,
      output,
      new Set(job.impactedByCircular),
      new Set(job.cycleNodes),
      job.calcChainKeys,
      ctx.luckysheetfile[0].data,
    );
  }
  finishFullFormulaPass(ctx, job.fullPassEpoch);
  ctx.formulaCache.execFunctionExist = undefined;
  clearRangeValuePassCache(ctx.formulaCache);
  ctx.formulaCache.execFunctionGlobalData = null;
  ctx.formulaAsyncEval = null;
  ctx.isFormulaCalculating = false;
  groupValuesRefresh(ctx);
}

const mainPass = (ctx: any) => {
  forcedPass(ctx);
  expect(ctx.formulaAsyncEval).toBeTruthy();
  settle(ctx);
};

const workerPass = (ctx: any, chunk = 10) => {
  forcedPass(ctx);
  drainThroughWorker(ctx, chunk);
};

const fillers = (data: any[][], calcChain: any[], col: number, f: string) => {
  for (let i = 0; i < 20; i += 1) {
    data[i + 2][col] = { v: 0, m: '0', f };
    calcChain.push({ r: i + 2, c: col, id: 's1' });
  }
};

const cellsAt = (ctx: any, at: [number, number][]) =>
  at.map(([r, c]) => {
    const cell = ctx.luckysheetfile[0].data[r][c];
    return { v: cell?.v, error: cell?.error };
  });

describe('cycles in a forced pass', () => {
  const watched: [number, number][] = [
    [0, 0],
    [0, 1],
    [0, 3],
    [0, 4],
    [2, 2],
  ];

  const book = () => {
    const data: any[][] = Array.from({ length: 30 }, () => Array(6).fill(null));
    data[0][0] = { v: 0, m: '0', f: '=B1+1' };
    data[0][1] = { v: 0, m: '0', f: '=A1+1' };
    data[0][3] = { v: 0, m: '0', f: '=A1*10' };
    data[0][4] = { v: 0, m: '0', f: '=SUM(E1:E2)' };
    const calcChain: any[] = watched
      .slice(0, 4)
      .map(([r, c]) => ({ r, c, id: 's1' }));
    fillers(data, calcChain, 2, '=1+1');
    return makeCtx(data, calcChain);
  };

  it('agree with the main thread from the second pass, and on the first for cells that settle in one', () => {
    const main = book();
    const worker = book();
    mainPass(main);
    workerPass(worker);
    const mainFirst = cellsAt(main, watched);
    expect(mainFirst.map((cell) => cell.v)).toEqual([
      1,
      '#CIRC!',
      10,
      '#CIRC!',
      2,
    ]);
    // A1 and D1 may already be #CIRC! on the worker path's first pass.
    const settled = [1, 3, 4];
    expect(settled.map((i) => cellsAt(worker, watched)[i])).toEqual(
      settled.map((i) => mainFirst[i]),
    );
    mainPass(main);
    workerPass(worker);
    const mainSecond = cellsAt(main, watched);
    expect(mainSecond.map((cell) => cell.v)).toEqual([
      '#CIRC!',
      '#CIRC!',
      '#CIRC!',
      '#CIRC!',
      2,
    ]);
    expect(cellsAt(worker, watched)).toEqual(mainSecond);
  });

  it('agree on the first pass too when each chunk holds one formula', () => {
    const main = book();
    const worker = book();
    for (let pass = 0; pass < 2; pass += 1) {
      mainPass(main);
      workerPass(worker, 1);
      expect(cellsAt(worker, watched)).toEqual(cellsAt(main, watched));
    }
  });

  it('leave a formula reading a cycle cell this pass does not compute to its own value', () => {
    const book2 = () => {
      const data: any[][] = Array.from({ length: 30 }, () =>
        Array(6).fill(null),
      );
      data[0][0] = { v: 0, m: '0', f: '=B1+1' };
      data[0][1] = { v: 0, m: '0', f: '=A1+1' };
      data[0][4] = { v: 1, m: '1', ct: { fa: 'General', t: 'n' } };
      data[1][3] = { v: 0, m: '0', f: '=LEN(A1)+E1' };
      const calcChain: any[] = [
        { r: 0, c: 0, id: 's1' },
        { r: 0, c: 1, id: 's1' },
        { r: 1, c: 3, id: 's1' },
      ];
      fillers(data, calcChain, 2, '=E1*2');
      return makeCtx(data, calcChain);
    };
    const main = book2();
    const worker = book2();
    for (let pass = 0; pass < 2; pass += 1) {
      mainPass(main);
      workerPass(worker);
    }
    updateCell(main, 0, 4, null, '5');
    settle(main);
    updateCell(worker, 0, 4, null, '5');
    drainThroughWorker(worker, 10);
    const mainCell = cellsAt(main, [[1, 3]]);
    expect(mainCell[0].v).not.toBe('#CIRC!');
    expect(cellsAt(worker, [[1, 3]])).toEqual(mainCell);
  });
});

describe('ranges too large for cell edges', () => {
  const formulas: [number, number][] = [
    [0, 0],
    [4, 1],
    [0, 2],
    [0, 3],
  ];

  // A1 sums B1:B10001, which holds B5 = A1+1: a cycle only through a range
  // over the cap, which the main thread does not see.
  const book = () => {
    const data: any[][] = Array.from({ length: 10_050 }, () =>
      Array(5).fill(null),
    );
    for (let r = 0; r <= 10_000; r += 1)
      data[r][1] = { v: 1, m: '1', ct: { fa: 'General', t: 'n' } };
    data[0][0] = { v: 0, m: '0', f: '=SUM(B1:B10001)' };
    data[4][1] = { v: 0, m: '0', f: '=A1+1' };
    data[0][2] = { v: 0, m: '0', f: '=SUM(B:B)' };
    data[0][3] = { v: 0, m: '0', f: '=SUM(Big)' };
    const calcChain: any[] = formulas.map(([r, c]) => ({ r, c, id: 's1' }));
    fillers(data, calcChain, 4, '=1+1');
    const ctx = makeCtx(data, calcChain);
    ctx.definedNames = [
      ...definedNames,
      {
        name: 'Big',
        sheetId: 's1',
        range: { row: [0, 10_000], column: [1, 1] },
      },
    ];
    return ctx;
  };

  const values = (ctx: any) => cellsAt(ctx, formulas).map((cell) => cell.v);
  const graph = (ctx: any) =>
    formulas.map(([r, c]) => {
      const key = `s1:${r}:${c}`;
      return {
        deps: [...(ctx.formulaCache.depsByCell.get(key) ?? [])].sort(),
        wide: ctx.formulaCache.formulasWithWideRangeDeps.has(key),
        ranges: ctx.formulaCache.wideRangesByFormula.get(key),
      };
    });

  it('give no cycle the main thread cannot see, and record the same dependencies', () => {
    const main = book();
    const worker = book();
    for (let pass = 0; pass < 2; pass += 1) {
      mainPass(main);
      workerPass(worker);
      expect(values(worker)).toEqual(values(main));
      expect(graph(worker)).toEqual(graph(main));
    }
    expect(values(main)).not.toContain('#CIRC!');
    expect(graph(main).map((formula) => formula.wide)).toEqual([
      true,
      false,
      true,
      true,
    ]);
  });

  it('recalculate after an edit inside the range, as on the main thread', () => {
    const main = book();
    const worker = book();
    for (let pass = 0; pass < 2; pass += 1) {
      mainPass(main);
      workerPass(worker);
    }
    const before = values(worker);
    updateCell(main, 6, 1, null, '5');
    settle(main);
    updateCell(worker, 6, 1, null, '5');
    settle(worker);
    expect(values(worker)).toEqual(values(main));
    expect(values(worker)[0]).not.toBe(before[0]);
  });
});

describe('a long chain on the worker path', () => {
  it('a 20,000-formula running total completes, with the last value right', () => {
    const n = 20_000;
    const data: any[][] = Array.from({ length: n + 1 }, () => [null]);
    data[0][0] = { v: 1, m: '1', ct: { fa: 'General', t: 'n' } };
    const calcChain: any[] = [];
    for (let i = 1; i <= n; i += 1) {
      data[i][0] = { v: 0, m: '0', f: `=A${i}+1` };
      calcChain.push({ r: i, c: 0, id: 's1' });
    }
    const ctx = makeCtx(data, calcChain);
    for (let pass = 0; pass < 2; pass += 1) {
      workerPass(ctx, 300);
      expect(data[n][0].v).toBe(n + 1);
    }
  }, 30_000);

  it('applies chunks of a chain that reads a range without rereading the cells each formula read', () => {
    const n = 2_000;
    const data: any[][] = Array.from({ length: n + 1 }, () => [null, null]);
    data[0][0] = { v: 1, m: '1', ct: { fa: 'General', t: 'n' } };
    for (let r = 0; r < 100; r += 1)
      data[r][1] = { v: 1, m: '1', ct: { fa: 'General', t: 'n' } };
    const calcChain: any[] = [];
    for (let i = 1; i <= n; i += 1) {
      data[i][0] = { v: 0, m: '0', f: `=A${i}+SUM($B$1:$B$100)` };
      calcChain.push({ r: i, c: 0, id: 's1' });
    }
    const ctx = makeCtx(data, calcChain);
    forcedPass(ctx);
    const job = ctx.formulaAsyncEval;
    let applying = false;
    let reads = 0;
    ctx.formulaCache.execFunctionGlobalData = new Proxy(
      {},
      {
        get(target, key, receiver) {
          if (applying) reads += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    for (let start = 0; start < job.formulaRunList.length; start += 300) {
      const output = evalFormulasInSnapshot({
        sheets: [{ id: 's1', name: 'Sheet1', data }],
        execFunctionGlobalData: { ...ctx.formulaCache.execFunctionGlobalData },
        formulas: job.formulaRunList.slice(start, start + 300),
        definedNames: [],
      });
      applying = true;
      applyWorkerFormulaChunkResults(
        ctx,
        output,
        new Set(job.impactedByCircular),
        new Set(job.cycleNodes),
        job.calcChainKeys,
        data,
      );
      applying = false;
    }
    groupValuesRefresh(ctx);
    expect(data[n][0].v).toBe(1 + 100 * n);
    expect(reads).toBeLessThan(n);
  });
});

describe('formulas the worker leaves to the main thread', () => {
  it('network functions, whose results are promises a worker cannot send back', () => {
    for (const formula of [
      '=EOA("0xabc")',
      '=ETHERSCAN("0xabc")',
      '=FLVURL("https://x.io")',
      '=1+eoa("0xabc")',
    ])
      expect(isFormulaWorkerUnsafe(formula)).toBe(true);
    expect(isFormulaWorkerUnsafe('=SUM(A1:A3)')).toBe(false);
  });
});
