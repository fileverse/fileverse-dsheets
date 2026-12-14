import { describe, expect, it } from 'vitest';
import { makePeers, sync, view } from './testing';

describe('sheet store: undo', () => {
  it('undoes only my own edits, one apply per step, and carries the step meta', async () => {
    const [a, b] = makePeers(2);
    a.store.apply(
      [
        {
          op: 'setCells',
          tab: 'T',
          cells: [{ row: 'r0', col: 'c0', content: { v: 1 } }],
        },
      ],
      { sel: 'A1' },
    );
    a.store.apply(
      [
        {
          op: 'setCells',
          tab: 'T',
          cells: [{ row: 'r1', col: 'c0', content: { v: 2 } }],
        },
        {
          op: 'setFormat',
          tab: 'T',
          cells: [{ row: 'r1', col: 'c0', props: { bl: 1 } }],
        },
      ],
      { sel: 'A2' },
    );
    b.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r2', col: 'c0', content: { v: 'b' } }],
      },
    ]);
    sync(a.doc, b.doc);
    a.store.undo();
    const batch = a.batches.at(-1)!;
    expect(batch.origin).toBe('undo');
    expect(batch.meta).toEqual({ sel: 'A2' });
    expect(batch.history).toEqual({ undo: 1, redo: 1 });
    expect((await view(a.store)).grid).toEqual({
      '0,0': { v: 1 },
      '2,0': { v: 'b' },
    });
    a.store.redo();
    expect(a.batches.at(-1)!.origin).toBe('redo');
    expect(a.batches.at(-1)!.meta).toEqual({ sel: 'A2' });
    expect((await view(a.store)).grid['1,0']).toEqual({ v: 2 });
  });

  it('undoing an edit to a row a collaborator has since moved restores it in the moved row', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r1', col: 'c0', content: { v: 'old' } }],
      },
    ]);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r1', col: 'c0', content: { v: 'new' } }],
      },
    ]);
    sync(a.doc, b.doc);
    b.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r1'], after: 'r4' },
    ]);
    sync(a.doc, b.doc);
    a.store.undo();
    const v = await view(a.store);
    expect(v.rows.at(-1)).toBe('r1');
    expect(v.grid['4,0']).toEqual({ v: 'old' });
  });

  it('undo after a collaborator deleted the row I edited leaves the row deleted', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r1', col: 'c0', content: { v: 1 } }],
      },
    ]);
    sync(a.doc, b.doc);
    b.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r1'] }]);
    sync(a.doc, b.doc);
    a.store.undo();
    const v = await view(a.store);
    expect(v.rows).not.toContain('r1');
    expect(v.grid).toEqual({});
  });

  it('undo of a row delete brings the row back with its cells and range ends', async () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r4', col: 'c0', content: { v: 9 } }],
      },
      {
        op: 'setEntry',
        tab: 'T',
        type: 'merges',
        id: 'm1',
        value: {
          range: { kind: 'cells', r1: 'r3', r2: 'r4', c1: 'c0', c2: 'c0' },
        },
      },
    ]);
    a.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r4'] }]);
    a.store.undo();
    const v = await view(a.store);
    expect(v.rows).toEqual(['r0', 'r1', 'r2', 'r3', 'r4']);
    expect(v.grid['4,0']).toEqual({ v: 9 });
    expect(v.chunks[0].merges).toEqual({
      m1: { range: { kind: 'cells', r1: 'r3', r2: 'r4', c1: 'c0', c2: 'c0' } },
    });
  });

  it('results and clean-ups are never undone', async () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r0', col: 'c0', content: { f: '=1+1' } }],
      },
    ]);
    a.store.writeResults('T', [{ row: 'r0', col: 'c0', result: { v: 2 } }]);
    a.store.undo();
    const cell = (await view(a.store)).chunks[0].cells.find(
      (c) => c.row === 'r0',
    );
    expect(cell?.content).toBeUndefined();
    expect(cell?.result).toEqual({ v: 2 });
  });

  it('carries the meta of the step undo actually reverts, when Yjs skips one that changes nothing', () => {
    const [a, b] = makePeers(2);
    a.store.apply(
      [
        {
          op: 'setCells',
          tab: 'T',
          cells: [{ row: 'r0', col: 'c0', content: { v: 1 } }],
        },
      ],
      { sel: 's1' },
    );
    a.store.apply(
      [{ op: 'insert', tab: 'T', axis: 'rows', after: 'r4', ids: ['n1'] }],
      { sel: 's2' },
    );
    sync(a.doc, b.doc);
    b.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['n1'] }]);
    sync(a.doc, b.doc);
    a.batches.length = 0;
    a.store.undo();
    a.store.redo();
    expect(
      a.batches
        .filter((x) => x.origin === 'undo' || x.origin === 'redo')
        .map((x) => [x.origin, x.meta]),
    ).toEqual([
      ['undo', { sel: 's1' }],
      ['redo', { sel: 's1' }],
    ]);
  });

  it('one undo removes a row I inserted below a row someone else moved at the same time, and nothing else', async () => {
    const [a, b] = makePeers(2, 8, 2);
    b.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r0', col: 'c0', content: { v: 'earlier' } }],
      },
    ]);
    a.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r5'], after: 'r1' },
    ]);
    b.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r5'], after: 'r6' },
    ]);
    b.store.apply([
      { op: 'insert', tab: 'T', axis: 'rows', after: 'r5', ids: ['nY'] },
    ]);
    sync(a.doc, b.doc);
    sync(a.doc, b.doc);
    b.store.undo();
    sync(a.doc, b.doc);
    const shown = await view(b.store);
    expect(shown.rows).toEqual([
      'r0',
      'r1',
      'r5',
      'r2',
      'r3',
      'r4',
      'r6',
      'r7',
    ]);
    expect(shown.grid['0,0']).toEqual({ v: 'earlier' });
    expect((await view(a.store)).rows).toEqual(shown.rows);
  });

  it("a collaborator's undo of an insert removes the row on every device, also after moving it", async () => {
    for (const moved of [false, true]) {
      const [a, b] = makePeers(2, 4, 1);
      b.store.apply([
        { op: 'insert', tab: 'T', axis: 'rows', after: 'r1', ids: ['nX'] },
      ]);
      sync(a.doc, b.doc);
      if (moved) {
        b.store.apply([
          { op: 'move', tab: 'T', axis: 'rows', ids: ['nX'], after: 'r3' },
        ]);
        sync(a.doc, b.doc);
        b.store.undo();
        sync(a.doc, b.doc);
      }
      b.store.undo();
      sync(a.doc, b.doc);
      expect((await view(a.store)).rows).toEqual(['r0', 'r1', 'r2', 'r3']);
      expect((await view(b.store)).rows).toEqual(['r0', 'r1', 'r2', 'r3']);
    }
  });

  it('after two people move the same row at once, undoing one move keeps exactly one copy', async () => {
    const [a, b] = makePeers(2, 6, 1);
    a.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r3'], after: 'r0' },
    ]);
    b.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r3'], after: 'r5' },
    ]);
    sync(a.doc, b.doc);
    b.store.undo();
    for (let round = 0; round < 3; round += 1) sync(a.doc, b.doc);
    const rows = (await view(a.store)).rows;
    expect(rows.filter((id) => id === 'r3')).toEqual(['r3']);
    expect((await view(b.store)).rows).toEqual(rows);
  });
});
