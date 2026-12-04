import { describe, expect, it } from 'vitest';
import { orderFromIds } from '../order';
import { rangeSpan } from '../ranges';
import { makePeers, ROOT, view } from '../testing';
import { resolverFromOrders, toA1, toStoredFormula } from './convert';
import type { SheetStore } from '../store';
import type { RangeRef, RuleEntry, StoredFormula } from '../types';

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

async function formulaText(store: SheetStore, row: string, col: string) {
  const v = await view(store);
  const cell = v.chunks
    .flatMap((c) => c.cells)
    .find((c) => c.row === row && c.col === col);
  return toA1(cell!.content!.fx as StoredFormula, 'T', await resolver(store));
}

async function setFormulas(
  store: SheetStore,
  cells: Array<[string, string, string]>,
) {
  const resolve = await resolver(store);
  store.apply([
    {
      op: 'setCells',
      tab: 'T',
      cells: cells.map(([row, col, text]) => ({
        row,
        col,
        content: { fx: toStoredFormula(text, 'T', resolve)! },
      })),
    },
  ]);
}

async function spanOf(store: SheetStore, range: RangeRef) {
  const v = await view(store);
  return rangeSpan(range, orderFromIds(v.rows), orderFromIds(v.cols));
}

describe('ranges after a sort', () => {
  it('keeps the rows a formula range, a format range and a rule covered, and undo reverts it in one step', async () => {
    const [a] = makePeers(1, 10, 3);
    await setFormulas(a.store, [
      ['r9', 'c2', '=SUM(A1:A5)'],
      ['r8', 'c2', '=SUM(A3:A8)'],
    ]);
    const block: RangeRef = {
      kind: 'cells',
      r1: 'r0',
      r2: 'r4',
      c1: 'c0',
      c2: 'c0',
    };
    a.store.apply([
      {
        op: 'setRange',
        tab: 'T',
        id: 'g1',
        range: block,
        kind: 'format',
        props: { bg: '#ffff00' },
      },
      {
        op: 'setEntry',
        tab: 'T',
        type: 'dv',
        id: 'v1',
        value: { ranges: [block], rule: { type: 'number' } },
      },
    ]);
    a.store.apply([
      {
        op: 'sort',
        tab: 'T',
        axis: 'rows',
        orderedIds: ['r2', 'r0', 'r4', 'r1', 'r3'],
      },
    ]);
    expect(await formulaText(a.store, 'r9', 'c2')).toBe('=SUM(A1:A5)');
    expect(await formulaText(a.store, 'r8', 'c2')).toBe('=SUM(A3:A8)');
    const chunk = (await view(a.store)).chunks[0];
    const expected = { r: [0, 4], c: [0, 0] };
    expect(await spanOf(a.store, chunk.ranges!.g1.range)).toEqual(expected);
    expect(
      await spanOf(a.store, (chunk.dv!.v1 as RuleEntry).ranges[0]),
    ).toEqual(expected);

    a.store.undo();
    expect((await view(a.store)).rows.slice(0, 5)).toEqual([
      'r0',
      'r1',
      'r2',
      'r3',
      'r4',
    ]);
    expect(await formulaText(a.store, 'r9', 'c2')).toBe('=SUM(A1:A5)');
    expect(await formulaText(a.store, 'r8', 'c2')).toBe('=SUM(A3:A8)');
  });

  it('a formula inside the sorted rows follows its own row; one outside keeps its positions', async () => {
    const [a] = makePeers(1, 10, 3);
    await setFormulas(a.store, [
      ['r1', 'c1', '=A2'],
      ['r1', 'c2', '=SUM(A2:B2)'],
      ['r9', 'c1', '=A2'],
      ['r9', 'c2', '=SUM(A2:B2)'],
    ]);
    a.store.apply([
      {
        op: 'setWorkbookEntry',
        type: 'names',
        id: 'n1',
        value: {
          name: 'Second',
          ref: { t: 'range', tab: 'T', r1: 'r1', c1: 'c0', r2: 'r1', c2: 'c1' },
        },
      },
    ]);
    a.store.apply([
      {
        op: 'sort',
        tab: 'T',
        axis: 'rows',
        orderedIds: ['r2', 'r0', 'r4', 'r1', 'r3'],
      },
    ]);
    expect(await formulaText(a.store, 'r1', 'c1')).toBe('=A4');
    expect(await formulaText(a.store, 'r1', 'c2')).toBe('=SUM(A4:B4)');
    expect(await formulaText(a.store, 'r9', 'c1')).toBe('=A2');
    expect(await formulaText(a.store, 'r9', 'c2')).toBe('=SUM(A2:B2)');
    const name = a.doc.getMap(`${ROOT}/names`).get('n1') as {
      ref: { r1: string; r2: string };
    };
    expect([name.ref.r1, name.ref.r2]).toEqual(['r0', 'r0']);
    a.store.undo();
    expect(await formulaText(a.store, 'r9', 'c1')).toBe('=A2');
    expect(await formulaText(a.store, 'r1', 'c1')).toBe('=A2');
  });

  it('a single-cell defined name keeps its position on a sort, as a one-row range name does', () => {
    const [a] = makePeers(1, 6, 2);
    a.store.apply([
      {
        op: 'setWorkbookEntry',
        type: 'names',
        id: 'cell',
        value: { name: 'Rate', ref: { t: 'cell', tab: 'T', r: 'r1', c: 'c0' } },
      },
      {
        op: 'setWorkbookEntry',
        type: 'names',
        id: 'row',
        value: {
          name: 'Rate2',
          ref: { t: 'range', tab: 'T', r1: 'r1', c1: 'c0', r2: 'r1', c2: 'c0' },
        },
      },
    ]);
    a.store.apply([
      {
        op: 'sort',
        tab: 'T',
        axis: 'rows',
        orderedIds: ['r3', 'r2', 'r1', 'r0'],
      },
    ]);
    const names = a.doc.getMap(`${ROOT}/names`);
    expect((names.get('cell') as { ref: { r: string } }).ref.r).toBe('r2');
    expect((names.get('row') as { ref: { r1: string } }).ref.r1).toBe('r2');
  });

  it('a formula on another tab keeps its positions on the sorted tab', async () => {
    const [a] = makePeers(1, 10, 3);
    a.store.apply([
      {
        op: 'addTab',
        tab: 'U',
        name: 'Two',
        after: 'T',
        rows: ['u0'],
        cols: ['v0'],
      },
    ]);
    const resolve = await resolver(a.store);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'U',
        cells: [
          {
            row: 'u0',
            col: 'v0',
            content: { fx: toStoredFormula('=Sheet1!A2', 'U', resolve)! },
          },
        ],
      },
    ]);
    a.store.apply([
      {
        op: 'sort',
        tab: 'T',
        axis: 'rows',
        orderedIds: ['r2', 'r0', 'r4', 'r1', 'r3'],
      },
    ]);
    const v = await view(a.store, 'U');
    const fx = v.chunks[0].cells[0].content!.fx as StoredFormula;
    expect(toA1(fx, 'U', await resolver(a.store))).toBe('=Sheet1!A2');
  });

  it('keeps a column range on the columns it covered when columns are sorted', async () => {
    const [a] = makePeers(1, 10, 3);
    await setFormulas(a.store, [['r9', 'c0', '=SUM(A1:C1)']]);
    a.store.apply([
      { op: 'sort', tab: 'T', axis: 'cols', orderedIds: ['c2', 'c0', 'c1'] },
    ]);
    expect(await formulaText(a.store, 'r9', 'c0')).toBe('=SUM(A1:C1)');
  });
});
