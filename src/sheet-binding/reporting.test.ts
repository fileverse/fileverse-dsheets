import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import { TAB, makeBoundPair } from './testing/bound-engines';

beforeAll(loadEngineLocale);

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

describe('formulas the store keeps as text', () => {
  it('are counted per edit and tab, without their text', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, '=Sheet9!A1'));
    a.edit(set(0, 1, '=A1+1'));
    a.edit((d) => {
      updateCell(d, 1, 0, null, '=Sheet9!B2');
      updateCell(d, 1, 1, null, '=A1:A');
    });
    await a.binding.idle();
    expect(a.events.filter((e) => e.type === 'formula-roundtrip')).toEqual([
      { type: 'formula-roundtrip', tab: TAB, cells: 1 },
      { type: 'formula-roundtrip', tab: TAB, cells: 2 },
    ]);
  });
});
