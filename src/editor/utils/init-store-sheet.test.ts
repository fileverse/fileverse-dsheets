import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  bindEngine,
  cellOf,
  ROOT,
  sync,
} from '../../sheet-binding/testing/bound-engines';
import { loadEngineLocale } from '../../sheet-binding/testing/engine-harness';
import { updateCell } from '../../sheet-engine/core/modules/cell';
import {
  createSheetStore,
  readStoreFormat,
  storeHasContent,
  type ChangeBatch,
  type Command,
} from '../../sheet-store';
import { view as tabView } from '../../sheet-store/testing';
import {
  initNewStoreSheet,
  isNewStoreSheetBlocked,
  SEED_TAB_ID,
} from './init-store-sheet';

beforeAll(loadEngineLocale);

/** Two devices that each seeded the same new sheet before they met. */
function seededTwice(): [Y.Doc, Y.Doc] {
  return [1, 2].map((client) => {
    const doc = new Y.Doc();
    doc.clientID = client;
    initNewStoreSheet(doc, ROOT);
    return doc;
  }) as [Y.Doc, Y.Doc];
}

const storeOf = (doc: Y.Doc) =>
  createSheetStore(doc, ROOT, { getFingerprint: () => '' });

async function view(doc: Y.Doc) {
  const store = storeOf(doc);
  const meta = await store.open();
  const tab = await tabView(store, SEED_TAB_ID);
  store.destroy();
  return { tabs: meta.tabs.map((t) => t.id), ...tab };
}

const type = (doc: Y.Doc, row: string, col: string, v: string) => {
  const store = storeOf(doc);
  store.apply([
    {
      op: 'setCells',
      tab: SEED_TAB_ID,
      cells: [{ row, col, content: { v } }],
    },
  ]);
  store.destroy();
};

describe('initNewStoreSheet', () => {
  it('creates a v2 sheet in an empty doc', () => {
    const doc = new Y.Doc();
    expect(initNewStoreSheet(doc, 'd1')).toBe(true);
    expect(readStoreFormat(doc, 'd1')).toBe(2);
    expect(doc.getArray('d1').length).toBe(0);
  });

  it('leaves a doc that already holds a v1 sheet', () => {
    const doc = new Y.Doc();
    doc.getArray('d1').push([new Y.Map()]);
    expect(initNewStoreSheet(doc, 'd1')).toBe(false);
    expect(readStoreFormat(doc, 'd1')).toBe(1);
  });

  it('runs once: a second call on the same doc does nothing', () => {
    const doc = new Y.Doc();
    initNewStoreSheet(doc, 'd1');
    const before = Y.encodeStateVector(doc);
    expect(initNewStoreSheet(doc, 'd1')).toBe(false);
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });
});

describe('initNewStoreSheet before IndexedDB has replayed', () => {
  it('leaves the doc alone: IndexedDB may still hold a v1 sheet', () => {
    const doc = new Y.Doc();
    expect(initNewStoreSheet(doc, 'd1', false)).toBe(false);
    expect(readStoreFormat(doc, 'd1')).toBe(1);
    expect(doc.share.has('d1/meta')).toBe(false);
  });

  it('creates the sheet once it has', () => {
    const doc = new Y.Doc();
    expect(initNewStoreSheet(doc, 'd1', true)).toBe(true);
    expect(readStoreFormat(doc, 'd1')).toBe(2);
  });
});

