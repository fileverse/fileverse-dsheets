import { describe, expect, it } from 'vitest';
import { resolveFormat } from './format-index';
import { orderFromIds } from './order';
import { makePeers, ROOT, sync, view, type Peer } from './testing';
import type { RangeEntry } from './types';

async function styleAt(peer: Peer, row: string, col: string) {
  const v = await view(peer.store);
  const chunk = v.chunks[0];
  const rows = orderFromIds(v.rows);
  const cols = orderFromIds(v.cols);
  const cell = v.chunks
    .flatMap((c) => c.cells)
    .find((c) => c.row === row && c.col === col);
  return resolveFormat(
    rows,
    cols,
    chunk.ranges as Record<string, RangeEntry>,
    cell ?? { row, col },
  );
}

describe('sheet store: formats', () => {
  it('a per-cell key beats a range entry', async () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'setRange',
        tab: 'T',
        id: 'g1',
        range: { kind: 'all' },
        kind: 'format',
        props: { bg: 'red' },
      },
    ]);
    a.store.apply([
      {
        op: 'setFormat',
        tab: 'T',
        cells: [{ row: 'r1', col: 'c1', props: { bg: 'blue' } }],
      },
    ]);
    expect(await styleAt(a, 'r1', 'c1')).toEqual({ bg: 'blue' });
    expect(await styleAt(a, 'r2', 'c1')).toEqual({ bg: 'red' });
  });

  it('a range format removes the per-cell keys it covers, for its own props only', async () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'setFormat',
        tab: 'T',
        cells: [{ row: 'r1', col: 'c1', props: { bg: 'blue', bl: 1 } }],
      },
    ]);
    a.store.apply([
      {
        op: 'setRange',
        tab: 'T',
        id: 'g1',
        range: { kind: 'cols', c1: 'c1', c2: 'c1' },
        kind: 'format',
        props: { bg: 'red' },
      },
    ]);
    const format = a.doc.getMap(`${ROOT}/t/T/format`);
    expect([...format.keys()]).toEqual(['r1:c1:bl']);
    expect(await styleAt(a, 'r1', 'c1')).toEqual({ bg: 'red', bl: 1 });
  });

  it('a per-cell key written at the same moment as a range survives and wins on every device', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      {
        op: 'setRange',
        tab: 'T',
        id: 'g1',
        range: { kind: 'all' },
        kind: 'format',
        props: { bg: 'red' },
      },
    ]);
    b.store.apply([
      {
        op: 'setFormat',
        tab: 'T',
        cells: [{ row: 'r1', col: 'c1', props: { bg: 'blue' } }],
      },
    ]);
    sync(a.doc, b.doc);
    expect(await styleAt(a, 'r1', 'c1')).toEqual({ bg: 'blue' });
    expect(await styleAt(b, 'r1', 'c1')).toEqual({ bg: 'blue' });
  });

  it('two overlapping ranges with equal seq resolve by range ID, whatever order updates arrive in', async () => {
    const cases = [
      { wide: 'aaa', narrow: 'bbb', winner: 'bbb' },
      { wide: 'zzz', narrow: 'bbb', winner: 'zzz' },
    ];
    for (const { wide, narrow, winner } of cases) {
      for (const order of ['ab', 'ba']) {
        const [a, b, c] = makePeers(3);
        a.store.apply([
          {
            op: 'setRange',
            tab: 'T',
            id: wide,
            range: { kind: 'all' },
            kind: 'format',
            props: { fc: wide },
          },
        ]);
        b.store.apply([
          {
            op: 'setRange',
            tab: 'T',
            id: narrow,
            range: { kind: 'rows', r1: 'r0', r2: 'r2' },
            kind: 'format',
            props: { fc: narrow },
          },
        ]);
        if (order === 'ab') {
          sync(a.doc, c.doc);
          sync(b.doc, c.doc);
        } else {
          sync(b.doc, c.doc);
          sync(a.doc, c.doc);
        }
        expect(await styleAt(c, 'r1', 'c0')).toEqual({ fc: winner });
      }
    }
  });

  it('an entry without a seq ranks below every seq, whatever order the entries come in', () => {
    const rows = orderFromIds(['r0']);
    const cols = orderFromIds(['c0']);
    const entry = (fc: string, seq?: number) =>
      ({
        range: { kind: 'all' },
        kind: 'format',
        props: { fc },
        seq,
      }) as RangeEntry;
    const entries: Array<[string, RangeEntry]> = [
      ['a', entry('a', 5)],
      ['b', entry('b')],
      ['c', entry('c', 1)],
    ];
    const orders = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    for (const order of orders) {
      const ranges = Object.fromEntries(order.map((i) => entries[i]));
      expect(
        resolveFormat(rows, cols, ranges, { row: 'r0', col: 'c0' }),
      ).toEqual({ fc: 'a' });
    }
  });

  it('a later range on the same device gets a higher seq and wins', async () => {
    const [a] = makePeers(1);
    a.store.apply([
      {
        op: 'setRange',
        tab: 'T',
        id: 'zzz',
        range: { kind: 'all' },
        kind: 'format',
        props: { fc: 'old' },
      },
    ]);
    a.store.apply([
      {
        op: 'setRange',
        tab: 'T',
        id: 'aaa',
        range: { kind: 'all' },
        kind: 'format',
        props: { fc: 'new' },
      },
    ]);
    expect(await styleAt(a, 'r0', 'c0')).toEqual({ fc: 'new' });
  });

  it('a seq seen from a collaborator raises the next local seq', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      {
        op: 'setRange',
        tab: 'T',
        id: 'g1',
        range: { kind: 'all' },
        kind: 'format',
        props: { fc: 'a' },
      },
    ]);
    a.store.apply([
      {
        op: 'setRange',
        tab: 'T',
        id: 'g2',
        range: { kind: 'all' },
        kind: 'format',
        props: { fc: 'a2' },
      },
    ]);
    b.store.apply([
      {
        op: 'setFormat',
        tab: 'T',
        cells: [{ row: 'r0', col: 'c0', props: { bl: 1 } }],
      },
    ]);
    sync(a.doc, b.doc);
    b.store.apply([
      {
        op: 'setRange',
        tab: 'T',
        id: 'g0',
        range: { kind: 'all' },
        kind: 'format',
        props: { fc: 'b' },
      },
    ]);
    const ranges = b.doc.getMap(`${ROOT}/t/T/ranges`).toJSON() as Record<
      string,
      RangeEntry
    >;
    expect(ranges.g0.seq).toBe(3);
  });

  it('keeps the lower merge ID when two people create overlapping merges', async () => {
    const [a, b] = makePeers(2);
    a.store.apply([
      {
        op: 'setEntry',
        tab: 'T',
        type: 'merges',
        id: 'm2',
        value: {
          range: { kind: 'cells', r1: 'r0', r2: 'r1', c1: 'c0', c2: 'c1' },
        },
      },
    ]);
    b.store.apply([
      {
        op: 'setEntry',
        tab: 'T',
        type: 'merges',
        id: 'm1',
        value: {
          range: { kind: 'cells', r1: 'r1', r2: 'r2', c1: 'c1', c2: 'c2' },
        },
      },
    ]);
    sync(a.doc, b.doc);
    sync(a.doc, b.doc);
    expect(Object.keys((await view(a.store)).chunks[0].merges!)).toEqual([
      'm1',
    ]);
    expect(Object.keys((await view(b.store)).chunks[0].merges!)).toEqual([
      'm1',
    ]);
  });
});
