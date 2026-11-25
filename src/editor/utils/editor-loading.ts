export type SyncStatus = 'initializing' | 'syncing' | 'synced' | 'error';

/**
 * The editor shows the skeleton until the doc is bootstrapped and its sheets
 * are loaded. A read-only editor with no sheets to show keeps waiting for
 * them: the store's, or else the v1 array's.
 */
export function isEditorLoading({
  isDataLoaded,
  syncStatus,
  isReadOnly,
  v1SheetCount,
  storeLoaded,
}: {
  isDataLoaded: boolean;
  syncStatus: SyncStatus;
  isReadOnly: boolean;
  /** Sheets in the v1 array. */
  v1SheetCount: number;
  /** Store mode has loaded a v2 sheet. */
  storeLoaded: boolean;
}): boolean {
  return (
    !isDataLoaded ||
    syncStatus === 'initializing' ||
    syncStatus === 'syncing' ||
    (isReadOnly && !storeLoaded && v1SheetCount === 0)
  );
}
