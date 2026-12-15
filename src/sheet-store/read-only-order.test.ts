import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { createSheetStore, initSheet } from './store';
import { ROOT, sync, view } from './testing';

const open = (doc: Y.Doc, readOnly: boolean | (() => boolean) = false) =>
  createSheetStore(doc, ROOT, {
    getFingerprint: () => '',
    get readOnly() {
      return typeof readOnly === 'function' ? readOnly() : readOnly;
    },
  });

const rows = Array.from({ length: 84 }, (_, i) => `r${i}`);

/** A new sheet seeded on its own by one device. */
const seeded = (client: number) => {
  const doc = new Y.Doc();
  doc.clientID = client;
  initSheet(doc, ROOT, [{ id: 'T', rows, cols: ['c0'] }], { sharedIds: true });
  return doc;
};

const insertAfter = (doc: Y.Doc, after: string, id: string) => {
  const store = open(doc);
  store.apply([{ op: 'insert', tab: 'T', axis: 'rows', after, ids: [id] }]);
  store.destroy();
};

/** Two seeded copies merged with no store open; `inserter` added a row. */
const merged = (inserter: 0 | 1, clients: [number, number]) => {
  const docs = clients.map(seeded);
  insertAfter(docs[inserter], 'r1', 'new');
  sync(docs[0], docs[1]);
  return docs[0];
};

describe('a read-only store over two seeded copies', () => {
  it.each([
    [0, [1, 2]],
    [1, [1, 2]],
    [0, [2, 1]],
    [1, [2, 1]],
  ] as const)(
    'reads an inserted row where a writable one does (inserted by %i, clients %o)',
    async (inserter, clients) => {
      const doc = merged(inserter, [...clients]);
      const copy = new Y.Doc();
      Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
      const before = Y.encodeStateAsUpdate(doc);

      const viewer = open(doc, true);
      const shown = (await view(viewer)).rows;
      expect(Y.encodeStateAsUpdate(doc)).toEqual(before);

      expect(shown).toEqual((await view(open(copy))).rows);
      expect(shown.indexOf('new')).toBe(2);
    },
  );

  it('shows it there when the other copy arrives while it is open', async () => {
    const [a, b] = [seeded(1), seeded(2)];
    insertAfter(b, 'r1', 'new');
    const viewer = open(a, true);
    await viewer.open();
    sync(a, b);
    expect((await view(viewer)).rows.indexOf('new')).toBe(2);
  });

  it('keeps the shown order when it becomes writable and is edited', async () => {
    const doc = merged(1, [1, 2]);
    let readOnly = true;
    const store = open(doc, () => readOnly);
    const shown = (await view(store)).rows;
    readOnly = false;
    store.apply([
      { op: 'insert', tab: 'T', axis: 'rows', after: 'new', ids: ['next'] },
    ]);
    const expected = [...shown];
    expected.splice(shown.indexOf('new') + 1, 0, 'next');
    expect((await view(store)).rows).toEqual(expected);
  });
});
