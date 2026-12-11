import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  groupValuesRefresh,
  runFormulaEvalChunk,
} from '../sheet-engine/core/modules/formula';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import {
  handleCurrencyFormat,
  handlePercentageFormat,
} from '../sheet-engine/core/modules/toolbar';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  cellOf,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const input = { innerText: '' } as HTMLDivElement;

const select = (d: Context, from: number, to: number) => {
  d.allowEdit = true;
  d.luckysheet_select_save = [
    { row: [from, to], column: [0, 0], row_focus: from, column_focus: 0 },
  ] as never;
};

/** Currency values in A1:A3 and their SUM in A6, shown as a percentage. */
const setup = (d: Context) => {
  for (let r = 0; r < 3; r += 1) updateCell(d, r, 0, null, '5');
  select(d, 0, 2);
  handleCurrencyFormat(d, input);
  updateCell(d, 5, 0, null, '=SUM(A1:A3)');
};
const asPercentage = (d: Context) => {
  select(d, 5, 5);
  handlePercentageFormat(d, input);
};

const insertRow = (index: number) => (d: Context) =>
  insertRowCol(d, {
    type: 'row',
    index,
    count: 1,
    direction: 'lefttop',
    id: d.currentSheetId,
    templateSourceRows: [index],
  });

/** What the Workbook does with a pending formula job. */
const runJob = (engine: BoundEngine) =>
  engine.edit((d) => {
    const job = d.formulaAsyncEval!;
    runFormulaEvalChunk(d, job, job.total);
    groupValuesRefresh(d);
    d.formulaAsyncEval = null;
  });

const shown = (engine: BoundEngine, r: number) => {
  const cell = cellOf(engine, r, 0);
  return [cell?.m, cell?.ct?.fa];
};
const percentage = ['1500.00%', '0.00%'];

async function formatted() {
  const pair = await makeBoundPair(12, 3);
  pair.a.edit(setup);
  pair.a.edit(asPercentage);
  await pair.a.binding.idle();
  const settle = async () => {
    for (let i = 0; i < 3; i += 1) {
      pair.sync();
      await pair.a.binding.idle();
      await pair.b.binding.idle();
      pair.a.binding.flushRepairs();
      pair.b.binding.flushRepairs();
    }
  };
  await settle();
  return { ...pair, settle };
}

describe("a formula cell's number format when the binding recalculates", () => {
  for (const [name, index, row] of [
    ['below the formula', 8, 5],
    ['above the formula', 4, 6],
  ] as const) {
    it(`is kept when a row is inserted ${name}`, async () => {
      const { a, b, settle } = await formatted();
      const steps = a.ctx.storeHistory!.undo;
      a.edit(insertRow(index));
      await a.binding.idle();
      expect(shown(a, row)).toEqual(percentage);
      expect(a.ctx.storeHistory!.undo).toBe(steps + 1);
      await settle();
      expect(shown(a, row)).toEqual(percentage);
      expect(shown(b, row)).toEqual(percentage);
    });
  }

  it('is kept when the recalculation runs as a background job', async () => {
    const rows = Array.from({ length: 20 }, (_, i) => i + 1);
    const pair = await makeBoundPair(24, 3);
    const { a, b } = pair;
    const settle = async () => {
      for (let i = 0; i < 3; i += 1) {
        pair.sync();
        await a.binding.idle();
        await b.binding.idle();
      }
    };
    a.edit((d) => {
      updateCell(d, 0, 0, null, '5');
      select(d, 0, 0);
      handleCurrencyFormat(d, input);
      for (const r of rows) updateCell(d, r, 0, null, '=SUM(A1:A1)');
    });
    a.edit((d) => {
      select(d, 1, rows.length);
      handlePercentageFormat(d, input);
    });
    await settle();
    expect(shown(b, 20)).toEqual(['500.00%', '0.00%']);

    a.edit((d) => updateCell(d, 0, 0, null, '6'));
    // The author's engine reads the new input's format again, as it does
    // without a store; take its content out of the way.
    a.edit((d) => {
      select(d, 1, rows.length);
      handlePercentageFormat(d, input);
    });
    pair.sync();
    await b.binding.idle();
    expect(b.ctx.formulaAsyncEval).toBeTruthy();
    runJob(b);
    expect(shown(b, 20)).toEqual(['600.00%', '0.00%']);
  });

  it("is kept for a collaborator when its inputs' values change", async () => {
    const { a, b, settle } = await formatted();
    b.edit((d) => updateCell(d, 8, 0, null, '1'));
    a.edit(insertRow(2));
    await settle();
    expect(shown(a, 6)).toEqual(percentage);
    expect(shown(b, 6)).toEqual(percentage);
  });
});
