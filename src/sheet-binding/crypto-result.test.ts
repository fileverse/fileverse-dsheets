import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  bindEngine,
  cellOf,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

const g = globalThis as { window?: unknown };
const hadWindow = 'window' in g;

beforeAll(() => {
  loadEngineLocale();
  if (!hadWindow) g.window = { navigator: { userAgent: 'test agent' } };
});

afterAll(() => {
  if (!hadWindow) delete g.window;
});

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

/** A1 as a cell converted to ETH, which cannot be typed. */
const ethCell = (shown: string) => (d: Context) => {
  const file = d.luckysheetfile[0];
  updateCell(d, 0, 0, null, '0');
  file.data![0][0] = {
    v: Number(shown.split(' ')[0]),
    m: shown,
    ct: { fa: 'General', t: 'n' },
  };
};

const b1 = (engine: BoundEngine) => cellOf(engine, 0, 1);

describe('a formula result with a crypto unit', () => {
  it('is stored as a number that shows the unit, also after a reload', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(ethCell('6.00 ETH'));
    a.edit(set(0, 1, '=A1*2'));
    await a.binding.idle();
    expect(b1(a)).toMatchObject({ v: 12, m: '12.00 ETH' });
    sync();
    await b.binding.idle();
    expect(b1(b)).toMatchObject({ v: 12, m: '12.00 ETH' });
    expect(b1(await bindEngine(b.doc))).toMatchObject({
      v: 12,
      m: '12.00 ETH',
    });
  });

  it('drops the unit when the formula stops giving an amount', async () => {
    const { a } = await makeBoundPair();
    a.edit(ethCell('6.00 ETH'));
    a.edit(set(0, 1, '=A1*2'));
    a.edit(set(0, 1, '=COUNT(A1:A1)'));
    expect(b1(a)).toMatchObject({ v: 1, m: '1' });
  });

  it('keeps the decimals a later formula reads', async () => {
    const { a } = await makeBoundPair();
    a.edit(ethCell('1 ETH'));
    a.edit(set(0, 1, '=A1/3'));
    a.edit(set(0, 2, '=B1*3000'));
    expect(b1(a)).toMatchObject({ v: 0.33333333, m: '0.33333333 ETH' });
    expect(cellOf(a, 0, 2)).toMatchObject({ m: '999.99999 ETH' });
  });

  it('is an amount to the next formula when both recalculate together', async () => {
    const { a } = await makeBoundPair();
    a.edit(ethCell('1 ETH'));
    a.edit(set(0, 3, '1'));
    a.edit(set(0, 1, '=A1*D1'));
    a.edit(set(0, 2, '=B1*3'));
    a.edit(set(0, 3, '2'));
    await a.binding.idle();
    expect(b1(a)).toMatchObject({ m: '2.00 ETH' });
    expect(cellOf(a, 0, 2)).toMatchObject({ v: 6, m: '6.00 ETH' });
  });
});
