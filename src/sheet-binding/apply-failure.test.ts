import { beforeAll, describe, expect, it, vi } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import { addSheet, deleteSheet } from '../sheet-engine/core/modules/sheet';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  makeRelayedPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const shown = (engine: BoundEngine, r: number, c: number) =>
  engine.ctx.luckysheetfile[0].data?.[r]?.[c]?.v ?? null;

/** The engine throws on the nth recipe the binding applies from now (1 = the next), as an engine bug would. */
function failApply(engine: BoundEngine, nth = 1) {
  const binding = engine.binding as unknown as {
    apply: (recipe: (d: Context) => void, record?: boolean) => void;
  };
  const apply = binding.apply;
  let count = 0;
  binding.apply = (recipe, record) => {
    count += 1;
    if (count === nth) throw new Error('engine failure');
    apply(recipe, record);
  };
}

/**
 * The binding's recipes wait until `step()` or `run()`, as the Workbook runs
 * them on React's next update, and a recipe that throws is reported to the
 * binding, as the Workbook's `setContextWithProduce` does.
 */
function deferApply(engine: BoundEngine) {
  const binding = engine.binding as unknown as {
    apply: (recipe: (d: Context) => void, record?: boolean) => void;
  };
  const apply = binding.apply;
  const waiting: Array<() => void> = [];
  binding.apply = (recipe, record) => {
    waiting.push(() => apply(recipe, record));
  };
  const step = async () => {
    for (const recipe of waiting.splice(0))
      try {
        recipe();
      } catch (error) {
        engine.binding.recipeFailed(error);
      }
    await engine.binding.idle();
  };
  return {
    step,
    /** Runs recipes until none wait, letting a redraw's retry read the store in between. */
    run: async () => {
      do {
        await step();
        await new Promise((resolve) => setTimeout(resolve, 0));
      } while (waiting.length > 0);
    },
  };
}

describe("a collaborator's change the engine fails to apply", () => {
  it('is drawn from the store once the binding is idle, and reported', async () => {
    const { a, b, toB } = await makeRelayedPair();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    a.edit(set(0, 0, 'one'));
    a.edit((d) =>
      insertRowCol(d, {
        type: 'row',
        index: 0,
        count: 1,
        direction: 'lefttop',
        id: TAB,
      } as never),
    );
    failApply(b);
    b.expectFailures(1);
    toB.next();
    await b.binding.idle();
    toB.all();
    await b.binding.idle();
    expect(b.events.filter((e) => e.type === 'apply-failed')).toEqual([
      { type: 'apply-failed', tabs: [TAB], error: 'Error' },
    ]);
    expect(shown(b, 1, 0)).toBe('one');
    expect(b.ctx.luckysheetfile[0].rowIds).toEqual(
      a.ctx.luckysheetfile[0].rowIds,
    );
    expect(await b.binding.selfCheck()).toBe(0);
    b.edit(set(1, 1, 'after'));
    await b.binding.idle();
    expect(shown(b, 1, 1)).toBe('after');
    quiet.mockRestore();
  });

  it("is drawn from the store when the engine fails after reading a collaborator's new tab", async () => {
    const { a, b, toB } = await makeRelayedPair();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.edit((d) => {
      d.currentSheetId = 't2';
      updateCell(d, 0, 0, null, 'on t2');
    });
    failApply(b, 2);
    b.expectFailures(1);
    toB.all();
    await b.binding.idle();
    expect(b.events.filter((e) => e.type === 'apply-failed')).toHaveLength(1);
    const t2 = b.ctx.luckysheetfile.find((s) => s.id === 't2');
    expect(t2?.data?.[0]?.[0]?.v).toBe('on t2');
    quiet.mockRestore();
  });

  it('a write to a tab this client deleted at the same moment is dropped without a failure', async () => {
    const { a, b, toA, toB } = await makeRelayedPair();
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    toB.all();
    await b.binding.idle();
    a.edit((d) => deleteSheet(d, 't2'));
    b.edit((d) => {
      d.currentSheetId = 't2';
      updateCell(d, 0, 0, null, 'late');
    });
    await a.binding.idle();
    await b.binding.idle();
    toA.all();
    toB.all();
    await a.binding.idle();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(engine.events.filter((e) => e.type === 'apply-failed')).toEqual(
        [],
      );
      expect(engine.ctx.luckysheetfile.map((s) => s.id)).toEqual([TAB]);
      expect(await engine.binding.selfCheck()).not.toBeGreaterThan(0);
    }
  });

  it('the redraw does not draw over an edit made while it reads the store', async () => {
    const { a, b, toB } = await makeRelayedPair();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    a.edit(set(0, 0, 'one'));
    failApply(b);
    b.expectFailures(1);
    toB.next();
    b.edit(set(3, 3, 'typed during the redraw'));
    await b.binding.idle();
    expect(shown(b, 3, 3)).toBe('typed during the redraw');
    expect(shown(b, 0, 0)).toBe('one');
    expect(await b.binding.selfCheck()).toBe(0);
    quiet.mockRestore();
  });

  it('is drawn once when the Workbook runs the redraw later', async () => {
    const { a, b, toB } = await makeRelayedPair();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    a.edit(set(0, 0, 'one'));
    failApply(b);
    b.expectFailures(1);
    const later = deferApply(b);
    toB.next();
    await b.binding.idle();
    await later.run();
    expect(shown(b, 0, 0)).toBe('one');
    expect(b.events.filter((e) => e.type === 'apply-failed')).toEqual([
      { type: 'apply-failed', tabs: [TAB], error: 'Error' },
    ]);
    quiet.mockRestore();
  });

  it('an edit made before the Workbook runs the redraw is not drawn over', async () => {
    const { a, b, toB } = await makeRelayedPair();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    a.edit(set(0, 0, 'one'));
    failApply(b);
    b.expectFailures(1);
    const later = deferApply(b);
    toB.next();
    await b.binding.idle();
    await later.step();
    b.edit(set(3, 3, 'typed before the redraw ran'));
    await b.binding.idle();
    await later.run();
    expect(shown(b, 3, 3)).toBe('typed before the redraw ran');
    expect(shown(b, 0, 0)).toBe('one');
    quiet.mockRestore();
  });

  it('a redraw that fails again is reported, and not retried until the store changes', async () => {
    const { a, b, toB } = await makeRelayedPair();
    const binding = b.binding as unknown as {
      apply: (recipe: (d: Context) => void, record?: boolean) => void;
    };
    binding.apply = () => {
      throw new Error('engine failure');
    };
    const later = deferApply(b);
    b.expectFailures(2);
    a.edit(set(0, 0, 'one'));
    toB.next();
    await b.binding.idle();
    for (let i = 0; i < 6; i += 1) await later.step();
    expect(b.events.filter((e) => e.type === 'apply-failed')).toHaveLength(2);
  });
});
