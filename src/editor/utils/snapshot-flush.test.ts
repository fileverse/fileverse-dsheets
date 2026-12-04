import { toUint8Array } from 'js-base64';
import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { snapshotDsheetDocument } from '../../persistence-utils';
import { updateCell } from '../../sheet-engine/core/modules/cell';
import { createSheetStore } from '../../sheet-store';
import { view } from '../../sheet-store/testing';
import {
  ROOT,
  TAB,
  bindEngine,
  newSheetDocs,
} from '../../sheet-binding/testing/bound-engines';
import { loadEngineLocale } from '../../sheet-binding/testing/engine-harness';
import { flushedSnapshot } from './snapshot-flush';

beforeAll(loadEngineLocale);

/** The value a snapshot's bytes hold in the first cell. */
async function firstCell(encodedState: string) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, toUint8Array(encodedState));
  const store = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
  await store.open();
  return (await view(store, TAB)).grid['0,0'];
}

describe('flushedSnapshot', () => {
  it('includes a committed edit that was not flushed yet', async () => {
    const [doc] = newSheetDocs(10, 5, 1);
    const a = await bindEngine(doc);
    // The edit's updater has run, but nothing has flushed it.
    const flush = a.binding.flush.bind(a.binding);
    a.binding.flush = () => {};
    a.edit((d) => updateCell(d, 0, 0, null, 'late'));
    a.binding.flush = flush;
    const take = () => {
      const snapshot = snapshotDsheetDocument('x', a.doc);
      if (snapshot.encodedState === null) throw new Error(snapshot.status);
      return snapshot.encodedState;
    };
    expect(await firstCell(take())).toBeUndefined();
    expect(await firstCell(flushedSnapshot(a.binding, take))).toMatchObject({
      v: 'late',
    });
  });

  it('takes the snapshot without a binding', () => {
    expect(flushedSnapshot(undefined, () => 'taken')).toBe('taken');
    expect(flushedSnapshot(null, () => 'taken')).toBe('taken');
  });
});