describe('two devices that seed the same new sheet', () => {
  it('merge into one tab of 84 by 60', async () => {
    const [a, b] = seededTwice();
    sync(a, b);
    for (const doc of [a, b]) {
      const merged = await view(doc);
      expect(merged.tabs).toEqual([SEED_TAB_ID]);
      expect(merged.rows).toHaveLength(84);
      expect(merged.cols).toHaveLength(60);
      expect(storeHasContent(doc, ROOT)).toBe(false);
    }
  });

  it('keep what both typed before they met', async () => {
    const [a, b] = seededTwice();
    type(a, 's_0', 's_0', 'from a');
    type(b, 's_1', 's_1', 'from b');
    sync(a, b);
    for (const doc of [a, b]) {
      expect((await view(doc)).grid).toMatchObject({
        '0,0': { v: 'from a' },
        '1,1': { v: 'from b' },
      });
    }
  });

  it('delete and insert rows alike on both copies after a merge', async () => {
    const [a, b] = seededTwice();
    sync(a, b);
    const store = storeOf(a);
    store.apply([
      { op: 'delete', tab: SEED_TAB_ID, axis: 'rows', ids: ['s_0'] },
    ]);
    store.destroy();
    const afterDelete = await view(a);
    expect(afterDelete.rows).toHaveLength(83);
    expect(afterDelete.rows).not.toContain('s_0');

    const other = storeOf(a);
    other.apply([
      {
        op: 'insert',
        tab: SEED_TAB_ID,
        axis: 'rows',
        after: 's_1',
        ids: ['added'],
      },
    ]);
    other.destroy();
    sync(a, b);
    const rows = (await view(a)).rows;
    expect(rows.slice(0, 3)).toEqual(['s_1', 'added', 's_2']);
    expect(rows).toHaveLength(84);
    expect((await view(b)).rows).toEqual(rows);
  });

  it('keep a formula that names a seeded cell through a reload', async () => {
    const [a, b] = seededTwice();
    sync(a, b);
    const engine = await bindEngine(a);
    engine.edit((d) => updateCell(d, 0, 0, null, '5'));
    engine.edit((d) => updateCell(d, 0, 1, null, '=A1'));
    const reloaded = new Y.Doc();
    Y.applyUpdate(reloaded, Y.encodeStateAsUpdate(a));
    const again = await bindEngine(reloaded);
    expect(cellOf(again, 0, 1)).toMatchObject({ f: '=A1' });
  });
});

describe('rows changed before two seeds met', () => {
  const insert = (
    axis: 'rows' | 'cols',
    after: string | null,
    ids: string[],
  ): Command => ({ op: 'insert', tab: SEED_TAB_ID, axis, after, ids });

  /** Both stores open and live while the docs meet, as a mounted editor is. */
  async function meet(a: Y.Doc, b: Y.Doc) {
    const stores = [storeOf(a), storeOf(b)];
    for (const store of stores) {
      await store.open();
      await tabView(store, SEED_TAB_ID);
    }
    sync(a, b);
    sync(a, b);
    stores.forEach((store) => store.destroy());
    return [await view(a), await view(b)];
  }

  const change = async (doc: Y.Doc, ...commands: Command[]) => {
    const store = storeOf(doc);
    await store.open();
    await tabView(store, SEED_TAB_ID);
    store.apply(commands);
    store.destroy();
  };

  it.each([0, 1])(
    'keeps a row device %i inserted after the second row there',
    async (device) => {
      const docs = seededTwice();
      await change(docs[device], insert('rows', 's_1', ['x', 'y']));
      for (const merged of await meet(...docs)) {
        expect(merged.rows.slice(0, 5)).toEqual([
          's_0',
          's_1',
          'x',
          'y',
          's_2',
        ]);
        expect(merged.rows).toHaveLength(86);
      }
    },
  );

  it.each([0, 1])(
    'keeps a row device %i inserted at the start there',
    async (device) => {
      const docs = seededTwice();
      await change(docs[device], insert('rows', null, ['x']));
      for (const merged of await meet(...docs)) {
        expect(merged.rows.slice(0, 2)).toEqual(['x', 's_0']);
        expect(merged.rows).toHaveLength(85);
      }
    },
  );

  it.each([0, 1])(
    'keeps a column device %i inserted in place',
    async (device) => {
      const docs = seededTwice();
      await change(docs[device], insert('cols', 's_1', ['x']));
      for (const merged of await meet(...docs)) {
        expect(merged.cols.slice(0, 4)).toEqual(['s_0', 's_1', 'x', 's_2']);
        expect(merged.cols).toHaveLength(61);
      }
    },
  );

  it('keeps the rows both devices inserted', async () => {
    const [a, b] = seededTwice();
    await change(a, insert('rows', 's_1', ['fromA']));
    await change(b, insert('rows', 's_3', ['fromB']));
    const [first, second] = await meet(a, b);
    expect(first.rows.slice(0, 7)).toEqual([
      's_0',
      's_1',
      'fromA',
      's_2',
      's_3',
      'fromB',
      's_4',
    ]);
    expect(second.rows).toEqual(first.rows);
    expect(first.rows).toHaveLength(86);
  });

  it('places such rows when the sheet is opened after the docs met', async () => {
    const [a, b] = seededTwice();
    await change(b, insert('rows', 's_1', ['x']));
    sync(a, b);
    for (const doc of [a, b]) {
      expect((await view(doc)).rows.slice(0, 4)).toEqual([
        's_0',
        's_1',
        'x',
        's_2',
      ]);
    }
  });

  it('writes nothing on open when one device seeded the sheet', async () => {
    const [a] = seededTwice();
    await change(a, insert('rows', 's_1', ['x']));
    const before = Y.encodeStateAsUpdate(a);
    await view(a);
    expect(Y.encodeStateAsUpdate(a)).toEqual(before);
  });

  it('writes nothing on open for a read-only store', async () => {
    const [a, b] = seededTwice();
    await change(b, insert('rows', 's_1', ['x']));
    sync(a, b);
    const before = Y.encodeStateAsUpdate(a);
    const store = createSheetStore(a, ROOT, {
      getFingerprint: () => '',
      readOnly: true,
    });
    await store.open();
    store.destroy();
    expect(Y.encodeStateAsUpdate(a)).toEqual(before);
  });

  it('holds each such row once when both copies cleaned up before they met again', async () => {
    const [a, b] = seededTwice();
    await change(b, insert('rows', 's_1', ['x']));
    const fromA = Y.encodeStateAsUpdate(a);
    const fromB = Y.encodeStateAsUpdate(b);
    Y.applyUpdate(a, fromB, 'remote');
    Y.applyUpdate(b, fromA, 'remote');
    await view(a);
    await view(b);
    const [first, second] = await meet(a, b);
    expect(first.rows.slice(0, 4)).toEqual(['s_0', 's_1', 'x', 's_2']);
    expect(first.rows).toHaveLength(85);
    expect(second.rows).toEqual(first.rows);
  });
});

