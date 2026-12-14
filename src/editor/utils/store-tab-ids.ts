import { newTabId } from '../../sheet-store';

/**
 * Workbook settings for the sheet ID of a new or copied tab. In store mode a
 * tab ID is repeated in every Yjs type name of the tab, so new tabs get short
 * IDs; otherwise the engine keeps its own (uuid) IDs. Spread into the
 * Workbook's props: an undefined `generateSheetId` would override the
 * engine's default.
 */
export const storeSheetIdSettings = (
  storeMode: boolean,
): { generateSheetId?: () => string } =>
  storeMode ? { generateSheetId: newTabId } : {};
