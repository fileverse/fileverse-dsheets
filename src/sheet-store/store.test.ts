import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { createSheetStore, initSheet } from './store';
import { makePeers, ROOT, sync, view } from './testing';

describe('sheet store: open and cells', () => {
  it('opens a new v2 sheet and reads its tabs', async () => {
    const [a] = makePeers(1);
    const meta = await a.store.open();
    expect(meta.format).toBe(2);
    expect(meta.tabs).toEqual([{ id: 'T', props: { name: 'Sheet1' } }]);
  });

  it('refuses a v1 sheet and a second init', () => {
    const doc = new Y.Doc();
    doc.getArray(ROOT).push([{ id: 'x' }]);
    expect(() =>
      createSheetStore(doc, ROOT, { getFingerprint: () => '' }),
    ).toThrow(/format 1/);
    expect(() => initSheet(doc, ROOT, [])).toThrow(/already has content/);
  });

  it('starts a new sheet when the editor already created an empty v1 array', () => {
    const doc = new Y.Doc();
    doc.getArray(ROOT);
    initSheet(doc, ROOT, [{ id: 'T', name: 'S', rows: ['r0'], cols: ['c0'] }]);
    expect(() => initSheet(doc, ROOT, [])).toThrow(/already has content/);
    expect(() =>
      createSheetStore(doc, ROOT, { getFingerprint: () => '' }),
    ).not.toThrow();
  });

  it('stores a cell by IDs and shows it at its row position', async () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r2', col: 'c1', content: { v: 5, m: '5' } }],
      },
    ]);
    expect((await view(a.store)).grid).toEqual({ '2,1': { v: 5, m: '5' } });
  });

  it('writes nothing when a cell is set to the value it has', () => {
    const [a] = makePeers(1);
    const cells = [{ row: 'r0', col: 'c0', content: { v: 1 } }];
    a.store.apply([{ op: 'setCells', tab: 'T', cells }]);
    const before = Y.encodeStateVector(a.doc);
    a.store.apply([{ op: 'setCells', tab: 'T', cells }]);
    expect(Y.encodeStateVector(a.doc)).toEqual(before);
  });

  it('warns and writes nothing for an unknown tab', () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'nope',
        cells: [{ row: 'r0', col: 'c0', content: { v: 1 } }],
      },
    ]);
    expect(a.batches.at(-1)?.warnings).toEqual([
      { code: 'unknown-tab', detail: 'nope' },
    ]);
  });
});

