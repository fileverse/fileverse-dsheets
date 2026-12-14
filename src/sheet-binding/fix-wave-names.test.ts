import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { deleteRowCol } from '../sheet-engine/core/modules/rowcol';
import {
  addDefinedName,
  updateDefinedName,
} from '../sheet-engine/core/modules/namedRanges';
import { addSheet, deleteSheet } from '../sheet-engine/core/modules/sheet';
import type { Context } from '../sheet-engine/core/context';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  makeRelayedPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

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

const valueAt = (engine: BoundEngine, r: number, c: number, tab = TAB) =>
  (
    engine.ctx.luckysheetfile.find((s) => s.id === tab)?.data?.[r]?.[c] as {
      v?: unknown;
    } | null
  )?.v ?? null;

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

/** Both ways, every waiting repair written, until both engines are idle. */
async function settle(a: BoundEngine, b: BoundEngine, sync: () => void) {
  for (let i = 0; i < 3; i += 1) {
    sync();
    await a.binding.idle();
    await b.binding.idle();
    a.binding.flushRepairs();
    b.binding.flushRepairs();
  }
  sync();
  await a.binding.idle();
  await b.binding.idle();
}

/**
 * A1:A3 = 1, 2, 4 on the first tab, `Rate` = A1:A2, and `=SUM(Rate)` in C1
 * there and in E9 of a second tab: both show 3.
 */
async function namedPair() {
  const pair = await makeBoundPair();
  const { a } = pair;
  a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
  a.edit((d) => {
    d.currentSheetId = TAB;
  });
  [1, 2, 4].forEach((v, r) => a.edit((d) => updateCell(d, r, 0, null, `${v}`)));
  a.edit((d) => {
    const added = addDefinedName(d, {
      name: 'Rate',
      sheetId: TAB,
      range: { row: [0, 1], column: [0, 0] },
    });
    if (!added.ok) throw new Error(added.error);
  });
  a.edit((d) => updateCell(d, 0, 2, null, '=SUM(Rate)'));
  a.edit(onTab('t2', (d) => updateCell(d, 8, 4, null, '=SUM(Rate)')));
  await settle(a, pair.b, pair.sync);
  return pair;
}

const repoint = (engine: BoundEngine, rows: [number, number]) => {
  const id = engine.ctx.definedNames[0].id;
  engine.edit((d) =>
    updateDefinedName(d, id, { range: { row: rows, column: [0, 0] } }),
  );
};

