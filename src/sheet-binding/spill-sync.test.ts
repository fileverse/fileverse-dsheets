import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { loadEngineLocale } from './testing/engine-harness';
import { makeBoundPair } from './testing/bound-engines';

beforeAll(loadEngineLocale);

describe('a spill past the last column', () => {
  it('leaves later edits on the tab reaching the store and the other engine', async () => {
    const { a, b, sync } = await makeBoundPair(10, 5);
    a.edit((d) => updateCell(d, 2, 2, null, '=SEQUENCE(1,8)'));
    const before = a.batches.filter((x) => x.origin === 'local').length;
    a.edit((d) => updateCell(d, 0, 0, null, 'typed after'));
    expect(a.batches.filter((x) => x.origin === 'local').length).toBe(
      before + 1,
    );
    expect(a.events.filter((e) => e.type === 'axis-mismatch')).toEqual([]);
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetfile[0].data![0][0]).toMatchObject({
      v: 'typed after',
    });
  });
});
