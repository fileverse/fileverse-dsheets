import { describe, expect, it } from 'vitest';
import { makePeers, sync } from './testing';

describe('sheet store: deleted tab IDs', () => {
  it('lists the tabs deleted in this session and by a collaborator, and none before a delete', async () => {
    const [a, b] = makePeers(2);
    expect(a.store.deletedTabIds()).toEqual([]);
    a.store.apply([
      { op: 'addTab', tab: 'U', name: 'Two', after: null, rows: [], cols: [] },
    ]);
    a.store.apply([{ op: 'deleteTab', tab: 'U' }]);
    expect(a.store.deletedTabIds()).toEqual(['U']);
    sync(a.doc, b.doc);
    expect(b.store.deletedTabIds()).toEqual(['U']);
  });
});
