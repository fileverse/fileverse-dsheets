import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { resolverFromOrders, toA1, toStoredFormula } from './formula/convert';
import { createSheetStore } from './store';
import { makePeers, ROOT, syncAll, view, type Peer } from './testing';
import type { Command, StoredFormula } from './types';

const mulberry32 = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

async function tabsOf(peer: Peer) {
  const meta = await peer.store.open();
  const tabs = [];
  for (const t of meta.tabs) {
    const v = await view(peer.store, t.id);
    tabs.push({
      id: t.id,
      name: String(t.props.name),
      rows: v.rows,
      cols: v.cols,
      v,
    });
  }
  return tabs;
}

/** Everything a user can see, by display position, with formulas as A1 text. */
async function visible(peer: Peer) {
  const tabs = await tabsOf(peer);
  const resolver = resolverFromOrders(tabs);
  return tabs.map((t) => {
    const cells: Record<string, unknown> = {};
    for (const cell of t.v.chunks.flatMap((c) => c.cells)) {
      const pos = `${t.rows.indexOf(cell.row)},${t.cols.indexOf(cell.col)}`;
      const content = cell.content?.fx
        ? { f: toA1(cell.content.fx as StoredFormula, t.id, resolver) }
        : cell.content;
      cells[pos] = { content, format: cell.format };
    }
    const first = t.v.chunks[0];
    return {
      name: t.name,
      rows: t.rows.length,
      cols: t.cols.length,
      cells,
      merges: first.merges,
      ranges: first.ranges,
    };
  });
}

async function randomCommand(
  peer: Peer,
  rnd: () => number,
  n: number,
): Promise<Command[] | 'undo' | 'redo'> {
  const tabs = await tabsOf(peer);
  const tab = tabs[Math.floor(rnd() * tabs.length)];
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const row = () => pick(tab.rows);
  const col = () => pick(tab.cols);
  const roll = rnd();
  if (roll < 0.06) return 'undo';
  if (roll < 0.08) return 'redo';
  if (tab.rows.length < 2 || tab.cols.length < 2) {
    return [
      {
        op: 'insert',
        tab: tab.id,
        axis: tab.rows.length < 2 ? 'rows' : 'cols',
        after: null,
        ids: [`n${n}`],
      },
    ];
  }
  if (roll < 0.35)
    return [
      {
        op: 'setCells',
        tab: tab.id,
        cells: [
          { row: row(), col: col(), content: rnd() < 0.2 ? null : { v: n } },
        ],
      },
    ];
  if (roll < 0.45) {
    const resolver = resolverFromOrders(tabs);
    const r = 1 + Math.floor(rnd() * tab.rows.length);
    const fx = toStoredFormula(`=SUM(A1:B${r})+A${r}`, tab.id, resolver);
    return fx
      ? [
          {
            op: 'setCells',
            tab: tab.id,
            cells: [{ row: row(), col: col(), content: { fx } }],
          },
        ]
      : [];
  }
  if (roll < 0.52)
    return [
      {
        op: 'setFormat',
        tab: tab.id,
        cells: [
          {
            row: row(),
            col: col(),
            props: { bg: pick(['red', 'blue', null]) },
          },
        ],
      },
    ];
  if (roll < 0.57) {
    return [
      {
        op: 'setRange',
        tab: tab.id,
        id: `g${n}`,
        range: { kind: 'cells', r1: row(), r2: row(), c1: col(), c2: col() },
        kind: 'format',
        props: { bg: pick(['green', 'pink']) },
      },
    ];
  }
  if (roll < 0.67)
    return [
      {
        op: 'insert',
        tab: tab.id,
        axis: rnd() < 0.7 ? 'rows' : 'cols',
        after: rnd() < 0.2 ? null : row(),
        ids: [`n${n}`],
      },
    ].map((c) =>
      c.axis === 'cols' ? { ...c, after: rnd() < 0.2 ? null : col() } : c,
    ) as Command[];
  if (roll < 0.75)
    return [{ op: 'delete', tab: tab.id, axis: 'rows', ids: [row()] }];
  if (roll < 0.79)
    return [{ op: 'delete', tab: tab.id, axis: 'cols', ids: [col()] }];
  if (roll < 0.86) {
    const id = row();
    const after = pick([null, ...tab.rows.filter((r) => r !== id)]);
    return [{ op: 'move', tab: tab.id, axis: 'rows', ids: [id], after }];
  }
  if (roll < 0.91) {
    const start = Math.floor(rnd() * (tab.rows.length - 1));
    const run = tab.rows.slice(start, start + 2 + Math.floor(rnd() * 3));
    return [
      { op: 'sort', tab: tab.id, axis: 'rows', orderedIds: [...run].reverse() },
    ];
  }
  if (roll < 0.96) {
    const [r1, r2, c1, c2] = [row(), row(), col(), col()];
    return [
      {
        op: 'setEntry',
        tab: tab.id,
        type: 'merges',
        id: `m${n}`,
        value: { range: { kind: 'cells', r1, r2, c1, c2 } },
      },
    ];
  }
  if (roll < 0.98 || tabs.length < 2) {
    return [
      {
        op: 'addTab',
        tab: `tab${n}`,
        name: `Tab ${n}`,
        after: pick(tabs).id,
        rows: [`n${n}a`, `n${n}b`],
        cols: [`n${n}x`, `n${n}y`],
      },
    ];
  }
  return [{ op: 'deleteTab', tab: pick(tabs.filter((t) => t.id !== 'T')).id }];
}

describe('sheet store convergence', () => {
  it.each(Array.from({ length: 40 }, (_, i) => 1000 + i))(
    'seed %i: every store shows the same sheet',
    async (seed) => {
      const rnd = mulberry32(seed);
      const peers = makePeers(3 + Math.floor(rnd() * 3), 6, 4);
      for (let n = 0; n < 60; n += 1) {
        const peer = peers[Math.floor(rnd() * peers.length)];
        const cmd = await randomCommand(peer, rnd, n);
        if (cmd === 'undo') peer.store.undo();
        else if (cmd === 'redo') peer.store.redo();
        else peer.store.apply(cmd);
        if (rnd() < 0.3) {
          const a = peers[Math.floor(rnd() * peers.length)];
          const b = peers[Math.floor(rnd() * peers.length)];
          if (a !== b)
            Y.applyUpdate(
              b.doc,
              Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)),
              'remote',
            );
        }
      }
      syncAll(peers);
      syncAll(peers);
      const views = await Promise.all(peers.map(visible));
      for (const v of views.slice(1)) expect(v).toEqual(views[0]);
      for (const peer of peers) {
        const copy = new Y.Doc();
        Y.applyUpdate(copy, Y.encodeStateAsUpdate(peer.doc));
        const fresh = createSheetStore(copy, ROOT, {
          getFingerprint: () => '',
        });
        expect(await visible({ ...peer, doc: copy, store: fresh })).toEqual(
          views[0],
        );
        for (const tab of await tabsOf(peer)) {
          const raw = peer.doc
            .getArray<string>(`${ROOT}/t/${tab.id}/rows`)
            .toArray();
          expect(raw).toEqual(tab.rows);
        }
      }
    },
  );
});
