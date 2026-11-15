import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { resolverFromOrders, toA1 } from '../formula/convert';
import { createSheetStore, readStoreFormat, type SheetStore } from '../store';
import { sync, view } from '../testing';
import type { StoredFormula } from '../types';
import { migrateV1, openV1AsV2 } from './migrate';
import { cloneDoc, v1Doc, V1_ROOT } from './testing-v1';

const SHEETS = [
  {
    id: 'S1',
    name: 'Data',
    order: 0,
    row: 6,
    column: 3,
    cells: [
      [0, 0, { v: 1, m: '1' }],
      [1, 0, { v: 2, m: '2' }],
      [2, 0, { v: 3, m: '3', f: '=A1+A2' }],
      [3, 1, { v: 'bold', m: 'bold', bl: 1 }],
    ] as Array<[number, number, unknown]>,
    config: { merge: { '4_0': { r: 4, c: 0, rs: 1, cs: 2 } } },
  },
  {
    id: 'S2',
    name: 'Totals',
    order: 1,
    cells: [[0, 0, { v: 6, m: '6', f: '=SUM(Data!A1:A3)' }]] as Array<
      [number, number, unknown]
    >,
  },
];

const open = (doc: Y.Doc) =>
  createSheetStore(doc, V1_ROOT, { getFingerprint: () => '' });

async function shown(store: SheetStore) {
  const meta = await store.open();
  const tabs = [];
  for (const t of meta.tabs) {
    const v = await view(store, t.id);
    tabs.push({
      id: t.id,
      name: String(t.props.name),
      rows: v.rows,
      cols: v.cols,
      v,
    });
  }
  const resolver = resolverFromOrders(tabs);
  return tabs.map((t) => ({
    name: t.name,
    size: [t.rows.length, t.cols.length],
    cells: Object.fromEntries(
      t.v.chunks
        .flatMap((c) => c.cells)
        .map((cell) => [
          `${t.rows.indexOf(cell.row)},${t.cols.indexOf(cell.col)}`,
          cell.content?.fx
            ? toA1(cell.content.fx as StoredFormula, t.id, resolver)
            : (cell.content?.v ?? null),
        ]),
    ),
    merges: t.v.chunks[0].merges,
  }));
}

