import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { createSheetStore } from './store';
import { ROOT, makePeers, sync } from './testing';

describe('sheet store: comment anchors', () => {
  it('writes anchors outside undo history, as a batch of their own that collaborators get', async () => {
    const [a, b] = makePeers(2);
    a.store.writeAnchors({ c1: { tab: 'T', row: 'r1', col: 'c0' } });
    const batch = a.batches.at(-1)!;
    expect(batch.origin).toBe('anchors');
    expect(batch.history).toEqual({ undo: 0, redo: 0 });
    expect(batch.maps).toEqual([
      {
        tab: null,
        type: 'commentAnchors',
        set: { c1: { tab: 'T', row: 'r1', col: 'c0' } },
        deleted: [],
      },
    ]);
    sync(a.doc, b.doc);
    expect((await b.store.open()).commentAnchors).toEqual({
      c1: { tab: 'T', row: 'r1', col: 'c0' },
    });
  });

  it('an undone change to an anchor puts back the anchor written outside history', async () => {
    const [a] = makePeers(1);
    a.store.writeAnchors({ c1: { tab: 'T', row: 'r1', col: 'c0' } });
    a.store.apply([
      {
        op: 'setWorkbookEntry',
        type: 'commentAnchors',
        id: 'c1',
        value: { tab: 'T', row: 'r3', col: 'c2' },
      },
    ]);
    a.store.undo();
    expect((await a.store.open()).commentAnchors).toEqual({
      c1: { tab: 'T', row: 'r1', col: 'c0' },
    });
  });

  it('a read-only store refuses anchors with a warning', async () => {
    const [a] = makePeers(1);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(a.doc));
    const store = createSheetStore(doc, ROOT, {
      getFingerprint: () => '',
      readOnly: true,
    });
    const warnings: unknown[] = [];
    store.onChange((batch) => warnings.push(...batch.warnings));
    store.writeAnchors({ c1: { tab: 'T', row: 'r1', col: 'c0' } });
    expect(warnings).toEqual([{ code: 'read-only', detail: 'anchors' }]);
    expect((await store.open()).commentAnchors).toEqual({});
  });
});