describe('the name of the first tab of a new sheet', () => {
  const rename: Command = {
    op: 'setTabProps',
    tab: SEED_TAB_ID,
    props: { name: 'Budget' },
  };

  const nameIn = async (doc: Y.Doc) => {
    const store = storeOf(doc);
    const meta = await store.open();
    store.destroy();
    return meta.tabs[0].props.name;
  };

  it('is Sheet1', async () => {
    const [a] = seededTwice();
    expect(await nameIn(a)).toBe('Sheet1');
  });

  it.each([0, 1])(
    'keeps the name device %i gave it before the seeds met',
    async (device) => {
      const docs = seededTwice();
      const store = storeOf(docs[device]);
      store.apply([rename]);
      store.destroy();
      sync(...docs);
      for (const doc of docs) expect(await nameIn(doc)).toBe('Budget');
    },
  );

  it('is reported as Sheet1 again when a rename is undone', async () => {
    const [a] = seededTwice();
    const store = storeOf(a);
    await store.open();
    const batches: ChangeBatch[] = [];
    store.onChange((batch) => batches.push(batch));
    store.apply([rename]);
    store.undo();
    expect(batches.at(-1)!.maps).toEqual([
      {
        tab: null,
        type: 'tabs',
        set: { [`${SEED_TAB_ID}:name`]: 'Sheet1' },
        deleted: [],
      },
    ]);
    expect((await store.open()).tabs[0].props.name).toBe('Sheet1');
    store.destroy();
  });

  it('comes back in a mounted editor when a rename is undone', async () => {
    const [a] = seededTwice();
    const engine = await bindEngine(a);
    expect(engine.ctx.luckysheetfile[0].name).toBe('Sheet1');
    engine.edit((d) => {
      d.luckysheetfile[0].name = 'Budget';
    });
    expect((await engine.store.open()).tabs[0].props.name).toBe('Budget');
    engine.binding.undo();
    expect(engine.ctx.luckysheetfile[0].name).toBe('Sheet1');
  });
});

describe('a new sheet whose local store could not be read', () => {
  it('is blocked and not seeded, so the editor can say why', () => {
    const doc = new Y.Doc();
    expect(isNewStoreSheetBlocked(doc, ROOT, false)).toBe(true);
    expect(initNewStoreSheet(doc, ROOT, false)).toBe(false);
    expect(storeHasContent(doc, ROOT)).toBe(false);
  });

  it('is not blocked once the local store has synced', () => {
    expect(isNewStoreSheetBlocked(new Y.Doc(), ROOT, true)).toBe(false);
  });

  it('is not blocked when the doc already holds a sheet', () => {
    const [seeded] = seededTwice();
    expect(isNewStoreSheetBlocked(seeded, ROOT, false)).toBe(false);
    const v1 = new Y.Doc();
    v1.getArray(ROOT).push([new Y.Map()]);
    expect(isNewStoreSheetBlocked(v1, ROOT, false)).toBe(false);
  });
});
