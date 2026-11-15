import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { migratedAxisId } from '../ids';
import { tabTypeName } from '../layout';
import { createSheetStore, type SheetStore } from '../store';
import { sync, view } from '../testing';
import { watchV1Inbox, type InboxSkip } from './inbox';
import { migrateV1, openV1AsV2 } from './migrate';
import {
  cloneDoc,
  v1Doc,
  v1SheetMap,
  V1_ROOT,
  writeV1Cells,
} from './testing-v1';

const column = (n: number) =>
  Array.from(
    { length: n },
    (_, r) =>
      [r, 0, { v: `row${r}`, m: `row${r}` }] as [number, number, unknown],
  );

/** The cell rewrites of a v1 row insert at row 2 of `column(10)`; the insert also sets `row`. */
const insertAtRow2 = () => {
  const writes: Array<[number, number, unknown]> = [[2, 0, undefined]];
  for (let r = 2; r < 10; r += 1)
    writes.push([r + 1, 0, { v: `row${r}`, m: `row${r}` }]);
  return writes;
};

function setup() {
  const base = v1Doc([
    {
      id: 'S1',
      name: 'Data',
      order: 0,
      row: 12,
      column: 3,
      cells: column(10),
      hyperlink: {},
      calcChain: {},
    },
    { id: 'S2', name: 'Other', order: 1, row: 4, column: 2, cells: column(3) },
  ]);
  const old = cloneDoc(base, 7);
  const v2 = cloneDoc(base, 8);
  migrateV1(v2, V1_ROOT);
  const skips: InboxSkip[] = [];
  const stop = watchV1Inbox(v2, V1_ROOT, { onSkip: (s) => skips.push(s) });
  const store = createSheetStore(v2, V1_ROOT, { getFingerprint: () => '' });
  const cell = async (r: number, c: number, tab = 'S1') => {
    const v = await view(store, tab);
    return v.grid[`${r},${c}`];
  };
  const style = (r: number, c: number, tab = 'S1') => {
    const prefix = `${migratedAxisId(r)}:${migratedAxisId(c)}:`;
    const map = v2.getMap(tabTypeName(V1_ROOT, tab, 'format'));
    return Object.fromEntries(
      [...map.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => [key.slice(prefix.length), value]),
    );
  };
  return { old, v2, store, skips, stop, cell, style };
}