describe('sheet store: rows and columns', () => {
  it('inserts a row while a collaborator edits a cell below it, keeping both', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      { op: 'insert', tab: 'T', axis: 'rows', after: 'r0', ids: ['n1'] },
    ]);
    b.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r3', col: 'c0', content: { v: 'b' } }],
      },
    ]);
    sync(a.doc, b.doc);
    for (const peer of [a, b]) {
      const v = await view(peer.store);
      expect(v.rows).toEqual(['r0', 'n1', 'r1', 'r2', 'r3', 'r4']);
      expect(v.grid).toEqual({ '4,0': { v: 'b' } });
    }
  });

  it('inserts after a row a collaborator just deleted, where that row was', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r2'] }]);
    sync(a.doc, b.doc);
    b.store.apply([
      { op: 'insert', tab: 'T', axis: 'rows', after: 'r2', ids: ['n1'] },
    ]);
    expect((await view(b.store)).rows).toEqual(['r0', 'r1', 'n1', 'r3', 'r4']);
    expect(b.batches.at(-1)?.warnings).toEqual([]);
  });

  it('appends and warns when the anchor was never known', async () => {
    const [a] = makePeers(1);
    a.store.apply([
      { op: 'insert', tab: 'T', axis: 'rows', after: 'ghost', ids: ['n1'] },
    ]);
    expect((await view(a.store)).rows.at(-1)).toBe('n1');
    expect(a.batches.at(-1)?.warnings[0].code).toBe('unknown-anchor');
  });

  it('moves the same row on two devices and shows it once, the same on both', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r1'], after: 'r3' },
    ]);
    b.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r1'], after: null },
    ]);
    sync(a.doc, b.doc);
    sync(a.doc, b.doc);
    const rowsA = (await view(a.store)).rows;
    expect(rowsA.filter((id) => id === 'r1')).toHaveLength(1);
    expect((await view(b.store)).rows).toEqual(rowsA);
    expect(a.doc.getArray(`${ROOT}/t/T/rows`).length).toBe(5);
  });

  /** Sends `to` only what `from` has that `to` lacks. */
  const push = (from: Y.Doc, to: Y.Doc) =>
    Y.applyUpdate(
      to,
      Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)),
      'remote',
    );

  it('keeps a row three devices move at once while each sees only some of the others', async () => {
    const [a, b, c] = makePeers(3, 8, 1);
    b.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r3'], after: 'r0' },
    ]);
    push(b.doc, c.doc);
    a.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r3'], after: 'r5' },
    ]);
    b.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r3'], after: 'r7' },
    ]);
    push(a.doc, c.doc);
    push(a.doc, b.doc);
    for (let round = 0; round < 3; round += 1)
      for (const x of [a, b, c])
        for (const y of [a, b, c]) if (x !== y) push(x.doc, y.doc);
    const rows = (await view(a.store)).rows;
    expect(rows.filter((id) => id === 'r3')).toEqual(['r3']);
    expect((await view(b.store)).rows).toEqual(rows);
    expect((await view(c.store)).rows).toEqual(rows);
  });

  it('loses no row when three devices move rows at once with partial syncs, over 300 random runs', async () => {
    const random = (seed: number) => () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const lostIn: number[] = [];
    for (let seed = 0; seed < 300; seed += 1) {
      const rnd = random(seed + 1);
      const peers = makePeers(3, 6, 1);
      const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
      for (let step = 0; step < 12; step += 1) {
        const p = pick(peers);
        const rows = (await view(p.store)).rows;
        const id = pick(rows);
        const after =
          rnd() < 0.2 ? null : pick(rows.filter((row) => row !== id));
        p.store.apply([
          { op: 'move', tab: 'T', axis: 'rows', ids: [id], after },
        ]);
        if (rnd() < 0.4) {
          const x = pick(peers);
          const y = pick(peers);
          if (x !== y) push(x.doc, y.doc);
        }
      }
      for (let round = 0; round < 3; round += 1)
        for (const x of peers)
          for (const y of peers) if (x !== y) push(x.doc, y.doc);
      if ((await view(peers[0].store)).rows.length !== 6) lostIn.push(seed);
    }
    expect(lostIn).toEqual([]);
  });

  it('a read-only store shows a repeated row once but never writes the clean-up', async () => {
    const [a, b] = makePeers(2);
    const viewer = new Y.Doc();
    Y.applyUpdate(viewer, Y.encodeStateAsUpdate(a.doc), 'remote');
    const store = createSheetStore(viewer, ROOT, {
      getFingerprint: () => '',
      readOnly: true,
    });
    const writes: unknown[] = [];
    viewer.on('update', (_update: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') writes.push(origin);
    });
    a.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r1'], after: 'r3' },
    ]);
    b.store.apply([
      { op: 'move', tab: 'T', axis: 'rows', ids: ['r1'], after: null },
    ]);
    sync(a.doc, viewer);
    sync(b.doc, viewer);
    expect((await view(store)).rows.filter((id) => id === 'r1')).toHaveLength(
      1,
    );
    expect(writes).toEqual([]);
  });

  it('sorts a run while a collaborator inserts into it; the new row lands at the end of the run', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      { op: 'sort', tab: 'T', axis: 'rows', orderedIds: ['r3', 'r2', 'r1'] },
    ]);
    b.store.apply([
      { op: 'insert', tab: 'T', axis: 'rows', after: 'r2', ids: ['n1'] },
    ]);
    sync(a.doc, b.doc);
    expect((await view(a.store)).rows).toEqual([
      'r0',
      'r3',
      'r2',
      'r1',
      'n1',
      'r4',
    ]);
    expect((await view(b.store)).rows).toEqual([
      'r0',
      'r3',
      'r2',
      'r1',
      'n1',
      'r4',
    ]);
  });

  it('refuses a sort that is not a contiguous run', () => {
    const [a] = makePeers(1);
    a.store.apply([
      { op: 'sort', tab: 'T', axis: 'rows', orderedIds: ['r3', 'r1'] },
    ]);
    expect(a.batches.at(-1)?.warnings[0].code).toBe('not-a-run');
  });

  it('hides a cell edited in a row a collaborator deleted, and compaction removes it later', async () => {
    let now = 1_000;
    const [a, b] = makePeers(2, 5, 3, () => now);
    a.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r2'] }]);
    b.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r2', col: 'c0', content: { v: 'late' } }],
      },
    ]);
    sync(a.doc, b.doc);
    expect((await view(a.store)).grid).toEqual({});
    const cells = a.doc.getMap(`${ROOT}/t/T/cells`);
    expect(cells.has('r2:c0')).toBe(true);
    a.store.compact({ graceMs: 5_000 });
    expect(cells.has('r2:c0')).toBe(true);
    now += 10_000;
    a.store.compact({ graceMs: 5_000 });
    expect(cells.has('r2:c0')).toBe(false);
  });

  it('keeps a column whose ID is also a deleted row, through compaction', async () => {
    let now = 1_000;
    const doc = new Y.Doc();
    const ids = ['a0', 'a1', 'a2', 'a3'];
    initSheet(doc, ROOT, [{ id: 'T', name: 'S', rows: ids, cols: ids }]);
    const store = createSheetStore(doc, ROOT, {
      getFingerprint: () => '',
      now: () => now,
    });
    store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'a0', col: 'a2', content: { v: 'keep' } }],
      },
    ]);
    store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['a2'] }]);
    now += 10_000;
    store.compact({ graceMs: 5_000 });
    const v = await view(store);
    expect(v.rows).toEqual(['a0', 'a1', 'a3']);
    expect(v.cols).toEqual(ids);
    expect(v.grid['0,2']).toEqual({ v: 'keep' });
  });

  it('never compacts a row whose insert has not arrived yet', () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'early', col: 'c0', content: { v: 1 } }],
      },
    ]);
    a.store.compact({ graceMs: 0 });
    expect(a.doc.getMap(`${ROOT}/t/T/cells`).has('early:c0')).toBe(true);
  });

  it('keeps a cell written for a row whose insert arrives later, and shows it then', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      { op: 'insert', tab: 'T', axis: 'rows', after: 'r0', ids: ['n1'] },
    ]);
    b.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'n1', col: 'c0', content: { v: 'x' } }],
      },
    ]);
    expect((await view(b.store)).grid).toEqual({});
    sync(a.doc, b.doc);
    expect((await view(b.store)).grid).toEqual({ '1,0': { v: 'x' } });
  });

  it('moves a range end inward when its end row is deleted', async () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'setEntry',
        tab: 'T',
        type: 'merges',
        id: 'm1',
        value: {
          range: { kind: 'cells', r1: 'r1', r2: 'r3', c1: 'c0', c2: 'c1' },
        },
      },
      {
        op: 'setRange',
        tab: 'T',
        id: 'g1',
        range: { kind: 'rows', r1: 'r3', r2: 'r3' },
        kind: 'format',
        props: { bl: 1 },
      },
    ]);
    a.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r3'] }]);
    const chunk = (await view(a.store)).chunks[0];
    expect(chunk.merges).toEqual({
      m1: { range: { kind: 'cells', r1: 'r1', r2: 'r2', c1: 'c0', c2: 'c1' } },
    });
    expect(chunk.ranges).toEqual({});
  });

  it('repairs the filter range, a rule condition range and a defined name on delete and on sort', () => {
    const [a] = makePeers(1, 10, 3);
    const block = {
      kind: 'cells' as const,
      r1: 'r0',
      r2: 'r4',
      c1: 'c0',
      c2: 'c0',
    };
    a.store.apply([
      { op: 'setTabValue', tab: 'T', key: 'filterRange', value: block },
      {
        op: 'setEntry',
        tab: 'T',
        type: 'cf',
        id: 'f1',
        value: {
          ranges: [block],
          rule: { type: 'x', conditionRange: [block] },
        },
      },
      {
        op: 'setWorkbookEntry',
        type: 'names',
        id: 'n1',
        value: {
          name: 'Rate',
          ref: { t: 'range', tab: 'T', r1: 'r0', c1: 'c0', r2: 'r4', c2: 'c0' },
        },
      },
    ]);
    const ends = () => {
      const filter = a.doc.getMap(`${ROOT}/t/T/props`).get('filterRange') as {
        r1: string;
        r2: string;
      };
      const rule = a.doc.getMap(`${ROOT}/t/T/cf`).get('f1') as {
        rule: { conditionRange: Array<{ r1: string; r2: string }> };
      };
      const name = a.doc.getMap(`${ROOT}/names`).get('n1') as {
        ref: { r1: string; r2: string };
      };
      return [filter, rule.rule.conditionRange[0], name.ref].map(
        (r) => `${r.r1}-${r.r2}`,
      );
    };
    a.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r4'] }]);
    expect(ends()).toEqual(['r0-r3', 'r0-r3', 'r0-r3']);
    a.store.apply([
      {
        op: 'sort',
        tab: 'T',
        axis: 'rows',
        orderedIds: ['r2', 'r0', 'r3', 'r1'],
      },
    ]);
    expect(ends()).toEqual(['r2-r1', 'r2-r1', 'r2-r1']);
  });

  it('reads the cells of rows that became visible, without reading the whole tab', async () => {
    const [a, b] = makePeers(2);
    const updates: Uint8Array[] = [];
    b.doc.on('update', (u: Uint8Array) => updates.push(u));
    b.store.apply([
      { op: 'insert', tab: 'T', axis: 'rows', after: 'r1', ids: ['n1'] },
    ]);
    b.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'n1', col: 'c0', content: { v: 'late' } }],
      },
    ]);
    Y.applyUpdate(a.doc, updates[1], 'remote');
    expect(await a.store.readCells('T', 'rows', ['n1'])).toEqual([]);
    Y.applyUpdate(a.doc, updates[0], 'remote');
    expect(await a.store.readCells('T', 'rows', ['n1'])).toEqual([
      { row: 'n1', col: 'c0', content: { v: 'late' } },
    ]);
    expect(await a.store.readCells('T', 'cols', ['c0'])).toEqual([
      { row: 'n1', col: 'c0', content: { v: 'late' } },
    ]);
  });

  it('compacts a deleted row once, not again on every later compaction', () => {
    let now = 0;
    const [a] = makePeers(1, 5, 3, () => now);
    a.store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r1', col: 'c0', content: { v: 1 } }],
      },
    ]);
    a.store.apply([{ op: 'delete', tab: 'T', axis: 'rows', ids: ['r1'] }]);
    now = 2 * 24 * 60 * 60 * 1000;
    a.store.compact();
    const cells = a.doc.getMap(`${ROOT}/t/T/cells`);
    expect(cells.size).toBe(0);
    const keys = vi.spyOn(cells, 'keys');
    a.store.compact();
    expect(keys).not.toHaveBeenCalled();
  });
});

