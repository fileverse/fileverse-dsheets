import { describe, expect, it } from 'vitest';
import { makePeers, sync } from './testing';

describe('sheet store: change batches', () => {
  it('emits one local batch per apply with the step meta, and a remote batch on the peer', () => {
    const [a, b] = makePeers(2);
    a.store.apply(
      [
        {
          op: 'setCells',
          tab: 'T',
          cells: [{ row: 'r0', col: 'c0', content: { v: 1 } }],
        },
        { op: 'insert', tab: 'T', axis: 'rows', after: 'r0', ids: ['n1'] },
      ],
      { sel: 'A1' },
    );
    expect(a.batches).toHaveLength(1);
    expect(a.batches[0]).toMatchObject({
      origin: 'local',
      meta: { sel: 'A1' },
    });
    sync(a.doc, b.doc);
    const remote = b.batches.at(-1)!;
    expect(remote.origin).toBe('remote');
    expect(remote.maps).toContainEqual({
      tab: 'T',
      type: 'cells',
      set: { 'r0:c0': { v: 1 } },
      deleted: [],
    });
    expect(remote.orders).toContainEqual({
      tab: 'T',
      type: 'rows',
      order: ['r0', 'n1', 'r1', 'r2', 'r3', 'r4'],
      previous: ['r0', 'r1', 'r2', 'r3', 'r4'],
    });
  });

  it('reports a deleted key', () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r0', col: 'c0', content: { v: 1 } }],
      },
    ]);
    sync(a.doc, b.doc);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r0', col: 'c0', content: null }],
      },
    ]);
    sync(a.doc, b.doc);
    expect(b.batches.at(-1)!.maps).toEqual([
      { tab: 'T', type: 'cells', set: {}, deleted: ['r0:c0'] },
    ]);
  });

  it('removes a duplicate left by two concurrent moves without a batch, since nothing visible changes', () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r1'], after: 'r3' },
    ]);
    b.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r1'], after: null },
    ]);
    sync(a.doc, b.doc);
    expect(a.doc.getArray('sheet1/t/T/rows').length).toBe(5);
    expect(a.batches.map((x) => x.origin)).toEqual(['local', 'remote']);
  });
});