describe('a repointed name and the formulas naming it on a tab not shown', () => {
  it("a collaborator's repoint gives a formula on another tab the new value, here and on reopen", async () => {
    const { a, b, sync } = await namedPair();
    expect([valueAt(b, 0, 2), valueAt(b, 8, 4, 't2')]).toEqual([3, 3]);
    repoint(a, [0, 2]);
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(valueAt(b, 0, 2)).toBe(7);
    expect(valueAt(b, 8, 4, 't2')).toBe(7);
    await settle(a, b, sync);
    const again = await reopened(b);
    expect(valueAt(again, 8, 4, 't2')).toBe(7);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('an undo and a redo of the repoint give a formula on another tab the right value, on both engines and a reopen', async () => {
    const { a, b, sync } = await namedPair();
    repoint(a, [0, 2]);
    await settle(a, b, sync);
    a.binding.undo();
    await a.binding.idle();
    expect(valueAt(a, 0, 2)).toBe(3);
    expect(valueAt(a, 8, 4, 't2')).toBe(3);
    a.binding.redo();
    await a.binding.idle();
    expect(valueAt(a, 0, 2)).toBe(7);
    expect(valueAt(a, 8, 4, 't2')).toBe(7);
    await settle(a, b, sync);
    expect(valueAt(b, 0, 2)).toBe(7);
    expect(valueAt(b, 8, 4, 't2')).toBe(7);
    const again = await reopened(a);
    expect(valueAt(again, 0, 2)).toBe(7);
    expect(valueAt(again, 8, 4, 't2')).toBe(7);
    expect([...a.events, ...b.events]).toEqual([]);
  });
});

describe('a name scoped to a tab deleted at the same time', () => {
  it('is not shown, so it resolves on no tab, on both engines and a reopen; undoing the delete brings it back', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.edit((d) => {
      d.currentSheetId = TAB;
    });
    [1, 2].forEach((v, r) => a.edit((d) => updateCell(d, r, 0, null, `${v}`)));
    await settle(a, b, sync);
    a.edit((d) => deleteSheet(d, 't2'));
    b.edit((d) => {
      const added = addDefinedName(d, {
        name: 'Local',
        sheetId: TAB,
        range: { row: [0, 1], column: [0, 0] },
        scope: 'sheet',
        localSheetId: 't2',
      });
      if (!added.ok) throw new Error(added.error);
    });
    await settle(a, b, sync);
    a.edit((d) => updateCell(d, 0, 2, null, '=SUM(Local)'));
    await settle(a, b, sync);
    const again = await reopened(a);
    for (const engine of [a, b, again]) {
      expect(engine.ctx.luckysheetfile.map((s) => s.id)).toEqual([TAB]);
      expect(engine.ctx.definedNames.map((dn) => dn.name)).toEqual([]);
      expect(valueAt(engine, 0, 2)).not.toBe(3);
    }
    a.binding.undo();
    a.binding.undo();
    await settle(a, b, sync);
    for (const engine of [a, b]) {
      expect(engine.ctx.definedNames.map((dn) => dn.name)).toEqual(['Local']);
      expect(engine.ctx.definedNames[0].localSheetId).toBe('t2');
    }
  });
});

type Recipe = (draft: Context) => void;

/** The binding's recipes wait until `run()`, as the Workbook runs them on React's next update. */
function deferRecipes(engine: BoundEngine) {
  const binding = engine.binding as unknown as {
    apply: (recipe: Recipe, record?: boolean) => void;
  };
  const apply = binding.apply;
  const waiting: Array<() => void> = [];
  binding.apply = (recipe, record) => {
    waiting.push(() => apply(recipe, record));
  };
  return {
    run: async () => {
      do {
        for (const recipe of waiting.splice(0)) recipe();
        await engine.binding.idle();
        await new Promise((resolve) => setTimeout(resolve, 0));
      } while (waiting.length > 0);
      binding.apply = apply;
    },
  };
}

describe('a name a collaborator repointed onto a row that was deleted at the same time', () => {
  for (const deferred of [false, true])
    it(`is hidden on the engine that saw the delete, stays stored, and comes back when the delete is undone (${deferred ? 'deferred' : 'eager'} apply)`, async () => {
      const pair = await makeRelayedPair(10, 6);
      const { a, b, toA, toB } = pair;
      const both = async () => {
        for (let i = 0; i < 3; i += 1) {
          toB.all();
          await b.binding.idle();
          toA.all();
          await a.binding.idle();
          a.binding.flushRepairs();
          b.binding.flushRepairs();
        }
        await a.binding.idle();
        await b.binding.idle();
      };
      [1, 2, 3, 4, 5, 6].forEach((v, r) =>
        a.edit((d) => updateCell(d, r, 0, null, `${v}`)),
      );
      a.edit((d) => {
        const added = addDefinedName(d, {
          name: 'Rate',
          sheetId: TAB,
          range: { row: [0, 2], column: [0, 0] },
        });
        if (!added.ok) throw new Error(added.error);
      });
      a.edit((d) => updateCell(d, 0, 5, null, '=SUM(Rate)'));
      await both();
      expect(valueAt(b, 0, 5)).toBe(6);
      repoint(a, [3, 4]);
      b.edit((d) =>
        deleteRowCol(d, { type: 'row', start: 4, end: 4, id: TAB } as never),
      );
      await a.binding.idle();
      await b.binding.idle();
      const later = deferred ? deferRecipes(b) : null;
      toB.all();
      await b.binding.idle();
      await later?.run();
      b.binding.flushRepairs();
      await b.binding.idle();
      expect(b.ctx.definedNames).toEqual([]);
      expect(valueAt(b, 0, 5)).not.toBe(9);
      await both();
      const writes = new Map([
        [a, 0],
        [b, 0],
      ]);
      for (const engine of [a, b])
        engine.doc.on('update', (_: Uint8Array, origin: unknown) => {
          if (origin !== 'remote') writes.set(engine, writes.get(engine)! + 1);
        });
      await both();
      expect([...writes.values()]).toEqual([0, 0]);
      const again = await reopened(b);
      expect(again.ctx.definedNames).toEqual([]);
      expect(Object.keys((await a.store.open()).names)).toHaveLength(1);
      b.binding.undo();
      await both();
      for (const engine of [a, b]) {
        expect(engine.ctx.definedNames.map((dn) => dn.range.row)).toEqual([
          [3, 4],
        ]);
        expect(valueAt(engine, 0, 5)).toBe(9);
      }
      expect([...a.events, ...b.events]).toEqual([]);
    });
});
