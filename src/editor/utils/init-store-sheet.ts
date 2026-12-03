import type * as Y from 'yjs';
import { initSheet, readStoreFormat } from '../../sheet-store';

export const NEW_SHEET_ROWS = 84;
export const NEW_SHEET_COLS = 60;

/**
 * The seed's IDs are fixed, so two devices that create the same new sheet
 * before they meet merge into one tab. `_` is not base62, so no random row or
 * column ID has this form.
 */
export const SEED_TAB_ID = 'tfirst';
const seedAxisId = (_: unknown, index: number): string => `s_${index}`;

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
  initSheet(
    doc,
    dsheetId,
    [
      {
        id: SEED_TAB_ID,
        name: 'Sheet1',
        rows: Array.from({ length: NEW_SHEET_ROWS }, seedAxisId),
        cols: Array.from({ length: NEW_SHEET_COLS }, seedAxisId),
      },
    ],
    { sharedIds: true },
  );
  return true;
}
