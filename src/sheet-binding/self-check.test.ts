import { produce } from 'immer';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { addSheet, deleteSheet } from '../sheet-engine/core/modules/sheet';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  bindEngine,
  makeBoundPair,
  makeRelayedPair,
  newSheetDocs,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);
afterEach(() => {
  vi.useRealTimers();
});

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const shown = (engine: BoundEngine, r: number, c: number) =>
  engine.ctx.luckysheetfile[0].data?.[r]?.[c]?.v ?? null;

/** Changes the engine without telling the binding, as a missed seam would. */
const drift = (engine: BoundEngine, recipe: (d: Context) => void) => {
  engine.ctx = produce(engine.ctx, recipe);
};

const mismatches = (engine: BoundEngine) =>
  engine.events.filter((event) => event.type === 'self-check-mismatch');

const sheetIndex = (engine: BoundEngine, tab: string) =>
  engine.ctx.luckysheetfile.findIndex((s) => s.id === tab);

const addTab = (id: string) => (d: Context) => {
  addSheet(d, { generateSheetId: () => id } as never);
};

describe('self-check', () => {
  it('cells the engine shows differently from the store are drawn again from the store, and reported', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'kept'));
    a.edit(set(1, 1, '=1+1'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
      d.luckysheetfile[0].data![1][1] = { v: 3, m: '3', f: '=1+2' } as never;
      d.luckysheetfile[0].data![2][2] = { v: 'extra', m: 'extra' } as never;
    });
    expect(await a.binding.selfCheck()).toBe(3);
    expect(shown(a, 0, 0)).toBe('kept');
    expect(shown(a, 1, 1)).toBe(2);
    expect(a.ctx.luckysheetfile[0].data![1][1]?.f).toBe('=1+1');
    expect(shown(a, 2, 2)).toBeNull();
    expect(mismatches(a)).toEqual([
      { type: 'self-check-mismatch', tab: a.ctx.currentSheetId, cells: 3 },
    ]);
    expect(await a.binding.selfCheck()).toBe(0);
    expect(mismatches(a)).toHaveLength(1);
  });

  it('comment and link markers, and a cell waiting for repair, are not mismatches', async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=A1*2'));
    toB.all();
    await b.binding.idle();
    a.edit(set(0, 0, '5'));
    await a.binding.idle();
    toB.next();
    await b.binding.idle();
    expect(shown(b, 0, 2)).toBe(10);
    drift(b, (d) => {
      d.luckysheetfile[0].data![3][3] = { ps: { value: '' } } as never;
    });
    expect(await b.binding.selfCheck()).toBe(0);
    expect(mismatches(b)).toEqual([]);
  });

  it("a formula's result is not compared: results are recalculated and repaired, and volatile and network cells keep their own", async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, '=RAND()'));
    a.edit(set(1, 1, '=1+1'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0]!.v = 0.123 as never;
      d.luckysheetfile[0].data![1][1] = {
        ...d.luckysheetfile[0].data![1][1],
        v: 2.0000000000000004,
        ct: { fa: 'General', t: 'g' },
      } as never;
    });
    expect(await a.binding.selfCheck()).toBe(0);
    expect(mismatches(a)).toEqual([]);
  });

  it('a formula naming another tab matches the store', async () => {
    const { a } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(set(0, 0, '5'));
    a.edit((d) => {
      d.currentSheetId = 't2';
    });
    a.edit((d) => updateCell(d, 1, 1, null, '=Sheet1!A1*2'));
    await a.binding.idle();
    expect(await a.binding.selfCheck()).toBe(0);
    expect(a.ctx.luckysheetfile[sheetIndex(a, 't2')].data![1][1]?.f).toBe(
      '=Sheet1!A1*2',
    );
  });

  it('a skipped check is told apart from a clean one', async () => {
    const { a } = await makeBoundPair();
    a.binding.reserve();
    expect(await a.binding.selfCheck()).toBeNull();
  });

  it('rows or columns that differ from the store are reported, not redrawn cell by cell', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    drift(a, (d) => {
      const ids = d.luckysheetfile[0].rowIds!;
      [ids[0], ids[1]] = [ids[1], ids[0]];
    });
    expect(await a.binding.selfCheck()).toBeNull();
    expect(a.events.filter((e) => e.type === 'axis-mismatch')).toEqual([
      { type: 'axis-mismatch', tabs: [a.ctx.currentSheetId] },
    ]);
    expect(mismatches(a)).toEqual([]);
  });

  it('an edit made while the store is being read is not drawn over', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'old'));
    await a.binding.idle();
    const check = a.binding.selfCheck();
    a.edit(set(0, 0, 'new'));
    await a.binding.idle();
    expect(await check).toBeNull();
    expect(shown(a, 0, 0)).toBe('new');
    expect(await a.binding.selfCheck()).toBe(0);
  });

  it('checks the tab on screen, even when this client has not edited it', async () => {
    const { a } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit(set(0, 0, 'first tab'));
    await a.binding.idle();
    drift(a, (d) => {
      d.currentSheetId = 't2';
      const i = d.luckysheetfile.findIndex((s) => s.id === 't2');
      d.luckysheetfile[i].data![2][2] = { v: 'stray', m: 'stray' } as never;
    });
    expect(await a.binding.selfCheck()).toBeNull();
    expect(await a.binding.selfCheck()).toBe(1);
    expect(a.ctx.luckysheetfile[sheetIndex(a, 't2')].data![2][2]).toBeNull();
  });

  it('a deleted tab is not checked; the tab on screen is', async () => {
    const { a } = await makeBoundPair();
    a.edit(addTab('t2'));
    a.edit((d) => {
      d.currentSheetId = 't2';
    });
    a.edit(set(0, 0, 'on t2'));
    a.edit((d) => deleteSheet(d, 't2'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![2][2] = { v: 'stray', m: 'stray' } as never;
    });
    expect(await a.binding.selfCheck()).toBe(1);
  });

  it('waits while an engine edit is queued but not yet in the store', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    const fill = a.binding.reserve();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'typed', m: 'typed' } as never;
    });
    expect(await a.binding.selfCheck()).toBeNull();
    expect(shown(a, 0, 0)).toBe('typed');
    expect(mismatches(a)).toEqual([]);
    void fill;
  });

  it('runs on its own once the binding has been idle for its delay', async () => {
    vi.useFakeTimers();
    const [doc] = newSheetDocs(10, 5, 1);
    const a = await bindEngine(doc, { selfCheckDelay: () => 5000 });
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
    });
    a.edit(set(4, 4, 'later'));
    await a.binding.idle();
    await vi.advanceTimersByTimeAsync(4999);
    expect(shown(a, 0, 0)).toBe('wrong');
    await vi.advanceTimersByTimeAsync(1);
    expect(shown(a, 0, 0)).toBe('kept');
    expect(mismatches(a)).toHaveLength(1);
    a.binding.destroy();
  });

  it('after finding another tab on screen, checks that tab on its own', async () => {
    vi.useFakeTimers();
    const [doc] = newSheetDocs(10, 5, 1);
    const a = await bindEngine(doc, { selfCheckDelay: () => 5000 });
    a.edit(addTab('t2'));
    a.edit(set(0, 0, 'first tab'));
    await a.binding.idle();
    drift(a, (d) => {
      d.currentSheetId = 't2';
      const i = d.luckysheetfile.findIndex((s) => s.id === 't2');
      d.luckysheetfile[i].data![2][2] = { v: 'stray', m: 'stray' } as never;
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(a.ctx.luckysheetfile[sheetIndex(a, 't2')].data![2][2]).toBeNull();
    a.binding.destroy();
  });

  it('runs within its maximum wait while changes keep arriving', async () => {
    vi.useFakeTimers();
    const [doc] = newSheetDocs(10, 5, 1);
    const a = await bindEngine(doc, {
      selfCheckDelay: () => 5000,
      selfCheckMaxWait: 20_000,
    });
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
    });
    for (let t = 0; t < 30_000; t += 4000) {
      a.edit(set(5, 1, String(t)));
      await a.binding.idle();
      await vi.advanceTimersByTimeAsync(4000);
    }
    expect(shown(a, 0, 0)).toBe('kept');
    a.binding.destroy();
  });

  it('runs while an engine edit that changed nothing waits for a flush', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    a.binding.reserve()({
      before: a.ctx.luckysheetfile,
      after: a.ctx.luckysheetfile,
      patches: [],
      options: {},
      anchorMoves: [],
    } as never);
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
    });
    expect(await a.binding.selfCheck()).toBe(1);
    expect(shown(a, 0, 0)).toBe('kept');
  });
});

const completed = (engine: BoundEngine) =>
  engine.events.filter((event) => event.type === 'self-check');

describe('self-check completion event', () => {
  it('a clean check reports a self-check event with no cells', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    expect(await a.binding.selfCheck()).toBe(0);
    expect(completed(a)).toEqual([
      { type: 'self-check', tab: a.ctx.currentSheetId, cells: 0 },
    ]);
  });

  it('a check that redraws cells reports the mismatch, then the self-check with the same count', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
    });
    expect(await a.binding.selfCheck()).toBe(1);
    expect(
      a.events.filter(
        (e) => e.type === 'self-check' || e.type === 'self-check-mismatch',
      ),
    ).toEqual([
      { type: 'self-check-mismatch', tab: a.ctx.currentSheetId, cells: 1 },
      { type: 'self-check', tab: a.ctx.currentSheetId, cells: 1 },
    ]);
  });

  it('a skipped check reports nothing', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    const fill = a.binding.reserve();
    expect(await a.binding.selfCheck()).toBeNull();
    expect(completed(a)).toEqual([]);
    void fill;
  });
});
