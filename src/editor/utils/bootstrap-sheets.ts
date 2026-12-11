import type * as Y from 'yjs';
import type { Sheet } from '../../sheet-engine/core/types';
import { isFormatLocked } from './format-gate';
import { migrateSheetArrayIfNeeded } from './migrate-new-yjs';
import type { SheetMode } from './sheet-mode';
import { ySheetArrayToPlain } from './update-ydoc';

/**
 * The plain sheets the editor starts from: the v1 array in v1 mode, migrating a
 * legacy array first. Outside v1 mode the array is not read at all; a migrated
 * sheet still holds its old content there.
 */
export function readBootstrapSheets(
  doc: Y.Doc,
  dsheetId: string,
  mode: SheetMode,
): Sheet[] {
  if (mode !== 'v1') return [];
  const sheetArray = doc.getArray(dsheetId);
  if (!isFormatLocked(doc, dsheetId)) {
    migrateSheetArrayIfNeeded(doc, sheetArray);
  }
  return ySheetArrayToPlain(sheetArray as never) as Sheet[];
}
