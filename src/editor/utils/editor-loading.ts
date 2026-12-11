export type SyncStatus = 'initializing' | 'syncing' | 'synced' | 'error';

/**
 * The editor shows the skeleton until the doc is bootstrapped and its sheets
 * are loaded. A read-only editor with no sheets to show keeps waiting for
 * them: the store's, or else the v1 array's. Once loaded, a bootstrap that runs
 * again (a local store refresh, a read-only change) does not bring the skeleton
 * back, which would unmount the Workbook.
 */
export function isEditorLoading({
  isDataLoaded,
  syncStatus,
  isReadOnly,
  v1SheetCount,
  storeLoaded,
  hasLoaded,
}: {
  isDataLoaded: boolean;
  syncStatus: SyncStatus;
  isReadOnly: boolean;
  /** Sheets in the v1 array. */
  v1SheetCount: number;
  /** Store mode has loaded a v2 sheet. */
  storeLoaded: boolean;
  /** The editor has already left the skeleton. */
  hasLoaded: boolean;
}): boolean {
  if (hasLoaded && isDataLoaded) return false;
  return (
    !isDataLoaded ||
    syncStatus === 'initializing' ||
    syncStatus === 'syncing' ||
    (isReadOnly && !storeLoaded && v1SheetCount === 0)
  );
}
