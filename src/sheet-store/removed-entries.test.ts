import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createSheetStore } from './store';
import { makePeers, ROOT, sync, view, type Peer } from './testing';
import type { Command, Json } from './types';

const rows = Array.from({ length: 10 }, (_, i) => `r${i}`);
const range = {
  kind: 'cells',
  r1: 'r2',
  r2: 'r7',
  c1: 'c0',
  c2: 'c1',
} as const;

type Kind = {
  add: Command[];
  remove: Command;
  /** A collaborator's own change to the same entry, not a delete or sort. */
  edit: Command;
  read: (peer: Peer) => Promise<unknown>;
};

const entry = (type: 'merges' | 'dv' | 'cf', value: Json): Command => ({
  op: 'setEntry',
  tab: 'T',
  type,
  id: 'k',
  value,
});

const stored = (name: string, key: string) => async (peer: Peer) =>
  peer.doc.getMap(name).get(key) ?? null;

const SUM = {
  fx: {
    s: ['=SUM(', 0, ')'],
    refs: [{ t: 'range' as const, r1: 'r2', c1: 'c0', r2: 'r7', c2: 'c0' }],
  },
};
const formula = (content: typeof SUM | { v: string } | null): Command => ({
  op: 'setCells',
  tab: 'T',
  cells: [{ row: 'r0', col: 'c1', content }],
});

const border = (id: string): Command => ({
  op: 'setRange',
  tab: 'T',
  id,
  range,
  kind: 'border',
  props: { style: 1 },
});

const name = (value: Json): Command => ({
  op: 'setWorkbookEntry',
  type: 'names',
  id: 'n1',
  value,
});
const NAMED = {
  name: 'Big',
  ref: { t: 'range', tab: 'T', r1: 'r2', c1: 'c0', r2: 'r7', c2: 'c0' },
};

const KINDS: Record<string, Kind> = {
  'conditional format': {
    add: [entry('cf', { ranges: [range], rule: { type: 'old' } })],
    remove: entry('cf', null),
    edit: entry('cf', { ranges: [range], rule: { type: 'new' } }),
    read: stored('t/T/cf', 'k'),
  },
  'validation rule': {
    add: [entry('dv', { ranges: [range], rule: { type: 'old' } })],
    remove: entry('dv', null),
    edit: entry('dv', { ranges: [range], rule: { type: 'new' } }),
    read: stored('t/T/dv', 'k'),
  },
  merge: {
    add: [entry('merges', { range })],
    remove: entry('merges', null),
    edit: entry('merges', { range: { ...range, c2: 'c0' } }),
    read: stored('t/T/merges', 'k'),
  },
  filter: {
    add: [{ op: 'setTabValue', tab: 'T', key: 'filterRange', value: range }],
    remove: { op: 'setTabValue', tab: 'T', key: 'filterRange', value: null },
    edit: {
      op: 'setTabValue',
      tab: 'T',
      key: 'filterRange',
      value: { ...range, c2: 'c0' },
    },
    read: stored('t/T/props', 'filterRange'),
  },
  border: {
    add: [border('k')],
    remove: { op: 'deleteRange', tab: 'T', id: 'k' },
    edit: border('k'),
    read: stored('t/T/ranges', 'k'),
  },
  'defined name': {
    add: [name(NAMED)],
    remove: name(null),
    edit: name({ ...NAMED, name: 'Other' }),
    read: stored(`${ROOT}/names`, 'n1'),
  },
  formula: {
    add: [formula(SUM)],
    remove: formula(null),
    edit: formula({ v: 'typed' }),
    read: stored('t/T/cells', 'r0:c1'),
  },
};

const STRUCTURAL: Record<string, Command> = {
  'a delete of its end row': {
    op: 'delete',
    tab: 'T',
    axis: 'rows',
    ids: ['r7'],
  },
  'a sort that moves its ends': {
    op: 'sort',
    tab: 'T',
    axis: 'rows',
    orderedIds: [...rows].reverse(),
  },
};

/** Two peers, in both client orders, since Yjs breaks a tie by client ID. */
function bothOrders(kind: Kind): Array<[Peer, Peer]> {
  return [false, true].map((swap) => {
    const peers = makePeers(2, 10, 2);
    const [a, b] = swap ? [peers[1], peers[0]] : peers;
    a.store.apply(kind.add);
    sync(a.doc, b.doc);
    return [a, b];
  });
}

