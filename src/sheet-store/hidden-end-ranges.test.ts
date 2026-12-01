import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createSheetStore, type SheetStore } from './store';
import { makePeers, ROOT, view, type Peer } from './testing';
import type { Axis, Command, Json, RangeRef } from './types';

const RELAY = 'relay';

/** Forwards what each of two peers writes to the other, in the order a test asks for. */
function relay(a: Peer, b: Peer) {
  const outbox = new Map<Peer, Uint8Array[]>([
    [a, []],
    [b, []],
  ]);
  for (const peer of [a, b])
    peer.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== RELAY) outbox.get(peer)!.push(update);
    });
  const other = (peer: Peer) => (peer === a ? b : a);
  const deliver = (to: Peer, updates: Uint8Array[]) => {
    for (const update of updates) Y.applyUpdate(to.doc, update, RELAY);
    return updates.length;
  };
  const send = (from: Peer) =>
    deliver(other(from), outbox.get(from)!.splice(0));
  return {
    /** Each peer gets what the other wrote so far before its own repairs go out. */
    crosswise() {
      const fromA = outbox.get(a)!.splice(0);
      const fromB = outbox.get(b)!.splice(0);
      deliver(b, fromA);
      deliver(a, fromB);
    },
    /** Two rounds, `first` sending first in each; returns how many updates went out. */
    settle(first: Peer) {
      let sent = 0;
      for (let round = 0; round < 2; round += 1)
        sent += send(first) + send(other(first));
      return sent;
    },
    pending: () => outbox.get(a)!.length + outbox.get(b)!.length,
  };
}

type Ranged = Extract<RangeRef, { kind: 'cells' }>;

const cells = (r1: string, r2: string, c1: string, c2: string): Ranged => ({
  kind: 'cells',
  r1,
  r2,
  c1,
  c2,
});
type Stored = { [key: string]: Json };

const firstChunk = async (store: SheetStore) => (await view(store)).chunks[0];

/** One kind of entry with a range: how to write it and the ranges it holds now ([] when gone). */
type Kind = {
  write: (range: Ranged) => Command[];
  read: (store: SheetStore) => Promise<RangeRef[]>;
};

const fromRef = (ref: Stored | undefined): RangeRef[] =>
  ref?.t === 'range'
    ? [cells(String(ref.r1), String(ref.r2), String(ref.c1), String(ref.c2))]
    : [];

const KINDS: Record<string, Kind> = {
  merge: {
    write: (range) => [
      { op: 'setEntry', tab: 'T', type: 'merges', id: 'e1', value: { range } },
    ],
    read: async (store) => {
      const merge = (await firstChunk(store)).merges?.e1;
      return merge ? [merge.range] : [];
    },
  },
  format: {
    write: (range) => [
      {
        op: 'setRange',
        tab: 'T',
        id: 'e1',
        range,
        kind: 'format',
        props: { bl: 1 },
      },
    ],
    read: async (store) => {
      const entry = (await firstChunk(store)).ranges?.e1;
      return entry ? [entry.range] : [];
    },
  },
  validation: {
    write: (range) => [
      {
        op: 'setEntry',
        tab: 'T',
        type: 'dv',
        id: 'e1',
        value: { ranges: [range], rule: { type: 'dropdown', value1: 'x,y' } },
      },
    ],
    read: async (store) => (await firstChunk(store)).dv?.e1?.ranges ?? [],
  },
  'conditional format': {
    write: (range) => [
      {
        op: 'setEntry',
        tab: 'T',
        type: 'cf',
        id: 'e1',
        value: {
          ranges: [range],
          rule: { type: 'default', conditionRange: [range] },
        },
      },
    ],
    read: async (store) => {
      const entry = (await firstChunk(store)).cf?.e1;
      if (!entry) return [];
      const rule = entry.rule as { conditionRange: RangeRef[] };
      return [...entry.ranges, ...rule.conditionRange];
    },
  },
  'defined name': {
    write: (range) => [
      {
        op: 'setWorkbookEntry',
        type: 'names',
        id: 'e1',
        value: {
          name: 'Rate',
          ref: {
            t: 'range',
            tab: 'T',
            r1: range.r1,
            c1: range.c1,
            r2: range.r2,
            c2: range.c2,
          },
        },
      },
    ],
    read: async (store) =>
      fromRef(
        ((await store.open()).names.e1 as { ref?: Stored } | undefined)?.ref,
      ),
  },
  filter: {
    write: (range) => [
      { op: 'setTabValue', tab: 'T', key: 'filterRange', value: range },
    ],
    read: async (store) => {
      const filter = (await firstChunk(store)).props?.filterRange;
      return filter ? [filter as RangeRef] : [];
    },
  },
};

const copies = (kind: string) => (kind === 'conditional format' ? 2 : 1);

const CASES: Array<{
  title: string;
  range: Ranged;
  axis: Axis;
  ids: string[];
}> = [
  {
    title: 'its end row',
    range: cells('r0', 'r4', 'c0', 'c1'),
    axis: 'rows',
    ids: ['r4'],
  },
  {
    title: 'its start row',
    range: cells('r1', 'r4', 'c0', 'c1'),
    axis: 'rows',
    ids: ['r1'],
  },
  {
    title: 'its last two rows',
    range: cells('r1', 'r4', 'c0', 'c1'),
    axis: 'rows',
    ids: ['r3', 'r4'],
  },
  {
    title: 'its end column',
    range: cells('r0', 'r2', 'c0', 'c2'),
    axis: 'cols',
    ids: ['c2'],
  },
  {
    title: 'every row it covers',
    range: cells('r2', 'r3', 'c0', 'c1'),
    axis: 'rows',
    ids: ['r2', 'r3'],
  },
];

