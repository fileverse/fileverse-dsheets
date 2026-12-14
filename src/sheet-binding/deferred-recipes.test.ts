import { beforeAll, describe, expect, it, vi } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  makeRelayedPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

type Apply = (recipe: (d: Context) => void, record?: boolean) => void;

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const shown = (engine: BoundEngine, r: number, c: number) =>
  engine.ctx.luckysheetfile[0].data?.[r]?.[c]?.v ?? null;

const macrotask = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The engine throws on the next recipe the binding applies, as an engine bug would. */
function failApply(engine: BoundEngine) {
  const binding = engine.binding as unknown as { apply: Apply };
  const apply = binding.apply;
  let failed = false;
  binding.apply = (recipe, record) => {
    if (!failed) {
      failed = true;
      throw new Error('engine failure');
    }
    apply(recipe, record);
  };
}

/** The engine throws the next time the binding recalculates on it, as an engine bug would. */
function failRecalculation(engine: BoundEngine) {
  const cache = engine.ctx.formulaCache;
  let value = cache.execFunctionExist;
  let armed = true;
  Object.defineProperty(cache, 'execFunctionExist', {
    configurable: true,
    get: () => value,
    set: (next) => {
      if (armed && next !== undefined) {
        armed = false;
        throw new Error('engine failure');
      }
      value = next;
    },
  });
}

/**
 * The binding's recipes, recorded or not, wait until `step()` or `run()`, as
 * the Workbook runs them on React's next update, and one that throws is
 * reported to the binding with the state left as it was, as the Workbook's
 * `setContextWithProduce` does.
 */
function deferRecipes(engine: BoundEngine) {
  const binding = engine.binding as unknown as { apply: Apply };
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
    waiting: () => waiting.length,
    step,
    run: async () => {
      do {
        await step();
        await macrotask();
      } while (waiting.length > 0);
    },
    /** The binding's recipes run at once again. */
    restore: () => {
      binding.apply = apply;
    },
  };
}

describe('a recipe that throws where the Workbook runs it', () => {
  it('a recalculation after an undo that throws is reported and does not hold back later edits', async () => {
    const { a, b, toA } = await makeRelayedPair();
    b.edit(set(0, 0, 'undone'));
    await b.binding.idle();
    const later = deferRecipes(b);
    failRecalculation(b);
    b.expectFailures(1);
    b.binding.undo();
    await b.binding.idle();
    await later.run();
    b.edit(set(2, 2, 'later'));
    await b.binding.idle();
    await later.run();
    toA.all();
    await a.binding.idle();
    expect(b.events.filter((e) => e.type === 'apply-failed')).toEqual([
      { type: 'apply-failed', tabs: [TAB], error: 'Error' },
    ]);
    expect(shown(a, 2, 2)).toBe('later');
    expect(shown(a, 0, 0)).toBeNull();
    expect(shown(b, 0, 0)).toBeNull();
    later.restore();
    expect(await b.binding.selfCheck()).toBe(0);
  });

  it('a user edit that throws still throws, and does not hold back later edits', async () => {
    const { a, b, toA } = await makeRelayedPair();
    expect(() =>
      b.edit((d) => {
        updateCell(d, 1, 1, null, 'half done');
        throw new Error('engine failure');
      }),
    ).toThrow('engine failure');
    b.edit(set(2, 2, 'later'));
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    expect(shown(a, 2, 2)).toBe('later');
    expect(shown(a, 1, 1)).toBeNull();
    expect(shown(b, 1, 1)).toBeNull();
    expect(await b.binding.selfCheck()).toBe(0);
  });
});

describe("a collaborator's change the engine fails to apply, where the Workbook runs recipes later", () => {
  it('is drawn once an edit that changed nothing, and held the redraw back, is sent', async () => {
    const { a, b, toB } = await makeRelayedPair();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    a.edit(set(0, 0, 'one'));
    const send = b.hold((d) => {
      d.luckysheet_select_save = [{ row: [1, 1], column: [1, 1] }] as never;
    });
    failApply(b);
    b.expectFailures(1);
    toB.next();
    await b.binding.idle();
    expect(shown(b, 0, 0)).toBeNull();
    send();
    await b.binding.idle();
    expect(shown(b, 0, 0)).toBe('one');
    expect(await b.binding.selfCheck()).toBe(0);
    quiet.mockRestore();
  });

  it('an edit made while the redraw waits for the Workbook is not drawn over', async () => {
    const { a, b, toA, toB } = await makeRelayedPair();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    a.edit(set(0, 0, 'one'));
    failApply(b);
    b.expectFailures(1);
    const later = deferRecipes(b);
    toB.next();
    await b.binding.idle();
    await later.step();
    await macrotask();
    expect(later.waiting()).toBe(1);
    b.edit(set(3, 3, 'typed while the redraw waits'));
    await b.binding.idle();
    await later.run();
    expect(shown(b, 3, 3)).toBe('typed while the redraw waits');
    expect(shown(b, 0, 0)).toBe('one');
    later.restore();
    expect(await b.binding.selfCheck()).toBe(0);
    toA.all();
    await a.binding.idle();
    expect(shown(a, 3, 3)).toBe('typed while the redraw waits');
    quiet.mockRestore();
  });
});
