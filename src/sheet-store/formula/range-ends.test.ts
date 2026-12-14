import { describe, expect, it } from 'vitest';
import { makePeers, sync, view } from '../testing';
import type { SheetStore } from '../store';
import type { StoredFormula } from '../types';

const sumA = (r1: string, r2: string): StoredFormula => ({
  s: ['=SUM(', 0, ')'],
  refs: [{ t: 'range', r1, c1: 'c0', r2, c2: 'c0' }],
});

async function refsAt(
  store: SheetStore,
  tab: string,
  row: string,
  col: string,
) {
  const v = await view(store, tab);
  const cell = v.chunks
    .flatMap((c) => c.cells)
    .find((c) => c.row === row && c.col === col);
  return (cell?.content?.fx as StoredFormula | undefined)?.refs;
}

describe('formula range ends in the store', () => {
  it('moves a deleted end row inward', async () => {
    const [a] = makePeers(1, 10, 3);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r9', col: 'c2', content: { fx: sumA('r1', 'r3') } }],
      },
    ]);
    a.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r3'] }]);
    expect(await refsAt(a.store, 'T', 'r9', 'c2')).toEqual([
      { t: 'range', r1: 'r1', c1: 'c0', r2: 'r2', c2: 'c0' },
    ]);
  });

  it('turns a range with no rows left into a ref error, and undo restores it', async () => {
    const [a] = makePeers(1, 10, 3);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r9', col: 'c2', content: { fx: sumA('r1', 'r2') } }],
      },
    ]);
    a.store.apply([
      { op: 'delete', tab: 'T', axis: 'rows', ids: ['r1', 'r2'] },
    ]);
    expect(await refsAt(a.store, 'T', 'r9', 'c2')).toEqual([
      { t: 'ref-error' },
    ]);
    a.store.undo();
    expect(await refsAt(a.store, 'T', 'r9', 'c2')).toEqual(
      sumA('r1', 'r2').refs,
    );
  });

  it('fixes a formula on another tab that names this tab', async () => {
    const [a] = makePeers(1, 10, 3);
    a.store.apply([
      {
        op: 'addTab',
        tab: 'U',
        name: 'Other',
        after: 'T',
        rows: ['x0'],
        cols: ['y0'],
      },
    ]);
    const fx: StoredFormula = {
      s: ['=SUM(', 0, ')'],
      refs: [{ t: 'range', tab: 'T', r1: 'r1', c1: 'c1', r2: 'r4', c2: 'c1' }],
    };
    a.store.apply([
      {
        op: 'setCells',
        tab: 'U',
        cells: [{ row: 'x0', col: 'y0', content: { fx } }],
      },
    ]);
    a.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r4'] }]);
    expect(await refsAt(a.store, 'U', 'x0', 'y0')).toEqual([
      { t: 'range', tab: 'T', r1: 'r1', c1: 'c1', r2: 'r3', c2: 'c1' },
    ]);
  });

  it('fixes a formula that arrived from a collaborator', async () => {
    const [a, b] = makePeers(2, 10, 3);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r9', col: 'c0', content: { fx: sumA('r1', 'r3') } }],
      },
    ]);
    sync(a.doc, b.doc);
    b.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r3'] }]);
    sync(a.doc, b.doc);
    expect(await refsAt(a.store, 'T', 'r9', 'c0')).toEqual(
      sumA('r1', 'r2').refs,
    );
  });

  it('a formula typed while a collaborator deletes its end row keeps the deleted end', async () => {
    const [a, b] = makePeers(2, 10, 3);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r9', col: 'c0', content: { fx: sumA('r1', 'r3') } }],
      },
    ]);
    b.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r3'] }]);
    sync(a.doc, b.doc);
    expect(await refsAt(b.store, 'T', 'r9', 'c0')).toEqual(
      sumA('r1', 'r3').refs,
    );
  });
});