describe('sheet store: tabs', () => {
  it('adds, renames, moves and deletes tabs', async () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'addTab',
        tab: 'U',
        name: 'Second',
        after: 'T',
        rows: ['x0'],
        cols: ['y0'],
      },
      { op: 'setTabProps', tab: 'U', props: { color: 'red' } },
      { op: 'moveTab', tab: 'U', after: null },
    ]);
    expect((await a.store.open()).tabs.map((t) => t.id)).toEqual(['U', 'T']);
    expect((await a.store.open()).tabs[0].props).toEqual({
      name: 'Second',
      color: 'red',
    });
    a.store.apply([{ op: 'deleteTab', tab: 'U' }]);
    expect((await a.store.open()).tabs.map((t) => t.id)).toEqual(['T']);
  });

  it('rejects tab IDs that would break type names and keys', () => {
    const [a] = makePeers(1);
    a.store.apply([
      { op: 'addTab', tab: 'a/b', name: 'x', after: null, rows: [], cols: [] },
    ]);
    expect(a.batches.at(-1)?.warnings[0].code).toBe('invalid-id');
  });

  it('reports a tab a collaborator added, with its content in the same batch', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      {
        op: 'addTab',
        tab: 'U',
        name: 'New',
        after: 'T',
        rows: ['x0'],
        cols: ['y0'],
      },
      {
        op: 'setCells',
        tab: 'U',
        cells: [{ row: 'x0', col: 'y0', content: { v: 7 } }],
      },
    ]);
    sync(a.doc, b.doc);
    const batch = b.batches.find((x) => x.tabsAdded.length > 0)!;
    expect(batch.origin).toBe('remote');
    expect(batch.tabsAdded).toEqual(['U']);
    expect((await view(b.store, 'U')).grid).toEqual({ '0,0': { v: 7 } });
  });

  it('repairs the formulas of a tab restored after the store opened', () => {
    const [b] = makePeers(1);
    b.store.apply([
      {
        op: 'addTab',
        tab: 'U',
        name: 'Two',
        after: 'T',
        rows: ['u0', 'u1', 'u2', 'u3', 'u4', 'u5'],
        cols: ['v0'],
      },
    ]);
    b.store.apply([
      {
        op: 'setCells',
        tab: 'U',
        cells: [
          {
            row: 'u5',
            col: 'v0',
            content: {
              fx: {
                s: ['=SUM(', 0, ')'],
                refs: [{ t: 'range', r1: 'u0', c1: 'v0', r2: 'u4', c2: 'v0' }],
              },
            },
          },
        ],
      },
    ]);
    b.store.apply([{ op: 'deleteTab', tab: 'U' }]);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(b.doc), 'remote');
    const store = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
    b.store.undo();
    sync(b.doc, doc);
    store.apply([{ op: 'delete', tab: 'U', axis: 'rows', ids: ['u4'] }]);
    const cell = doc.getMap(`${ROOT}/t/U/cells`).get('u5:v0') as {
      fx: { refs: Array<{ r2: string }> };
    };
    expect(cell.fx.refs[0].r2).toBe('u3');
  });
});

describe('sheet store: results', () => {
  it('skips a result write that matches the stored one', () => {
    const [a] = makePeers(1);
    a.store.writeResults('T', [{ row: 'r0', col: 'c0', result: { v: 0.3 } }]);
    const before = Y.encodeStateVector(a.doc);
    a.store.writeResults('T', [
      { row: 'r0', col: 'c0', result: { v: 0.1 + 0.2 } },
    ]);
    expect(Y.encodeStateVector(a.doc)).toEqual(before);
  });
});
