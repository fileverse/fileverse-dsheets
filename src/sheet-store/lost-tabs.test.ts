import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { createSheetStore, initSheet } from './store';
import { ROOT, makePeers, sync, syncAll, view, type Peer } from './testing';

/** Sends `to` what it lacks of `from`, one way, as a partial sync does. */
const send = (from: Peer, to: Peer) =>
  Y.applyUpdate(
    to.doc,
    Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)),
    'remote',
  );

const move = (peer: Peer, tab: string, after: string | null) =>
  peer.store.apply([{ op: 'moveTab', tab, after }]);

const tabsOf = async (peer: Peer) =>
  (await peer.store.open()).tabs.map((tab) => tab.id);

/** `count` peers on a sheet with tabs T and U, U holding one cell. */
function twoTabs(count: number): Peer[] {
  const peers = makePeers(count, 2, 2);
  peers[0].store.apply([
    {
      op: 'addTab',
      tab: 'U',
      name: 'Two',
      after: 'T',
      rows: ['x'],
      cols: ['y'],
    },
    {
      op: 'setCells',
      tab: 'U',
      cells: [{ row: 'x', col: 'y', content: { v: 'kept' } }],
    },
  ]);
  syncAll(peers);
  return peers;
}

/** Moves of U that leave it in no client's tab order: two of them each drop the copy the other keeps. */
function loseU([a, b, c]: Peer[]) {
  move(a, 'U', null);
  send(a, c);
  move(b, 'U', null);
  send(b, c);
  move(a, 'U', 'T');
}

describe('sheet store: a tab that concurrent moves left out of the order', () => {
  it('is put back on every client, with its cells', async () => {
    const peers = twoTabs(3);
    loseU(peers);
    syncAll(peers);

    const orders = await Promise.all(peers.map(tabsOf));
    expect([...orders[0]].sort()).toEqual(['T', 'U']);
    expect(orders[1]).toEqual(orders[0]);
    expect(orders[2]).toEqual(orders[0]);
    for (const peer of peers)
      expect((await view(peer.store, 'U')).grid['0,0']).toEqual({ v: 'kept' });
  });

  it('is put back when the doc is opened, and not by a read-only store', async () => {
    const [a] = twoTabs(1);
    const order = a.doc.getArray<string>(`${ROOT}/tabOrder`);
    a.store.destroy();
    a.doc.transact(() => order.delete(order.toArray().indexOf('U'), 1));

    const before = Y.encodeStateAsUpdate(a.doc);
    const viewer = createSheetStore(a.doc, ROOT, {
      getFingerprint: () => '',
      readOnly: true,
    });
    expect(Y.encodeStateAsUpdate(a.doc)).toEqual(before);
    viewer.destroy();

    const store = createSheetStore(a.doc, ROOT, { getFingerprint: () => '' });
    expect((await store.open()).tabs.map((tab) => tab.id)).toEqual(['T', 'U']);
    store.destroy();
  });

  it('puts the first tab of a new sheet back, which has no stored name', async () => {
    const [a] = makePeers(1);
    a.store.destroy();
    const doc = new Y.Doc();
    initSheet(
      doc,
      ROOT,
      [
        { id: 'tfirst', rows: ['x'], cols: ['y'] },
        { id: 'U', name: 'Two', rows: ['x'], cols: ['y'] },
      ],
      { sharedIds: true },
    );
    doc.getArray(`${ROOT}/tabOrder`).delete(0, 1);
    const store = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
    expect((await store.open()).tabs.map((tab) => tab.id).sort()).toEqual([
      'U',
      'tfirst',
    ]);
    store.destroy();
  });

  it('leaves an undone new tab and a deleted tab gone', async () => {
    const [a, b] = makePeers(2, 2, 2);
    a.store.apply([
      {
        op: 'addTab',
        tab: 'U',
        name: 'Two',
        after: 'T',
        rows: ['x'],
        cols: ['y'],
      },
    ]);
    sync(a.doc, b.doc);
    a.store.undo();
    sync(a.doc, b.doc);
    expect(await tabsOf(a)).toEqual(['T']);
    expect(await tabsOf(b)).toEqual(['T']);

    a.store.redo();
    sync(a.doc, b.doc);
    b.store.apply([{ op: 'deleteTab', tab: 'U' }]);
    sync(a.doc, b.doc);
    expect(await tabsOf(a)).toEqual(['T']);
    expect(await tabsOf(b)).toEqual(['T']);
  });

  it('survives random moves on three clients with partial syncs', async () => {
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const tabs = ['T', 'U', 'V'];
    for (let run = 0; run < 300; run += 1) {
      const peers = twoTabs(3);
      peers[0].store.apply([
        {
          op: 'addTab',
          tab: 'V',
          name: 'Three',
          after: 'U',
          rows: ['x'],
          cols: ['y'],
        },
      ]);
      syncAll(peers);
      for (let step = 0; step < 12; step += 1) {
        const tab = rand(4) ? 'U' : tabs[rand(3)];
        const after = [null, ...tabs.filter((t) => t !== tab)][rand(3)];
        move(peers[rand(3)], tab, after);
        for (let n = rand(3); n > 0; n -= 1) {
          const from = rand(3);
          send(peers[from], peers[(from + 1 + rand(2)) % 3]);
        }
      }
      syncAll(peers);
      const orders = await Promise.all(peers.map(tabsOf));
      expect([...orders[0]].sort(), `run ${run}`).toEqual(tabs);
      expect(orders[1], `run ${run}`).toEqual(orders[0]);
      expect(orders[2], `run ${run}`).toEqual(orders[0]);
      peers.forEach((peer) => peer.store.destroy());
    }
  });
});