describe('sheet store: a removal against a concurrent delete or sort', () => {
  for (const [kindName, kind] of Object.entries(KINDS)) {
    for (const [structuralName, command] of Object.entries(STRUCTURAL)) {
      // A sort moves a formula cell's own row; its content is not rewritten.
      if (kindName === 'formula' && command.op === 'sort') continue;
      it(`keeps a removed ${kindName} removed after ${structuralName}`, async () => {
        for (const [a, b] of bothOrders(kind)) {
          a.store.apply([kind.remove]);
          b.store.apply([command]);
          sync(a.doc, b.doc);
          sync(a.doc, b.doc);
          expect(await kind.read(a)).toBeNull();
          expect(await kind.read(b)).toBeNull();
        }
      });
    }

    it(`lets a collaborator's own change of a ${kindName} win as before`, async () => {
      const results: unknown[] = [];
      for (const [a, b] of bothOrders(kind)) {
        a.store.apply([kind.remove]);
        b.store.apply([kind.edit]);
        sync(a.doc, b.doc);
        sync(a.doc, b.doc);
        results.push(await kind.read(a));
        expect(await kind.read(b)).toEqual(await kind.read(a));
      }
      expect(results.every((value) => value !== null)).toBe(true);
    });

    it(`shows a ${kindName} again when the removal is undone, and when it is made again`, async () => {
      const [[a, b]] = bothOrders(kind);
      a.store.apply([kind.remove]);
      a.store.undo();
      sync(a.doc, b.doc);
      expect(await kind.read(b)).not.toBeNull();

      a.store.redo();
      sync(a.doc, b.doc);
      expect(await kind.read(b)).toBeNull();
      a.store.apply(kind.add);
      b.store.apply([STRUCTURAL['a delete of its end row']]);
      sync(a.doc, b.doc);
      expect(await kind.read(a)).not.toBeNull();
    });
  }

  it('keeps a removal when the other client then undoes its delete', async () => {
    for (const kind of Object.values(KINDS)) {
      for (const [a, b] of bothOrders(kind)) {
        a.store.apply([kind.remove]);
        b.store.apply([STRUCTURAL['a delete of its end row']]);
        sync(a.doc, b.doc);
        sync(a.doc, b.doc);
        b.store.undo();
        sync(a.doc, b.doc);
        sync(a.doc, b.doc);
        expect(await kind.read(a)).toBeNull();
        expect(await kind.read(b)).toBeNull();
        expect((await view(b.store)).rows).toEqual(rows);
      }
    }
  });

  it('keeps an edit that survived a removal when a later edit of it is undone', async () => {
    for (const [a, b] of bothOrders(KINDS['conditional format'])) {
      const kind = KINDS['conditional format'];
      a.store.apply([kind.remove]);
      b.store.apply([kind.edit]);
      sync(a.doc, b.doc);
      const survived = await kind.read(b);
      b.store.apply([
        entry('cf', { ranges: [range], rule: { type: 'later' } }),
      ]);
      b.store.undo();
      sync(a.doc, b.doc);
      expect(await kind.read(a)).toEqual(survived);
      expect(await kind.read(b)).toEqual(survived);
    }
  });

  it('cleans a doc that merged while no store was open, and a read-only store does not', async () => {
    const [[a, b]] = bothOrders(KINDS['conditional format']);
    a.store.apply([KINDS['conditional format'].remove]);
    b.store.apply([STRUCTURAL['a delete of its end row']]);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(a.doc));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(b.doc));

    const viewer = createSheetStore(doc, ROOT, {
      getFingerprint: () => '',
      readOnly: true,
    });
    const before = Y.encodeStateAsUpdate(doc);
    viewer.destroy();
    expect(Y.encodeStateAsUpdate(doc)).toEqual(before);

    createSheetStore(doc, ROOT, { getFingerprint: () => '' }).destroy();
    expect(doc.getMap('t/T/cf').has('k')).toBe(false);
  });

  it('keeps the rows and cells of the delete or sort that lost the entry', async () => {
    const [[a, b]] = bothOrders(KINDS.merge);
    a.store.apply([KINDS.merge.remove]);
    b.store.apply([STRUCTURAL['a delete of its end row']]);
    sync(a.doc, b.doc);
    sync(a.doc, b.doc);
    expect((await view(a.store)).rows).toEqual(rows.filter((r) => r !== 'r7'));
  });
});
