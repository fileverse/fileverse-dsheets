import * as Y from 'yjs';
import { produce } from 'immer';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { addSheet, editSheetName } from '../sheet-engine/core/modules/sheet';
import type { Context } from '../sheet-engine/core/context';
import type { TabChunk } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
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

type Apply = (recipe: (d: Context) => void, record?: boolean) => void;

/** Runs a recipe with another tab shown, as an edit made on that tab. */
const onTab = (tab: string, recipe: (d: Context) => void) => (d: Context) => {
  const was = d.currentSheetId;
  d.currentSheetId = tab;
  try {
    recipe(d);
  } finally {
    d.currentSheetId = was;
  }
};

const set =
  (r: number, c: number, text: string, tab = TAB) =>
  (d: Context) =>
    onTab(tab, (draft) => updateCell(draft, r, c, null, text))(d);

const shown = (engine: BoundEngine, r: number, c: number, tab = TAB) =>
  (
    engine.ctx.luckysheetfile.find((s) => s.id === tab)?.data?.[r]?.[c] as {
      v?: unknown;
    } | null
  )?.v ?? null;

async function stored(engine: BoundEngine, r: number, c: number, tab = TAB) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(tab, (chunk) => chunks.push(chunk));
  const sheet = engine.ctx.luckysheetfile.find((s) => s.id === tab)!;
  return (
    chunks
      .flatMap((chunk) => chunk.cells)
      .find((x) => x.row === sheet.rowIds![r] && x.col === sheet.colIds![c])
      ?.result?.v ?? null
  );
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

type Pair = Awaited<ReturnType<typeof makeRelayedPair>>;

/** Delivers everything both ways, with every waiting repair written, until both engines are idle. */
async function settle({ a, b, toA, toB }: Pair) {
  for (let i = 0; i < 4; i += 1) {
    toB.all();
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    a.binding.flushRepairs();
    b.binding.flushRepairs();
  }
  toB.all();
  toA.all();
  await a.binding.idle();
  await b.binding.idle();
}

/**
 * The binding's recipes wait until `run()`, as the Workbook runs them on
 * React's next update; `restore()` makes them run at once again.
 */
function deferRecipes(engine: BoundEngine) {
  const binding = engine.binding as unknown as { apply: Apply };
  const apply = binding.apply;
  const waiting: Array<() => void> = [];
  binding.apply = (recipe, record) => {
    waiting.push(() => apply(recipe, record));
  };
  return {
    waiting: () => waiting.length,
    /** Runs the waiting recipes now, as React's update does, without letting microtasks run. */
    runNow: () => {
      for (const recipe of waiting.splice(0)) recipe();
    },
    run: async () => {
      do {
        for (const recipe of waiting.splice(0)) recipe();
        await engine.binding.idle();
        await new Promise((resolve) => setTimeout(resolve, 0));
      } while (waiting.length > 0);
    },
    restore: () => {
      binding.apply = apply;
    },
  };
}

describe("a collaborator's result that differs from this client's", () => {
  it('a stale result that wins a conflict is corrected for its dependents once the right result arrives', async () => {
    const pair = await makeRelayedPair();
    const { a, b, toA, toB } = pair;
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.edit((d) => {
      d.currentSheetId = TAB;
    });
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 1, '1'));
    a.edit(set(0, 2, '=A1+B1'));
    await settle(pair);
    a.edit(set(0, 0, '10'));
    b.edit(set(0, 1, '20'));
    b.edit(
      onTab('t2', (d) =>
        editSheetName(d, {
          dataset: { oldText: 'Sheet2' },
          innerText: 'Data',
        } as never),
      ),
    );
    await a.binding.idle();
    await b.binding.idle();
    toA.next();
    await a.binding.idle();
    a.binding.flushRepairs();
    a.edit(set(0, 1, '=Sheet1!C1+0', 't2'));
    await a.binding.idle();
    expect(shown(a, 0, 1, 't2')).toBe(30);
    while (toA.pending()) {
      toA.next();
      await a.binding.idle();
    }
    a.binding.flushRepairs();
    while (toB.pending() > 1) {
      toB.next();
      await b.binding.idle();
    }
    b.binding.flushRepairs();
    await settle(pair);
    const reopen = await reopened(a);
    for (const engine of [a, b, reopen]) {
      expect(shown(engine, 0, 2)).toBe(30);
      expect(shown(engine, 0, 1, 't2')).toBe(30);
    }
    expect(await stored(a, 0, 1, 't2')).toBe(30);
    expect(await stored(b, 0, 1, 't2')).toBe(30);
  });

  for (const deferred of [false, true])
    it(`a stale result for a cell waiting for repair does not stay shown (${deferred ? 'deferred' : 'eager'} apply)`, async () => {
      const pair = await makeRelayedPair();
      const { a, b, toA, toB } = pair;
      a.edit(set(0, 0, '1'));
      a.edit(set(1, 0, '2'));
      a.edit(set(0, 2, '=A1+A2'));
      toB.all();
      await b.binding.idle();
      toA.all();
      await a.binding.idle();
      expect(shown(b, 0, 2)).toBe(3);
      a.edit(set(0, 0, '10'));
      b.edit(set(1, 0, '20'));
      await a.binding.idle();
      await b.binding.idle();
      expect(toB.pending()).toBe(2);
      const later = deferred ? deferRecipes(b) : null;
      toB.next();
      toB.next();
      await b.binding.idle();
      if (later) expect(later.waiting()).toBeGreaterThan(0);
      await later?.run();
      later?.restore();
      await b.binding.idle();
      expect(shown(b, 0, 2)).toBe(30);
      b.binding.flushRepairs();
      toA.all();
      await a.binding.idle();
      a.binding.flushRepairs();
      toB.all();
      await b.binding.idle();
      b.binding.flushRepairs();
      toA.all();
      await a.binding.idle();
      expect(shown(a, 0, 2)).toBe(30);
      expect(shown(b, 0, 2)).toBe(30);
      expect(await stored(b, 0, 2)).toBe(30);
      expect(shown(await reopened(b), 0, 2)).toBe(30);
    });
});

