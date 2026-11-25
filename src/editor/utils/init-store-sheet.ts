import type * as Y from 'yjs';
import {
  initSheet,
  newColId,
  newEntryId,
  newRowId,
  readStoreFormat,
} from '../../sheet-store';

export const NEW_SHEET_ROWS = 84;
export const NEW_SHEET_COLS = 60;

/**
 * Creates a new sheet as v2, only when the doc holds no sheet at all: the v1
 * array is empty and meta has no format. Until IndexedDB has replayed
 * (`localStoreSynced` false) the doc can be empty while IndexedDB holds the
 * sheet, so nothing is created. Returns whether it did.
 */
export function initNewStoreSheet(
  doc: Y.Doc,
  dsheetId: string,
  localStoreSynced = true,
): boolean {
  if (!localStoreSynced) return false;
  const v1Empty =
    !doc.share.has(dsheetId) || doc.getArray(dsheetId).length === 0;
  if (!v1Empty || readStoreFormat(doc, dsheetId) !== 1) return false;
  initSheet(doc, dsheetId, [
    {
      id: newEntryId(),
      name: 'Sheet1',
      rows: Array.from({ length: NEW_SHEET_ROWS }, newRowId),
      cols: Array.from({ length: NEW_SHEET_COLS }, newColId),
    },
  ]);
  return true;
}
