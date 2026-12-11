import * as Y from 'yjs';
import { STORE_FORMAT } from '../sheet-store/layout';
import { readStoreFormat, storeHasContent } from '../sheet-store/store';

// Y.Map#size walks every entry; keys() is lazy, so this stops at the first.
const hasAnyEntry = (value: unknown): boolean => {
  if (value instanceof Y.Map) return !value.keys().next().done;
  if (value instanceof Y.Array) return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === 'object') {
    for (const key in value) {
      if (Object.prototype.hasOwnProperty.call(value, key)) return true;
    }
  }
  return false;
};

/**
 * Mirrors dsheets.new `isEmptySheet` (components/dsheet-editor/editor-utils.ts):
 * no sheets → empty; more than one sheet → content; otherwise content when
 * sheet 0 has any config key or any celldata entry. Stops at the first live
 * entry, so it does not walk the sheet.
 */
export function computeHasContent(doc: Y.Doc, dsheetId: string): boolean {
  const format = readStoreFormat(doc, dsheetId);
  if (format === STORE_FORMAT) return storeHasContent(doc, dsheetId);
  // A newer format cannot be read here, so it is never reported as empty.
  if (format > STORE_FORMAT) return true;
  const sheets = doc.getArray<unknown>(dsheetId);
  if (sheets.length === 0) return false;
  if (sheets.length > 1) return true;
  const sheet = sheets.get(0);
  const read = (key: string): unknown =>
    sheet instanceof Y.Map
      ? sheet.get(key)
      : (sheet as Record<string, unknown> | null)?.[key];
  return hasAnyEntry(read('config')) || hasAnyEntry(read('celldata'));
}
