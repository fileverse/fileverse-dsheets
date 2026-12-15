import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  handleCurrencyFormat,
  handleNumberIncrease,
  handlePercentageFormat,
  updateFormat,
} from '../sheet-engine/core/modules/toolbar';
import { getFlowdata, type Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  bindEngine,
  cellOf,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const input = { innerText: '' } as HTMLDivElement;

const onFormula = (format: (d: Context) => void) => (d: Context) => {
  d.allowEdit = true;
  d.luckysheet_select_save = [
    { row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 } as never,
  ];
  format(d);
};

const currency = onFormula((d) => handleCurrencyFormat(d, input));
const percentage = onFormula((d) => handlePercentageFormat(d, input));
const moreDecimals = onFormula((d) => handleNumberIncrease(d, input));
const general = onFormula((d) =>
  updateFormat(d, input, getFlowdata(d)!, 'ct', 'General'),
);

const shownText = (engine: BoundEngine) => cellOf(engine, 0, 0)?.m;

/** A new engine on a copy of the doc, as a reload or a late joiner gets it. */
async function reloadedText(engine: BoundEngine) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc), 'remote');
  return shownText(await bindEngine(doc));
}

async function withFormula() {
  const pair = await makeBoundPair();
  pair.a.edit((d) => updateCell(d, 0, 0, null, '=1234+1235'));
  await pair.a.binding.idle();
  return pair;
}

describe('a number format on a formula cell', () => {
  for (const [name, steps] of Object.entries({
    currency: [currency],
    percentage: [percentage],
    'currency, then more decimals': [currency, moreDecimals],
    'currency, then back to general': [currency, general],
  })) {
    it(`is shown after a reload: ${name}`, async () => {
      const { a, b, sync } = await withFormula();
      for (const step of steps) {
        a.edit(step);
        await a.binding.idle();
      }
      sync();
      await b.binding.idle();
      b.binding.flushRepairs();
      sync();
      await a.binding.idle();
      const text = shownText(a);
      expect(shownText(b)).toBe(text);
      expect(await reloadedText(a)).toBe(text);
    });
  }

  it('is shown after a reload once it is undone, and redone', async () => {
    const { a } = await withFormula();
    const plain = shownText(a);
    a.edit(currency);
    await a.binding.idle();
    const formatted = shownText(a);
    expect(formatted).not.toBe(plain);

    a.binding.undo();
    await a.binding.idle();
    expect(shownText(a)).toBe(plain);
    expect(await reloadedText(a)).toBe(plain);

    a.binding.redo();
    await a.binding.idle();
    expect(shownText(a)).toBe(formatted);
    expect(await reloadedText(a)).toBe(formatted);
  });

  it("is shown after a reload when it follows a precedent's format", async () => {
    const { a } = await makeBoundPair();
    a.edit((d) => {
      updateCell(d, 1, 0, null, '1');
      updateCell(d, 2, 0, null, '2');
      updateCell(d, 0, 0, null, '=SUM(A2:A3)');
    });
    await a.binding.idle();
    a.edit((d) => {
      d.allowEdit = true;
      d.luckysheet_select_save = [
        { row: [1, 2], column: [0, 0], row_focus: 1, column_focus: 0 } as never,
      ];
      handleCurrencyFormat(d, input);
    });
    await a.binding.idle();
    expect(shownText(a)).toBe('¥ 3.00');
    expect(await reloadedText(a)).toBe('¥ 3.00');
  });

  it('is not rewritten by a collaborator whose text differs', async () => {
    const { a, b, sync } = await withFormula();
    a.edit(currency);
    await a.binding.idle();
    sync();
    await b.binding.idle();
    b.batches.length = 0;
    b.binding.flushRepairs();
    expect(b.batches.filter((x) => x.origin === 'results')).toEqual([]);
  });
});
