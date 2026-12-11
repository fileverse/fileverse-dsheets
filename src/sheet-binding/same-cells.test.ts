import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { warmFormulaDependencyGraph } from '../sheet-engine/core/modules/formula-warmup';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  cellOf,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';
import type * as Recalculate from './recalculate';
import { readsSameCells } from './same-cells';
import type { OrderChange, RefToken } from '../sheet-store';

/** How many formulas each recalculation computed. */
const computed: number[] = [];
vi.mock('./recalculate', async (original) => {
  const module = (await original()) as typeof Recalculate;
  return {
    ...module,
    recalculate: ((ctx, cells, options) => {
      const done = module.recalculate(ctx, cells, options);
      computed.push(done.length);
      return done;
    }) as typeof module.recalculate,
  };
});

beforeAll(loadEngineLocale);
beforeEach(() => {
  computed.length = 0;
});

const total = () => computed.reduce((sum, n) => sum + n, 0);

const insert = (type: 'row' | 'column', index: number) => (d: Context) =>
  insertRowCol(d, {
    type,
    index,
    count: 1,
    direction: 'lefttop',
    id: d.currentSheetId,
  });

/** A1:A3 hold 1, 2, 3; each of `formulas` goes in column C from row 1. */
async function sheet(formulas: string[]) {
  const pair = await makeBoundPair(12, 4);
  const settle = async () => {
    for (let i = 0; i < 3; i += 1) {
      pair.sync();
      await pair.a.binding.idle();
      await pair.b.binding.idle();
    }
  };
  pair.a.edit((d) => {
    [1, 2, 3].forEach((v, r) => updateCell(d, r, 0, null, String(v)));
    formulas.forEach((f, r) => updateCell(d, r, 2, null, f));
  });
  await settle();
  // The graph the Workbook builds after a sheet opens.
  for (const engine of [pair.a, pair.b])
    await warmFormulaDependencyGraph(engine.ctx, {
      budgetMs: 1000,
      schedule: (run) => run(),
    });
  computed.length = 0;
  return { ...pair, settle };
}

const value = (engine: BoundEngine, r: number, c: number) =>
  cellOf(engine, r, c)?.v;

describe('formulas that read the same cells after rows or columns change', () => {
  const unmoved = ['=A1*2', '=SUM(A1:A3)', '="x"&A2'];
  for (const [name, step, r, c] of [
    ['a row below them', insert('row', 8), 0, 2],
    ['a row above them', insert('row', 0), 1, 2],
    ['a column before them', insert('column', 0), 0, 3],
  ] as const) {
    it(`are not computed again when ${name} is inserted`, async () => {
      const { a, b, settle } = await sheet(unmoved);
      a.edit(step);
      await settle();
      expect(total()).toBe(0);
      for (const engine of [a, b])
        expect([0, 1, 2].map((i) => value(engine, r + i, c))).toEqual([
          2,
          6,
          'x2',
        ]);
    });

    it(`still follow their inputs afterwards: ${name}`, async () => {
      const { a, b, settle } = await sheet(unmoved);
      a.edit(step);
      await settle();
      const input = name === 'a column before them' ? 1 : 0;
      for (const [engine, v] of [
        [a, 10],
        [b, 20],
      ] as const) {
        engine.edit((d) => updateCell(d, r + 1, input, null, String(v)));
        await settle();
        for (const other of [a, b])
          expect([1, 2].map((i) => value(other, r + i, c))).toEqual([
            1 + v + 3,
            `x${v}`,
          ]);
      }
    });
  }

  for (const [name, formula, step, row, expected] of [
    [
      'a row is inserted inside its range',
      '=ROWS(A1:A3)',
      insert('row', 1),
      5,
      4,
    ],
    ['a row of its range is deleted', '=SUM(A1:A3)', deleteRows(1), 3, 4],
  ] as const) {
    it(`computes a formula again when ${name}`, async () => {
      const { a, b, settle } = await sheet(['=1', '=1', '=1', '=1', formula]);
      a.edit(step);
      await settle();
      expect(total()).toBeGreaterThan(0);
      expect(value(a, row, 2)).toBe(expected);
      expect(value(b, row, 2)).toBe(expected);
    });
  }
});

describe('readsSameCells', () => {
  const before = ['r1', 'r2', 'r3', 'r4'];
  const rows = (order: string[]): OrderChange[] => [
    { tab: 't', type: 'rows', previous: before, order },
  ];
  const range = (r1: string, r2: string): RefToken => ({
    t: 'range',
    r1,
    r2,
    c1: 'a',
    c2: 'a',
  });
  const same = (
    order: string[],
    ref: RefToken,
    s: Array<string | number> = ['=SUM(', 0, ')'],
  ) => readsSameCells(rows(order))({ tab: 't', fx: { s, refs: [ref] } });

  it('compares the rows each reference covers', () => {
    const inserted = ['new', 'r1', 'r2', 'r3', 'r4'];
    expect(same(inserted, range('r1', 'r4'))).toBe(true);
    expect(same(['r1', 'new', 'r2', 'r3', 'r4'], range('r1', 'r3'))).toBe(
      false,
    );
    expect(same(['r1', 'new', 'r2', 'r3', 'r4'], range('r2', 'r3'))).toBe(true);
    expect(same(['r1', 'r3', 'r2', 'r4'], range('r1', 'r4'))).toBe(false);
    expect(same(['r1', 'r3', 'r2', 'r4'], range('r4', 'r4'))).toBe(true);
    expect(same(['r1', 'r3', 'r4'], range('r1', 'r3'))).toBe(false);
    expect(same(['r1', 'r2', 'r3'], range('r4', 'r4'))).toBe(false);
    expect(same(before, range('r1', 'gone'))).toBe(false);
  });

  it('computes again when a whole column or row gains or loses cells', () => {
    const cols: RefToken = { t: 'cols', c1: 'a', c2: 'a' };
    expect(same(['r1', 'r2', 'r3', 'r4', 'new'], cols)).toBe(false);
    expect(same(before, cols)).toBe(true);
  });

  it('computes again for functions of position or time, and for names', () => {
    const cell = range('r1', 'r1');
    const other = (text: string) => same(before, cell, [text, 0, ')']);
    for (const text of [
      '=ROW(',
      '=column (',
      '=ROWS(',
      '=INDEX(',
      '=OFFSET(',
      '=NOW()+SUM(',
      '=SUBTOTAL(9,',
      '=Total+SUM(',
      '=SUM(Total,',
    ])
      expect(other(text)).toBe(false);
    for (const text of [
      '=SUM(',
      '=IF(TRUE,"row (",',
      '=LOG10(1)+ROUND.UP(',
      '=2*MAX(',
    ])
      expect(other(text)).toBe(true);
  });
});

function deleteRows(at: number) {
  return (d: Context) =>
    deleteRowCol(d, {
      type: 'row',
      start: at,
      end: at,
      id: d.currentSheetId,
    });
}