describe('v1 inbox', () => {
  it("replays an old client's cell edit into the cell it saw, with the cell's own style", async () => {
    const { old, v2, cell, style } = setup();
    writeV1Cells(old, 0, [[3, 1, { v: 'late', m: 'late', bl: 1 }]]);
    sync(old, v2);
    expect(await cell(3, 1)).toEqual({ v: 'late', m: 'late' });
    expect(style(3, 1)).toEqual({ bl: 1 });
  });

  it("replays an old client's clear and formula", async () => {
    const { old, v2, store, cell } = setup();
    writeV1Cells(old, 0, [
      [2, 0, undefined],
      [11, 1, { v: 3, f: '=A1&A2' }],
    ]);
    sync(old, v2);
    expect(await cell(2, 0)).toBeUndefined();
    const v = await view(store, 'S1');
    const formula = v.chunks
      .flatMap((c) => c.cells)
      .find((c) => c.row === 'm_11')!;
    expect(formula.content?.fx).toEqual({
      s: ['=', 0, '&', 1],
      refs: [
        { t: 'cell', r: 'm_0', c: 'm_0' },
        { t: 'cell', r: 'm_1', c: 'm_0' },
      ],
    });
    expect(formula.result).toEqual({ v: 3 });
  });

  it('replays a sort by position, moving each cell with its own style, and a clear drops the style', async () => {
    const { old, v2, skips, cell, style } = setup();
    writeV1Cells(
      old,
      0,
      Array.from({ length: 10 }, (_, r) => [
        r,
        0,
        { v: `row${9 - r}`, m: `row${9 - r}`, fc: `#00000${9 - r}` },
      ]),
    );
    sync(old, v2);
    expect(await cell(0, 0)).toEqual({ v: 'row9', m: 'row9' });
    expect(style(0, 0)).toEqual({ fc: '#000009' });
    writeV1Cells(old, 0, [[0, 0, undefined]]);
    sync(old, v2);
    expect(await cell(0, 0)).toBeUndefined();
    expect(style(0, 0)).toEqual({});
    expect(skips).toEqual([]);
  });

  it('replays a paste that looks like an insert, and repeated edits, because the grid size did not change', async () => {
    const { old, v2, skips, cell } = setup();
    writeV1Cells(old, 0, insertAtRow2());
    writeV1Cells(
      old,
      0,
      Array.from({ length: 10 }, (_, r) => [r, 1, { v: 'Done', m: 'Done' }]),
    );
    sync(old, v2);
    expect(await cell(3, 0)).toEqual({ v: 'row2', m: 'row2' });
    expect(await cell(5, 1)).toEqual({ v: 'Done', m: 'Done' });
    expect(skips).toEqual([]);
  });

  it('blocks a tab whose row count changes, and every later v1 edit to it, from any old client', async () => {
    const { old, v2, skips, cell } = setup();
    writeV1Cells(old, 0, insertAtRow2(), { row: 13 });
    sync(old, v2);
    expect(await cell(3, 0)).toEqual({ v: 'row3', m: 'row3' });
    expect(skips).toEqual([{ tab: 'S1', reason: 'grid-size', cells: 9 }]);
    const reloaded = cloneDoc(old, 9);
    writeV1Cells(reloaded, 0, [[7, 1, { v: 'note', m: 'note' }]]);
    sync(reloaded, v2);
    expect(await cell(7, 1)).toBeUndefined();
    expect(skips.map((s) => s.reason)).toEqual(['grid-size', 'blocked']);
  });

  it('blocks on a column count change, and on a count that arrives in an update of its own', () => {
    for (const fields of [{ column: 4 }, { row: 11 }]) {
      const { old, v2, skips } = setup();
      writeV1Cells(old, 0, [], fields);
      sync(old, v2);
      expect(skips).toEqual([{ tab: 'S1', reason: 'grid-size', cells: 0 }]);
      expect(v2.getMap(`${V1_ROOT}/meta`).get('v1Blocked:S1')).toBe(1);
    }
  });

  it('does not block a tab on a row or column count written with the value it had', async () => {
    const { old, v2, skips, cell } = setup();
    writeV1Cells(old, 0, [[3, 1, { v: 'x', m: 'x' }]], { row: 12, column: 3 });
    sync(old, v2);
    expect(await cell(3, 1)).toEqual({ v: 'x', m: 'x' });
    expect(skips).toEqual([]);
    expect(v2.getMap(`${V1_ROOT}/meta`).has('v1Blocked:S1')).toBe(false);
  });

  it("places a cell by its value's row and column, as the migration does", async () => {
    const { old, v2, cell } = setup();
    const sheet = old.getArray<Y.Map<unknown>>(V1_ROOT).get(0);
    const celldata = sheet.get('celldata') as Y.Map<unknown>;
    celldata.set('5_1', { r: 6, c: 1, v: { v: 'moved', m: 'moved' } });
    sync(old, v2);
    expect(await cell(6, 1)).toEqual({ v: 'moved', m: 'moved' });
    expect(await cell(5, 1)).toBeUndefined();
    celldata.delete('5_1');
    sync(old, v2);
    expect(await cell(6, 1)).toBeUndefined();
  });

  it('replays the cells of a legacy array celldata that an old client turns into a map', async () => {
    const legacy = new Y.Map<unknown>();
    legacy.set('id', 'S1');
    legacy.set('name', 'Data');
    legacy.set('order', 0);
    legacy.set('row', 4);
    legacy.set('column', 2);
    legacy.set('celldata', [{ r: 0, c: 0, v: { v: 'a', m: 'a' } }]);
    const base = v1Doc([legacy]);
    const old = cloneDoc(base, 7);
    const v2 = cloneDoc(base, 8);
    migrateV1(v2, V1_ROOT);
    const skips: InboxSkip[] = [];
    watchV1Inbox(v2, V1_ROOT, { onSkip: (s) => skips.push(s) });
    const store = createSheetStore(v2, V1_ROOT, { getFingerprint: () => '' });
    const sheet = old.getArray<Y.Map<unknown>>(V1_ROOT).get(0);
    old.transact(() => {
      const cells = new Y.Map<unknown>();
      sheet.set('celldata', cells);
      cells.set('2_1', { r: 2, c: 1, v: { v: 'new', m: 'new' } });
    });
    sync(old, v2);
    expect((await view(store, 'S1')).grid['2,1']).toEqual({
      v: 'new',
      m: 'new',
    });
    expect(skips).toEqual([]);
  });

  it('counts every other v1 write it does not replay, by kind', () => {
    const { old, v2, skips } = setup();
    const sheets = old.getArray<Y.Map<unknown>>(V1_ROOT);
    const sheet = sheets.get(0);
    const writes = [
      () =>
        (sheet.get('hyperlink') as Y.Map<unknown>).set('1_1', {
          linkType: 'webpage',
          linkAddress: 'https://example.com',
        }),
      () => sheet.set('name', 'Renamed'),
      () => (sheet.get('calcChain') as Y.Map<unknown>).set('0_0', {}),
      () => old.getMap(`${V1_ROOT}:commentAnchors`).set('k1', 'S1_1_1'),
      () => old.getMap(`${V1_ROOT}:definedNames`).set('dn', { name: 'Rate' }),
      () => sheets.push([v1SheetMap({ id: 'S3', name: 'New', order: 2 })]),
    ];
    for (const write of writes) {
      write();
      sync(old, v2);
    }
    expect(skips).toEqual([
      { tab: 'S1', reason: 'not-replayed', kind: 'hyperlink', cells: 1 },
      { tab: 'S1', reason: 'not-replayed', kind: 'name', cells: 1 },
      { tab: null, reason: 'not-replayed', kind: 'commentAnchors', cells: 1 },
      { tab: null, reason: 'not-replayed', kind: 'definedNames', cells: 1 },
      { tab: null, reason: 'not-replayed', kind: 'sheet', cells: 1 },
    ]);
  });

  it('known gap: released code sends the count after the moved cells, so those cells replay once before the block', async () => {
    const { old, v2, skips, cell } = setup();
    writeV1Cells(old, 0, insertAtRow2());
    sync(old, v2);
    writeV1Cells(old, 0, [], { row: 13 });
    sync(old, v2);
    expect(await cell(3, 0)).toEqual({ v: 'row2', m: 'row2' });
    writeV1Cells(old, 0, [[7, 1, { v: 'note', m: 'note' }]]);
    sync(old, v2);
    expect(await cell(7, 1)).toBeUndefined();
    expect(skips).toEqual([
      { tab: 'S1', reason: 'grid-size', cells: 0 },
      { tab: 'S1', reason: 'blocked', cells: 1 },
    ]);
  });

  it('skips the inserted tab of a merged offline session whole, typed edits included, and replays the other tabs', async () => {
    const { old, v2, skips, cell } = setup();
    writeV1Cells(
      old,
      0,
      Array.from({ length: 10 }, (_, r) => [
        r,
        2,
        { v: `typed${r}`, m: `typed${r}` },
      ]),
    );
    writeV1Cells(old, 1, [[1, 1, { v: 'other', m: 'other' }]]);
    writeV1Cells(old, 0, insertAtRow2(), { row: 13 });
    sync(old, v2);
    expect(await cell(0, 2)).toBeUndefined();
    expect(await cell(3, 0)).toEqual({ v: 'row3', m: 'row3' });
    expect(await cell(1, 1, 'S2')).toEqual({ v: 'other', m: 'other' });
    expect(skips).toEqual([{ tab: 'S1', reason: 'grid-size', cells: 19 }]);
  });

  it('does not replay a formula that names a blocked tab, in the same update or later', async () => {
    const { old, v2, skips, cell } = setup();
    writeV1Cells(old, 0, insertAtRow2(), { row: 13 });
    writeV1Cells(old, 1, [
      [0, 1, { v: 'row4', f: '=Data!A6' }],
      [1, 1, { v: 'row0', f: '=A1' }],
    ]);
    sync(old, v2);
    writeV1Cells(old, 1, [[2, 1, { v: 0, f: "=COUNTA('Data'!A1:A3)" }]]);
    sync(old, v2);
    expect(await cell(0, 1, 'S2')).toBeUndefined();
    expect(await cell(2, 1, 'S2')).toBeUndefined();
    expect(await cell(1, 1, 'S2')).toEqual({
      fx: { s: ['=', 0], refs: [{ t: 'cell', r: 'm_0', c: 'm_0' }] },
    });
    expect(skips).toEqual([
      { tab: 'S1', reason: 'grid-size', cells: 9 },
      { tab: 'S2', reason: 'refers-to-blocked', cells: 1 },
      { tab: 'S2', reason: 'refers-to-blocked', cells: 1 },
    ]);
  });

  it('adds the rows an old client typed below the migrated grid', async () => {
    const { old, v2, store, skips, cell } = setup();
    writeV1Cells(old, 0, [
      [14, 0, { v: 'far', m: 'far' }],
      [2000, 0, { v: 'too far', m: 'too far' }],
    ]);
    sync(old, v2);
    expect(await cell(14, 0)).toEqual({ v: 'far', m: 'far' });
    expect((await view(store, 'S1')).rows).toHaveLength(15);
    expect(skips).toEqual([{ tab: 'S1', reason: 'out-of-range', cells: 1 }]);
  });

  it('every v2 client agrees a blocked tab stays blocked', () => {
    const { old, v2 } = setup();
    const other = cloneDoc(v2, 9);
    writeV1Cells(old, 0, insertAtRow2(), { row: 13 });
    sync(old, v2);
    sync(v2, other);
    expect(other.getMap(`${V1_ROOT}/meta`).get('v1Blocked:S1')).toBe(1);
  });

  it('ignores an insert the migration already covered, when it reaches a client after the migration', () => {
    const base = v1Doc([
      {
        id: 'S1',
        name: 'Data',
        order: 0,
        row: 12,
        column: 3,
        cells: column(10),
      },
    ]);
    const old = cloneDoc(base, 7);
    writeV1Cells(old, 0, insertAtRow2(), { row: 13 });
    const migrator = cloneDoc(base, 8);
    Y.applyUpdate(migrator, Y.encodeStateAsUpdate(old), 'remote');
    const updates: Uint8Array[] = [];
    migrator.on('update', (update: Uint8Array) => updates.push(update));
    migrateV1(migrator, V1_ROOT);
    const late = cloneDoc(base, 9);
    Y.applyUpdate(late, Y.mergeUpdates(updates), 'remote');
    const skips: InboxSkip[] = [];
    watchV1Inbox(late, V1_ROOT, { onSkip: (s) => skips.push(s) });
    const cells = late.getMap(tabTypeName(V1_ROOT, 'S1', 'cells'));
    cells.set('m_5:m_0', { v: 'newer' });
    Y.applyUpdate(late, Y.encodeStateAsUpdate(old), 'remote');
    expect(cells.get('m_5:m_0')).toEqual({ v: 'newer' });
    expect(skips).toEqual([]);
    expect(late.getMap(`${V1_ROOT}/meta`).has('v1Blocked:S1')).toBe(false);
  });

  it("feeds a viewer's in-memory view with old clients' edits", async () => {
    const base = v1Doc([
      { id: 'S1', name: 'Data', order: 0, row: 4, column: 2, cells: column(3) },
    ]);
    const live = cloneDoc(base, 5);
    const old = cloneDoc(base, 6);
    const { store, dispose } = openV1AsV2(live, V1_ROOT);
    writeV1Cells(old, 0, [[1, 1, { v: 'x', m: 'x' }]]);
    Y.applyUpdate(
      live,
      Y.encodeStateAsUpdate(old, Y.encodeStateVector(live)),
      'remote',
    );
    expect((await view(store, 'S1')).grid['1,1']).toEqual({ v: 'x', m: 'x' });
    dispose();
  });
});

