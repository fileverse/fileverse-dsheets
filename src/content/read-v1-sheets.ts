import * as Y from 'yjs';
import { readDefinedNamesFromYdoc } from '../editor/utils/defined-names-ydoc';
import { expandSheetDataVerification } from '../editor/utils/import-compaction';
import type { DefinedName, Sheet } from '../sheet-engine/core/types';

const unreadable = () => new Error('content: not a v1 sheet');

/**
 * One stored v1 sheet as ddocs.new reads it for export: plain values, with
 * `celldata` as a list and interned data validation written out.
 */
function readSheet(entry: unknown): Sheet {
  const value =
    entry instanceof Y.Map || entry instanceof Y.Array ? entry.toJSON() : entry;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw unreadable();
  const stored = value as Record<string, unknown>;
  const cells = stored.celldata;
  if (cells != null && typeof cells !== 'object') throw unreadable();
  const celldata = Array.isArray(cells) ? cells : Object.values(cells ?? {});
  const sheet: Record<string, unknown> = { ...stored, celldata };
  return expandSheetDataVerification(sheet) as never;
}

/** The sheets and defined names of the v1 sheet at `root`; throws if any entry is not a sheet. */
export function readV1Sheets(
  doc: Y.Doc,
  root: string,
): { sheets: Sheet[]; definedNames: DefinedName[] } {
  return {
    sheets: doc.getArray<unknown>(root).toArray().map(readSheet),
    definedNames: readDefinedNamesFromYdoc(doc, root),
  };
}
