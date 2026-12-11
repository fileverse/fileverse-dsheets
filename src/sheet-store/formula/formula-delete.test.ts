import { describe, expect, it } from 'vitest';
import { makePeers, sync, view } from '../testing';
import { resolverFromOrders, toA1, toStoredFormula } from './convert';
import type { SheetStore } from '../store';
import type { StoredFormula } from '../types';

async function resolver(store: SheetStore) {
  const meta = await store.open();
  const tabs = [];
  for (const t of meta.tabs) {
    const v = await view(store, t.id);
    tabs.push({
      id: t.id,
      name: String(t.props.name),
      rows: v.rows,
      cols: v.cols,
    });
  }
  return resolverFromOrders(tabs);
}

async function formulaText(
  store: SheetStore,
  tab: string,
  row: string,
  col: string,
) {
  const v = await view(store, tab);
  const cell = v.chunks
    .flatMap((c) => c.cells)
    .find((c) => c.row === row && c.col === col);
  return toA1(cell!.content!.fx as StoredFormula, tab, await resolver(store));
}

describe('formula text after a delete', () => {
  it('a formula whose end row is deleted while the start row survives keeps the rest of the range', async () => {
    const [a] = makePeers(1, 10, 3);
    const fx = toStoredFormula('=SUM(A2:A4)', 'T', await resolver(a.store))!;
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r9', col: 'c2', content: { fx } }],
      },
    ]);
    a.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r3'] }]);
    expect(await formulaText(a.store, 'T', 'r9', 'c2')).toBe('=SUM(A2:A3)');
  });

  it('a range whose rows are all deleted becomes #REF!, and undo brings it back', async () => {
    const [a] = makePeers(1, 10, 3);
    const fx = toStoredFormula('=SUM(A2:A3)+A1', 'T', await resolver(a.store))!;
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r9', col: 'c2', content: { fx } }],
      },
    ]);
    a.store.apply([
      { op: 'delete', tab: 'T', axis: 'rows', ids: ['r1', 'r2'] },
    ]);
    expect(await formulaText(a.store, 'T', 'r9', 'c2')).toBe('=SUM(#REF!)+A1');
    a.store.undo();
    expect(await formulaText(a.store, 'T', 'r9', 'c2')).toBe('=SUM(A2:A3)+A1');
  });

  it('fixes formulas on other tabs that reference the tab', async () => {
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
    const fx = toStoredFormula(
      '=SUM(Sheet1!B2:B5)',
      'U',
      await resolver(a.store),
    )!;
    a.store.apply([
      {
        op: 'setCells',
        tab: 'U',
        cells: [{ row: 'x0', col: 'y0', content: { fx } }],
      },
    ]);
    a.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r1'] }]);
    expect(await formulaText(a.store, 'U', 'x0', 'y0')).toBe(
      '=SUM(Sheet1!B2:B4)',
    );
  });

  it("a collaborator's delete also reaches a formula loaded from the document", async () => {
    const [a, b] = makePeers(2, 10, 3);
    const fx = toStoredFormula('=SUM(A2:A4)', 'T', await resolver(a.store))!;
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r9', col: 'c0', content: { fx } }],
      },
    ]);
    sync(a.doc, b.doc);
    b.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r3'] }]);
    sync(a.doc, b.doc);
    expect(await formulaText(a.store, 'T', 'r9', 'c0')).toBe('=SUM(A2:A3)');
  });
});

describe('formula text across tabs', () => {
  it("a collaborator's insert on one tab moves the A1 text of formulas on another tab that name it", async () => {
    const [a, b] = makePeers(2, 10, 3);
    a.store.apply([
      {
        op: 'addTab',
        tab: 'U',
        name: 'Other',
        after: 'T',
        rows: ['x0', 'x1'],
        cols: ['y0'],
      },
    ]);
    const r = await resolver(a.store);
    const crossTab = toStoredFormula('=Sheet1!A5*2', 'U', r)!;
    const ownTab = toStoredFormula('=A2+1', 'U', r)!;
    a.store.apply([
      {
        op: 'setCells',
        tab: 'U',
        cells: [
          { row: 'x0', col: 'y0', content: { fx: crossTab } },
          { row: 'x1', col: 'y0', content: { fx: ownTab } },
        ],
      },
    ]);
    sync(a.doc, b.doc);
    b.store.apply([
      { op: 'insert', tab: 'T', axis: 'rows', after: null, ids: ['top'] },
    ]);
    sync(a.doc, b.doc);
    expect(await formulaText(a.store, 'U', 'x0', 'y0')).toBe('=Sheet1!A6*2');
    expect(await formulaText(a.store, 'U', 'x1', 'y0')).toBe('=A2+1');
  });
});
