import type * as Y from 'yjs';
import { STORE_SUPPORTED_FORMAT } from './format-gate';

/**
 * How the editor runs a sheet, decided by its stored format: the v1 array, the
 * sheet store, or locked because the format is newer than this client knows.
 */
export type SheetMode = 'v1' | 'store' | 'locked';

export function sheetModeForFormat(format: number): SheetMode {
  if (format > STORE_SUPPORTED_FORMAT) return 'locked';
  return format === STORE_SUPPORTED_FORMAT ? 'store' : 'v1';
}

/**
 * Calls `onChange` when the sheet's meta map changes, which is where its format
 * is kept. Returns a function that stops. Writes nothing into the doc.
 */
export function subscribeSheetFormat(
  doc: Y.Doc,
  dsheetId: string,
  onChange: () => void,
): () => void {
  const meta = doc.getMap(`${dsheetId}/meta`);
  meta.observe(onChange);
  return () => meta.unobserve(onChange);
}

/**
 * Whether there is a workbook to show. A store sheet needs its loaded store. A
 * v1 sheet needs sheets, or to be a new sheet this client creates as v1. A
 * locked sheet shows none: a migrated one still holds its old v1 array.
 */
export function shouldRenderSheet({
  mode,
  storeLoaded,
  v1SheetCount,
  isNewSheet,
  createAsStore,
}: {
  mode: SheetMode;
  storeLoaded: boolean;
  v1SheetCount: number;
  isNewSheet: boolean;
  createAsStore: boolean;
}): boolean {
  if (mode === 'locked') return false;
  if (mode === 'store') return storeLoaded;
  return v1SheetCount > 0 || (isNewSheet && !createAsStore);
}

/**
 * True while no Workbook may mount: a sheet outside v1 mode whose store is not
 * loaded. The v1 Workbook would show a default sheet or a migrated sheet's old
 * v1 content.
 */
export function workbookWaitsForStore(
  mode: SheetMode,
  storeLoaded: boolean,
): boolean {
  return mode !== 'v1' && !storeLoaded;
}
