import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { createSheetStore } from './store';
import type { TabChunk } from './types';
import { ROOT, makePeers, sync } from './testing';

const query = { kind: 'liveQuery', row: 'r1', col: 'c0', data: { name: 'x' } };

async function entriesOf(store: ReturnType<typeof createSheetStore>) {
  const chunks: TabChunk[] = [];
  await store.readTab('T', (chunk) => chunks.push(chunk));
  return chunks.find((chunk) => chunk.first)?.entries ?? {};
}

describe('sheet store: entries outside history', () => {
  it('writes tab entries outside undo history, as a batch of their own that collaborators get', async () => {
    const [a, b] = makePeers(2);
    a.store.writeEntries('T', { lq1: query, 'bad:id': query });
    const batch = a.batches.at(-1)!;
    expect(batch.origin).toBe('entries');
    expect(batch.history).toEqual({ undo: 0, redo: 0 });
    expect(batch.maps).toEqual([
      { tab: 'T', type: 'entries', set: { lq1: query }, deleted: [] },
    ]);
    sync(a.doc, b.doc);
    expect(await entriesOf(b.store)).toEqual({ lq1: query });
    a.store.writeEntries('T', { lq1: null });
    expect(await entriesOf(a.store)).toEqual({});
    a.store.writeEntries('missing', { lq1: query });
    expect(a.batches.at(-1)!.maps).toEqual([
      { tab: 'T', type: 'entries', set: {}, deleted: ['lq1'] },
    ]);
  });

  it('a read-only store refuses entries with a warning', async () => {
    const [a] = makePeers(1);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(a.doc));
    const store = createSheetStore(doc, ROOT, {
      getFingerprint: () => '',
      readOnly: true,
    });
    const warnings: unknown[] = [];
    store.onChange((batch) => warnings.push(...batch.warnings));
    store.writeEntries('T', { lq1: query });
    expect(warnings).toEqual([{ code: 'read-only', detail: 'entries' }]);
    expect(await entriesOf(store)).toEqual({});
  });
});