const ORDERS = ['writer first', 'deleter first', 'at once'] as const;

async function reopened(peer: Peer): Promise<SheetStore> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer.doc));
  return createSheetStore(doc, ROOT, { getFingerprint: () => '' });
}

/** Runs `check` on two new peers for every delivery order, with the writer as the lower and as the higher client. */
async function inEveryOrder(
  check: (
    run: {
      writer: Peer;
      deleter: Peer;
      net: ReturnType<typeof relay>;
      label: string;
    },
    deliver: () => Promise<void>,
  ) => Promise<void>,
) {
  for (const order of ORDERS)
    for (const writerWins of [false, true]) {
      const [low, high] = makePeers(2, 8, 4);
      const [writer, deleter] = writerWins ? [high, low] : [low, high];
      const net = relay(low, high);
      const label = `${order}, writer ${writerWins ? 'wins' : 'loses'} ties`;
      await check({ writer, deleter, net, label }, async () => {
        if (order === 'at once') net.crosswise();
        net.settle(order === 'deleter first' ? deleter : writer);
      });
    }
}

const shownIds = async (store: SheetStore, axis: Axis) => {
  const shown = await view(store);
  return axis === 'rows' ? shown.rows : shown.cols;
};

describe('sheet store: a range whose end a collaborator deleted at the same time', () => {
  for (const [name, kind] of Object.entries(KINDS))
    for (const { title, range, axis, ids } of CASES)
      it(`a ${name} written while a collaborator deletes ${title} stays as written on both stores and after a reopen, and nobody writes again`, async () => {
        const want = Array(copies(name)).fill(range);
        await inEveryOrder(async ({ writer, deleter, net, label }, deliver) => {
          writer.store.apply(kind.write(range));
          deleter.store.apply([{ op: 'delete', tab: 'T', axis, ids }]);
          await deliver();
          expect(await kind.read(writer.store), label).toEqual(want);
          expect(await kind.read(deleter.store), label).toEqual(want);
          expect(net.settle(writer), label).toBe(0);
          expect(net.pending(), label).toBe(0);
          for (const peer of [writer, deleter])
            expect(await kind.read(await reopened(peer)), label).toEqual(want);
        });
      });

  for (const [name, kind] of Object.entries(KINDS))
    it(`a ${name} on a row a collaborator deleted at the same time shows again when the delete is undone`, async () => {
      const range = cells('r0', 'r4', 'c0', 'c1');
      const want = Array(copies(name)).fill(range);
      await inEveryOrder(async ({ writer, deleter, net, label }, deliver) => {
        writer.store.apply(kind.write(range));
        deleter.store.apply([
          { op: 'delete', tab: 'T', axis: 'rows', ids: ['r4'] },
        ]);
        await deliver();
        expect(await shownIds(writer.store, 'rows'), label).not.toContain('r4');
        deleter.store.undo();
        net.settle(deleter);
        net.settle(writer);
        for (const peer of [writer, deleter]) {
          expect(await shownIds(peer.store, 'rows'), label).toContain('r4');
          expect(await kind.read(peer.store), label).toEqual(want);
        }
      });
    });

  it('a range whose end row its writer moved away while a collaborator deleted it stays as written, and an unrelated merge is kept', async () => {
    const written = cells('r0', 'r4', 'c0', 'c1');
    for (const [name, kind] of Object.entries(KINDS)) {
      if (name === 'merge' || name === 'filter') continue;
      await inEveryOrder(async ({ writer, deleter, net, label }, deliver) => {
        const other = cells('r5', 'r6', 'c0', 'c1');
        writer.store.apply([
          {
            op: 'setEntry',
            tab: 'T',
            type: 'merges',
            id: 'z9',
            value: { range: other },
          },
        ]);
        net.settle(writer);
        writer.store.apply([
          { op: 'move', tab: 'T', axis: 'rows', ids: ['r3'], after: 'r7' },
        ]);
        writer.store.apply(kind.write(written));
        deleter.store.apply([
          { op: 'delete', tab: 'T', axis: 'rows', ids: ['r4'] },
        ]);
        await deliver();
        const want = Array(copies(name)).fill(written);
        for (const store of [
          writer.store,
          deleter.store,
          await reopened(writer),
        ]) {
          expect(await kind.read(store), `${name} ${label}`).toEqual(want);
          expect(
            (await firstChunk(store)).merges?.z9?.range,
            `${name} ${label}`,
          ).toEqual(other);
        }
        expect(net.settle(writer), `${name} ${label}`).toBe(0);
      });
    }
  });

  it('a range written after its writer sorted, ending on a row a collaborator deleted, stays as written on both stores', async () => {
    const order = ['r5', 'r2', 'r7', 'r0', 'r6', 'r3', 'r1', 'r4'];
    const written = cells('r2', 'r6', 'c0', 'c0');
    await inEveryOrder(async ({ writer, deleter, net, label }, deliver) => {
      writer.store.apply([
        { op: 'sort', tab: 'T', axis: 'rows', orderedIds: order },
      ]);
      writer.store.apply(KINDS.format.write(written));
      deleter.store.apply([
        { op: 'delete', tab: 'T', axis: 'rows', ids: ['r6'] },
      ]);
      await deliver();
      for (const store of [writer.store, deleter.store, await reopened(writer)])
        expect(await KINDS.format.read(store), label).toEqual([written]);
      expect(net.settle(writer), label).toBe(0);
    });
  });
});