/** Changes the engine without telling the binding, as a missed seam would. */
const drift = (engine: BoundEngine, recipe: (d: Context) => void) => {
  engine.ctx = produce(engine.ctx, recipe);
};

const mismatches = (engine: BoundEngine) =>
  engine.events.filter((event) => event.type === 'self-check-mismatch');

/** An edit that changes no sheet, such as a selection, sent as the Workbook sends it. */
const select = (engine: BoundEngine, r: number) =>
  engine.edit((d) => {
    d.luckysheet_select_save = [
      { row: [r, r], column: [0, 0], row_focus: r, column_focus: 0 } as never,
    ];
  });

async function boundAlone(options: {
  selfCheckDelay: () => number;
  selfCheckMaxWait?: number;
}) {
  const [doc] = newSheetDocs(10, 5, 1);
  return bindEngine(doc, options);
}

describe('the self-check', () => {
  it("recalculates a redrawn cell's dependents", async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, '2'));
    a.edit(set(0, 1, '=A1*2'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 5, m: '5' } as never;
      d.luckysheetfile[0].data![0][1]!.v = 10 as never;
    });
    expect(await a.binding.selfCheck()).toBe(1);
    expect(shown(a, 0, 0)).toBe('2');
    expect(shown(a, 0, 1)).toBe(4);
    a.binding.flushRepairs();
    expect(await stored(a, 0, 1)).toBe(4);
  });

  it('reports what it found after the recipe that found it, not inside it', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
    });
    const later = deferRecipes(a);
    expect(await a.binding.selfCheck()).toBeNull();
    expect(later.waiting()).toBe(1);
    later.runNow();
    expect(mismatches(a)).toEqual([]);
    await Promise.resolve();
    expect(mismatches(a)).toHaveLength(1);
    expect(shown(a, 0, 0)).toBe('kept');
    later.restore();
  });

  it('reports a completed check after the recipe that ran it, not inside it', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    const later = deferRecipes(a);
    expect(await a.binding.selfCheck()).toBeNull();
    later.runNow();
    const completed = () => a.events.filter((e) => e.type === 'self-check');
    expect(completed()).toEqual([]);
    await Promise.resolve();
    expect(completed()).toEqual([{ type: 'self-check', tab: TAB, cells: 0 }]);
    later.restore();
  });

  it('reports rows that differ after the recipe that found them, not inside it', async () => {
    const { a } = await makeBoundPair();
    drift(a, (d) => {
      const ids = d.luckysheetfile[0].rowIds!;
      [ids[0], ids[1]] = [ids[1], ids[0]];
    });
    const later = deferRecipes(a);
    await a.binding.selfCheck();
    later.runNow();
    expect(a.events).toEqual([]);
    await Promise.resolve();
    expect(a.events).toEqual([{ type: 'axis-mismatch', tabs: [TAB] }]);
    later.restore();
  });

  it('runs again after an edit that changed no sheet, as after any other edit', async () => {
    vi.useFakeTimers();
    const a = await boundAlone({ selfCheckDelay: () => 5000 });
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    await vi.advanceTimersByTimeAsync(5000);
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
    });
    select(a, 3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(shown(a, 0, 0)).toBe('kept');
    a.binding.destroy();
  });

  it('runs again after results this client wrote cancelled it', async () => {
    vi.useFakeTimers();
    const a = await boundAlone({ selfCheckDelay: () => 5000 });
    a.edit(set(0, 0, 'kept'));
    a.edit(set(0, 2, '=1+1'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
    });
    const read = a.store.readTab.bind(a.store);
    let release = () => {};
    let held = true;
    a.store.readTab = async (...args: Parameters<typeof read>) => {
      if (held) {
        held = false;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return read(...args);
    };
    await vi.advanceTimersByTimeAsync(5000);
    expect(held).toBe(false);
    a.store.writeResults(TAB, [{ row: 'r0', col: 'c2', result: { v: 3 } }]);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(shown(a, 0, 0)).toBe('wrong');
    await vi.advanceTimersByTimeAsync(5000);
    expect(shown(a, 0, 0)).toBe('kept');
    a.binding.destroy();
  });

  it('waits while the cell editor is open, and runs once it closes', async () => {
    vi.useFakeTimers();
    const a = await boundAlone({ selfCheckDelay: () => 5000 });
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
      d.luckysheetCellUpdate = [4, 4];
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(shown(a, 0, 0)).toBe('wrong');
    expect(mismatches(a)).toEqual([]);
    drift(a, (d) => {
      d.luckysheetCellUpdate = [];
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(shown(a, 0, 0)).toBe('kept');
    a.binding.destroy();
  });

  it('while the cell editor stays open past its maximum wait, reads the store once per delay, not on every edit', async () => {
    vi.useFakeTimers();
    const a = await boundAlone({
      selfCheckDelay: () => 5000,
      selfCheckMaxWait: 1000,
    });
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetCellUpdate = [4, 4];
    });
    await vi.advanceTimersByTimeAsync(2000);
    const reads = vi.spyOn(a.store, 'readTab');
    for (let t = 0; t < 10_000; t += 100) {
      select(a, 1 + ((t / 100) % 3));
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(reads.mock.calls.length).toBeLessThanOrEqual(3);
    a.binding.destroy();
  });

  it('a check its timer started that fails to read the store is caught and tried again', async () => {
    vi.useFakeTimers();
    const a = await boundAlone({ selfCheckDelay: () => 5000 });
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
    });
    const read = a.store.readTab.bind(a.store);
    let failed = false;
    a.store.readTab = (...args) => {
      if (!failed) {
        failed = true;
        return Promise.reject(new Error('broken chunk'));
      }
      return read(...args);
    };
    await vi.advanceTimersByTimeAsync(5000);
    expect(failed).toBe(true);
    expect(shown(a, 0, 0)).toBe('wrong');
    await vi.advanceTimersByTimeAsync(5000);
    expect(shown(a, 0, 0)).toBe('kept');
    a.binding.destroy();
  });

  it('a check skipped at its maximum wait runs as soon as the binding is idle again', async () => {
    vi.useFakeTimers();
    const a = await boundAlone({
      selfCheckDelay: () => 5000,
      selfCheckMaxWait: 20_000,
    });
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
    });
    for (let t = 0; t < 16_000; t += 4000) {
      a.edit(set(5, 1, String(t)));
      await a.binding.idle();
      await vi.advanceTimersByTimeAsync(4000);
    }
    a.edit(set(5, 1, 'last'));
    await a.binding.idle();
    await vi.advanceTimersByTimeAsync(3000);
    const fill = a.binding.reserve();
    await vi.advanceTimersByTimeAsync(1500);
    expect(shown(a, 0, 0)).toBe('wrong');
    fill({
      before: a.ctx.luckysheetfile,
      after: a.ctx.luckysheetfile,
      patches: [],
      options: {},
      anchorMoves: [],
    } as never);
    a.binding.flush();
    await vi.advanceTimersByTimeAsync(100);
    expect(shown(a, 0, 0)).toBe('kept');
    a.binding.destroy();
  });

  it('when the Workbook runs its recipe later, returns null and draws the cells once the recipe runs', async () => {
    const { a } = await makeBoundPair();
    a.edit(set(0, 0, 'kept'));
    await a.binding.idle();
    drift(a, (d) => {
      d.luckysheetfile[0].data![0][0] = { v: 'wrong', m: 'wrong' } as never;
    });
    const later = deferRecipes(a);
    expect(await a.binding.selfCheck()).toBeNull();
    await later.run();
    later.restore();
    expect(shown(a, 0, 0)).toBe('kept');
    expect(await a.binding.selfCheck()).toBe(0);
  });
});
