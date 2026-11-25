import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({ fail: false }));

vi.mock('y-indexeddb', () => ({
  IndexeddbPersistence: class MockIndexeddbPersistence {
    whenSynced = harness.fail
      ? Promise.reject(new Error('IndexedDB unavailable'))
      : Promise.resolve();

    on() {}

    destroy() {
      return Promise.resolve();
    }
  },
}));

vi.mock('../../sync-local/useSyncManager', () => ({
  useSyncManager: () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    isReady: false,
    isSyncing: false,
    terminateSession: vi.fn(),
    updateTitle: vi.fn(),
    awareness: null,
    hasCollabContentInitialised: false,
    state: { status: 'idle' },
  }),
}));

vi.mock('../../constants', () => ({
  presenceColor: () => '#5298FF',
}));

import { useEditorSync } from './use-editor-sync';

type EditorSync = ReturnType<typeof useEditorSync>;

// A server render runs the hook body; effects do not run, so tests call
// refreshIndexedDB (the bootstrap) themselves.
const renderEditorSync = (
  options: { readOnly?: boolean; indexedDb?: boolean } = {},
): EditorSync => {
  const holder: { current: EditorSync | null } = { current: null };
  const Probe = () => {
    holder.current = useEditorSync(
      'sheet',
      options.indexedDb ?? true,
      options.readOnly ?? false,
      '',
      undefined,
      undefined,
      () => {},
      undefined,
      true,
    );
    return null;
  };
  renderToString(createElement(Probe));
  if (!holder.current) throw new Error('useEditorSync did not render');
  return holder.current;
};

describe('whether IndexedDB has replayed into the doc (store mode seed gate)', () => {
  beforeEach(() => {
    harness.fail = false;
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('is false until the bootstrap has synced IndexedDB, then true', async () => {
    const sync = renderEditorSync();
    expect(sync.isLocalStoreSynced()).toBe(false);
    await sync.refreshIndexedDB();
    expect(sync.isLocalStoreSynced()).toBe(true);
  });

  it('stays false when IndexedDB failed, though the bootstrap went on', async () => {
    harness.fail = true;
    const sync = renderEditorSync();
    await sync.refreshIndexedDB();
    expect(sync.isLocalStoreSynced()).toBe(false);
  });

  it('is true when this editor attaches no IndexedDB', () => {
    expect(renderEditorSync({ readOnly: true }).isLocalStoreSynced()).toBe(
      true,
    );
    expect(renderEditorSync({ indexedDb: false }).isLocalStoreSynced()).toBe(
      true,
    );
  });
});
