import { beforeAll, describe, expect, it, vi } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import type { Context } from '../sheet-engine/core/context';
import { view } from '../sheet-store/testing';
import { TAB, bindEngine, newSheetDocs } from './testing/bound-engines';
import { loadEngineLocale } from './testing/engine-harness';

beforeAll(loadEngineLocale);

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

describe('a host event handler that throws', () => {
  it('does not keep edits from the store', async () => {
    const [doc] = newSheetDocs(10, 5, 1);
    const a = await bindEngine(doc);
    const handler = vi.fn(() => {
      throw new Error('host bug');
    });
    a.events.push = handler;
    // A formula the store keeps as text is reported before it is written.
    a.edit(set(0, 0, '=Sheet9!A1'));
    a.edit(set(0, 1, 'next'));
    await a.binding.idle();
    expect(handler).toHaveBeenCalled();
    const { grid } = await view(a.store, TAB);
    expect(grid['0,0']).toBeDefined();
    expect(grid['0,1']).toMatchObject({ v: 'next' });
  });
});