describe('v1 inbox catch-up', () => {
  const oneSheet = () =>
    v1Doc([
      {
        id: 'S1',
        name: 'Data',
        order: 0,
        row: 12,
        column: 3,
        cells: column(10),
      },
    ]);

  /** A sheet migrated by one device while an old client edited offline; nothing has replayed those edits. */
  function offline(
    edit: (old: Y.Doc) => void,
    afterMigration?: (store: SheetStore) => void,
  ) {
    const base = oneSheet();
    const old = cloneDoc(base, 7);
    const migrator = cloneDoc(base, 8);
    migrateV1(migrator, V1_ROOT);
    afterMigration?.(
      createSheetStore(migrator, V1_ROOT, { getFingerprint: () => '' }),
    );
    edit(old);
    const state = Y.mergeUpdates([
      Y.encodeStateAsUpdate(migrator),
      Y.encodeStateAsUpdate(old),
    ]);
    return { old, migrator, state };
  }

  function attach(state: Uint8Array, clientID: number) {
    const doc = new Y.Doc();
    doc.clientID = clientID;
    Y.applyUpdate(doc, state, 'remote');
    const skips: InboxSkip[] = [];
    const stop = watchV1Inbox(doc, V1_ROOT, { onSkip: (s) => skips.push(s) });
    const store = createSheetStore(doc, V1_ROOT, { getFingerprint: () => '' });
    const cell = async (r: number, c: number) =>
      (await view(store, 'S1')).grid[`${r},${c}`];
    return { doc, store, skips, stop, cell };
  }

  it('replays an old client edit already in the document when it attaches', async () => {
    const { state } = offline((old) =>
      writeV1Cells(old, 0, [[1, 1, { v: 'offline', m: 'offline' }]]),
    );
    const { cell, skips } = attach(state, 20);
    expect(await cell(1, 1)).toEqual({ v: 'offline', m: 'offline' });
    expect(skips).toEqual([]);
  });

  it('replays a clear of a migrated cell that nothing has written since', async () => {
    const { state } = offline((old) =>
      writeV1Cells(old, 0, [[0, 0, undefined]]),
    );
    const { cell } = attach(state, 20);
    expect(await cell(0, 0)).toBeUndefined();
    expect(await cell(1, 0)).toEqual({ v: 'row1', m: 'row1' });
  });

  it('keeps a v2 edit made after the migration when an old client cleared the cell', async () => {
    const { state } = offline(
      (old) => writeV1Cells(old, 0, [[0, 0, undefined]]),
      (store) =>
        store.apply([
          {
            op: 'setCells',
            tab: 'S1',
            cells: [{ row: 'm_0', col: 'm_0', content: { v: 'v2' } }],
          },
        ]),
    );
    const { cell } = attach(state, 20);
    expect(await cell(0, 0)).toEqual({ v: 'v2' });
  });

  it('replays nothing twice: a second attach writes nothing, and a later device keeps a v2 edit made since', async () => {
    const { state } = offline((old) =>
      writeV1Cells(old, 0, [[1, 1, { v: 'offline', m: 'offline' }]]),
    );
    const first = attach(state, 20);
    const second = attach(state, 21);
    sync(first.doc, second.doc);
    expect(await second.cell(1, 1)).toEqual({ v: 'offline', m: 'offline' });
    first.stop();
    const updates: Uint8Array[] = [];
    first.doc.on('update', (u: Uint8Array) => updates.push(u));
    watchV1Inbox(first.doc, V1_ROOT);
    expect(updates).toHaveLength(0);
    first.store.apply([
      {
        op: 'setCells',
        tab: 'S1',
        cells: [{ row: 'm_1', col: 'm_1', content: { v: 'v2 edit' } }],
      },
    ]);
    const later = attach(Y.encodeStateAsUpdate(first.doc), 22);
    expect(await later.cell(1, 1)).toEqual({ v: 'v2 edit' });
  });

  it('starts when the migration arrives, if attached before it', async () => {
    const { state } = offline((old) =>
      writeV1Cells(old, 0, [[1, 1, { v: 'offline', m: 'offline' }]]),
    );
    const doc = new Y.Doc();
    doc.clientID = 20;
    watchV1Inbox(doc, V1_ROOT);
    Y.applyUpdate(doc, state, 'remote');
    const store = createSheetStore(doc, V1_ROOT, { getFingerprint: () => '' });
    expect((await view(store, 'S1')).grid['1,1']).toEqual({
      v: 'offline',
      m: 'offline',
    });
  });

  it('blocks a tab whose row count an old client changed while no inbox ran, and remembers a same-value write it saw live', () => {
    const changed = offline((old) => writeV1Cells(old, 0, [], { row: 13 }));
    const blocked = attach(changed.state, 20);
    expect(blocked.skips).toEqual([
      { tab: 'S1', reason: 'grid-size', cells: 0 },
    ]);
    const same = offline(() => {});
    const live = attach(same.state, 20);
    const old = cloneDoc(live.doc, 7);
    writeV1Cells(old, 0, [], { row: 12 });
    sync(old, live.doc);
    expect(live.skips).toEqual([]);
    const later = attach(Y.encodeStateAsUpdate(live.doc), 21);
    expect(later.skips).toEqual([]);
    expect(later.doc.getMap(`${V1_ROOT}/meta`).has('v1Blocked:S1')).toBe(false);
  });

  it('catches up on a device whose migration lost to one that had not seen an old client edit, and a later device keeps a v2 edit made since', async () => {
    const out: Record<string, unknown> = {};
    for (const [idA, idB] of [
      [20, 30],
      [30, 20],
    ]) {
      const base = oneSheet();
      const old = cloneDoc(base, 7);
      writeV1Cells(old, 0, [[0, 0, { v: 'old edit', m: 'old edit' }]]);
      const a = cloneDoc(base, idA);
      sync(old, a);
      const b = cloneDoc(base, idB);
      migrateV1(a, V1_ROOT);
      migrateV1(b, V1_ROOT);
      watchV1Inbox(a, V1_ROOT);
      const store = createSheetStore(a, V1_ROOT, { getFingerprint: () => '' });
      Y.applyUpdate(
        a,
        Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)),
        'remote',
      );
      const merged = (await view(store, 'S1')).grid['0,0'];
      store.apply([
        {
          op: 'setCells',
          tab: 'S1',
          cells: [{ row: 'm_0', col: 'm_0', content: { v: 'v2 edit' } }],
        },
      ]);
      const later = attach(Y.encodeStateAsUpdate(a), 40);
      out[`A=${idA},B=${idB}`] = { merged, later: await later.cell(0, 0) };
    }
    const expected = {
      merged: { v: 'old edit', m: 'old edit' },
      later: { v: 'v2 edit' },
    };
    expect(out).toEqual({ 'A=20,B=30': expected, 'A=30,B=20': expected });
  });

  it('starts and catches up when the migration arrives before the v1 data, whether or not the v1 array was opened first', async () => {
    const out: Record<string, unknown> = {};
    for (const opened of [false, true]) {
      const base = oneSheet();
      const old = cloneDoc(base, 7);
      const migrator = cloneDoc(base, 8);
      migrateV1(migrator, V1_ROOT);
      writeV1Cells(old, 0, [[1, 1, { v: 'offline', m: 'offline' }]]);
      const doc = new Y.Doc();
      doc.clientID = 20;
      if (opened) doc.getArray(V1_ROOT);
      watchV1Inbox(doc, V1_ROOT);
      Y.applyUpdate(
        doc,
        Y.encodeStateAsUpdate(migrator, Y.encodeStateVector(base)),
        'remote',
      );
      const store = createSheetStore(doc, V1_ROOT, {
        getFingerprint: () => '',
      });
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(old), 'remote');
      out[opened ? 'opened' : 'not opened'] = (await view(store, 'S1')).grid[
        '1,1'
      ];
    }
    const offlineEdit = { v: 'offline', m: 'offline' };
    expect(out).toEqual({ 'not opened': offlineEdit, opened: offlineEdit });
  });

  it('a catch-up clear removes the style the migration or a replay wrote, and keeps a v2 style edit made since', async () => {
    const { state } = offline(
      (old) =>
        writeV1Cells(old, 0, [
          [0, 0, undefined],
          [1, 1, { v: 'x', m: 'x', bl: 1 }],
        ]),
      (store) =>
        store.apply([
          {
            op: 'setFormat',
            tab: 'S1',
            cells: [{ row: 'm_0', col: 'm_0', props: { bl: 1 } }],
          },
        ]),
    );
    const first = attach(state, 20);
    const format = (doc: Y.Doc) =>
      doc.getMap(tabTypeName(V1_ROOT, 'S1', 'format'));
    expect(await first.cell(0, 0)).toBeUndefined();
    expect(format(first.doc).get('m_0:m_0:bl')).toBe(1);
    expect(format(first.doc).get('m_1:m_1:bl')).toBe(1);
    first.stop();
    const old = cloneDoc(first.doc, 7);
    writeV1Cells(old, 0, [[1, 1, undefined]]);
    const later = attach(
      Y.mergeUpdates([
        Y.encodeStateAsUpdate(first.doc),
        Y.encodeStateAsUpdate(old),
      ]),
      21,
    );
    expect(await later.cell(1, 1)).toBeUndefined();
    expect(format(later.doc).has('m_1:m_1:bl')).toBe(false);
    expect(format(later.doc).get('m_0:m_0:bl')).toBe(1);
  });
});