describe('v1 migration', () => {
  it('migrates in one transaction and opens with the same cells and formula text', async () => {
    const doc = v1Doc(SHEETS);
    let transactions = 0;
    doc.on('afterTransaction', () => (transactions += 1));
    expect(migrateV1(doc, V1_ROOT)).toBe(true);
    expect(transactions).toBe(1);
    expect(readStoreFormat(doc, V1_ROOT)).toBe(2);
    expect(await shown(open(doc))).toEqual([
      {
        name: 'Data',
        size: [6, 3],
        cells: { '0,0': 1, '1,0': 2, '2,0': '=A1+A2', '3,1': 'bold' },
        merges: {
          v1m4x0: {
            range: {
              kind: 'cells',
              r1: 'm_4',
              r2: 'm_4',
              c1: 'm_0',
              c2: 'm_1',
            },
          },
        },
      },
      {
        name: 'Totals',
        size: [1, 1],
        cells: { '0,0': '=SUM(Data!A1:A3)' },
        merges: {},
      },
    ]);
  });

  it('leaves the v1 data in place and does nothing on a second call', () => {
    const doc = v1Doc(SHEETS);
    const before = JSON.stringify(doc.getArray(V1_ROOT).toJSON());
    migrateV1(doc, V1_ROOT);
    expect(JSON.stringify(doc.getArray(V1_ROOT).toJSON())).toBe(before);
    expect(migrateV1(doc, V1_ROOT)).toBe(false);
  });

  it('two clients migrating the same sheet at once write the same entries and one copy of every row', async () => {
    const base = v1Doc(SHEETS);
    const a = cloneDoc(base, 1);
    const b = cloneDoc(base, 2);
    migrateV1(a, V1_ROOT);
    migrateV1(b, V1_ROOT);
    const storeA = open(a);
    const storeB = open(b);
    sync(a, b);
    sync(a, b);
    const viewA = await shown(storeA);
    expect(await shown(storeB)).toEqual(viewA);
    expect(viewA[0].size).toEqual([6, 3]);
    expect(a.getArray(`${V1_ROOT}/t/S1/rows`).length).toBe(6);
    expect(a.getArray(`${V1_ROOT}/tabOrder`).length).toBe(2);
    const fresh = cloneDoc(a, 3);
    expect(await shown(open(fresh))).toEqual(viewA);
  });

  it('keeps rows a device inserted before the other migration arrived where it put them, whichever client ID wins', async () => {
    for (const [idA, idB] of [
      [50, 10],
      [10, 50],
    ]) {
      const base = v1Doc(SHEETS);
      const a = cloneDoc(base, idA);
      const b = cloneDoc(base, idB);
      migrateV1(a, V1_ROOT);
      migrateV1(b, V1_ROOT);
      const storeA = open(a);
      const storeB = open(b);
      storeA.apply([
        { op: 'insert', tab: 'S1', axis: 'rows', after: 'm_2', ids: ['newA'] },
      ]);
      storeB.apply([
        {
          op: 'insert',
          tab: 'S1',
          axis: 'rows',
          after: 'm_4',
          ids: ['newB1', 'newB2'],
        },
      ]);
      storeB.apply([
        {
          op: 'insert',
          tab: 'S1',
          axis: 'rows',
          after: 'newB2',
          ids: ['newB3'],
        },
      ]);
      for (let round = 0; round < 3; round += 1) sync(a, b);
      const expected = [
        'm_0',
        'm_1',
        'm_2',
        'newA',
        'm_3',
        'm_4',
        'newB1',
        'newB2',
        'newB3',
        'm_5',
      ];
      expect((await view(storeA, 'S1')).rows).toEqual(expected);
      expect((await view(storeB, 'S1')).rows).toEqual(expected);
      expect(a.getArray(`${V1_ROOT}/t/S1/rows`).length).toBe(10);
    }
  });

  it('keeps rows and columns a device inserted at the start of its own copy before the other migration arrived, whichever client ID wins', async () => {
    for (const [idA, idB] of [
      [50, 10],
      [10, 50],
    ]) {
      const base = v1Doc(SHEETS);
      const a = cloneDoc(base, idA);
      const b = cloneDoc(base, idB);
      migrateV1(a, V1_ROOT);
      migrateV1(b, V1_ROOT);
      const storeA = open(a);
      const storeB = open(b);
      for (const [axis, id] of [
        ['rows', 'topB'],
        ['rows', 'topB0'],
        ['cols', 'leftB'],
      ] as const) {
        storeB.apply([
          { op: 'insert', tab: 'S1', axis, after: null, ids: [id] },
        ]);
      }
      for (let round = 0; round < 3; round += 1) sync(a, b);
      const expected = {
        rows: ['topB0', 'topB', 'm_0', 'm_1', 'm_2', 'm_3', 'm_4', 'm_5'],
        cols: ['leftB', 'm_0', 'm_1', 'm_2'],
      };
      for (const store of [storeA, storeB]) {
        const { rows, cols } = await view(store, 'S1');
        expect({ rows, cols }).toEqual(expected);
      }
    }
  });

  it('gives viewers a read-only v2 view without writing to the live document', async () => {
    const doc = v1Doc(SHEETS);
    const before = Y.encodeStateVector(doc);
    const { store, dispose } = openV1AsV2(doc, V1_ROOT);
    expect((await shown(store))[0].cells['2,0']).toBe('=A1+A2');
    expect(Y.encodeStateVector(doc)).toEqual(before);
    expect(readStoreFormat(doc, V1_ROOT)).toBe(1);
    dispose();
  });

  it('deleting a migrated row keeps the column with the same number, through compaction', async () => {
    let now = 1_000;
    const doc = v1Doc([
      {
        id: 'S1',
        name: 'Data',
        order: 0,
        row: 5,
        column: 5,
        cells: [
          [0, 2, { v: 'C1', m: 'C1' }],
          [4, 4, { v: 'E5', m: 'E5' }],
        ],
      },
    ]);
    migrateV1(doc, V1_ROOT);
    const store = createSheetStore(doc, V1_ROOT, {
      getFingerprint: () => '',
      now: () => now,
    });
    store.apply([{ op: 'delete', tab: 'S1', axis: 'rows', ids: ['m_2'] }]);
    now += 2 * 24 * 3600 * 1000;
    store.compact();
    const v = await view(store, 'S1');
    expect(v.cols).toHaveLength(5);
    expect(v.grid['0,2']).toEqual({ v: 'C1', m: 'C1' });
    expect(v.grid['3,4']).toEqual({ v: 'E5', m: 'E5' });
  });
});
