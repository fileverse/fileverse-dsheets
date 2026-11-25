import { describe, expect, it } from 'vitest';
import { isEditorLoading } from './editor-loading';

const ready = {
  isDataLoaded: true,
  syncStatus: 'synced' as const,
  isReadOnly: false,
  v1SheetCount: 0,
  storeLoaded: false,
};

describe('the editor loading state', () => {
  it('a read-only v2 sheet leaves the skeleton once the store has loaded it', () => {
    expect(
      isEditorLoading({ ...ready, isReadOnly: true, storeLoaded: true }),
    ).toBe(false);
  });

  it('a read-only sheet with nothing loaded yet waits, as before', () => {
    expect(isEditorLoading({ ...ready, isReadOnly: true })).toBe(true);
    expect(
      isEditorLoading({ ...ready, isReadOnly: true, v1SheetCount: 1 }),
    ).toBe(false);
  });

  it('waits for the bootstrap whatever the store holds', () => {
    for (const syncStatus of ['initializing', 'syncing'] as const)
      expect(isEditorLoading({ ...ready, syncStatus, storeLoaded: true })).toBe(
        true,
      );
    expect(
      isEditorLoading({ ...ready, isDataLoaded: false, storeLoaded: true }),
    ).toBe(true);
    expect(isEditorLoading(ready)).toBe(false);
  });
});
