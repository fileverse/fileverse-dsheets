import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { attachContentFingerprint } from '../editor/utils/content-fingerprint';
import { createSheetStore, initSheet } from './store';
import { ROOT } from './testing';

describe('sheet store: snapshot', () => {
  it('returns the update, state vector and fingerprint of the same state', async () => {
    const doc = new Y.Doc();
    const tracker = attachContentFingerprint(doc);
    initSheet(doc, ROOT, [{ id: 'T', name: 'S', rows: ['r0'], cols: ['c0'] }]);
    const store = createSheetStore(doc, ROOT, {
      getFingerprint: tracker.getFingerprint,
    });
    store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r0', col: 'c0', content: { v: 1 } }],
      },
    ]);
    store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r0', col: 'c0', content: null }],
      },
    ]);
    const snap = await store.snapshot();
    const copy = new Y.Doc();
    Y.applyUpdate(copy, snap.update);
    expect(Y.encodeStateVector(copy)).toEqual(snap.stateVector);
    expect(snap.fingerprint).toBe(tracker.getFingerprint());
    expect(snap.fingerprint.endsWith(':0')).toBe(false);
  });
});
