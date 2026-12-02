import type { DefinedName, Sheet } from '../sheet-engine/core/types';
import { STORE_FORMAT } from '../sheet-store/layout';
import { readStoreFormat } from '../sheet-store/store';
import { decodeDsheet, isComplete, type DsheetContent } from './decode';
import { readV1Sheets } from './read-v1-sheets';
import { listRoots } from './roots';

export type DsheetReadFailure =
  | 'empty'
  | 'invalid'
  | 'no-such-root'
  | 'unsupported-format';

export type DsheetRead =
  | {
      ok: true;
      format: 1 | 2;
      sheets: Sheet[];
      definedNames: DefinedName[];
    }
  | { ok: false; reason: DsheetReadFailure };

const failed = (reason: DsheetReadFailure): DsheetRead => ({
  ok: false,
  reason,
});

/**
 * Every tab of the sheet at `root`, read from bytes with no editor mounted.
 * Nothing is recalculated: formula cells carry the stored results. A sheet
 * that cannot be read in full is `invalid`.
 */
export async function readDsheetSheets(
  content: DsheetContent,
  root: string,
): Promise<DsheetRead> {
  const doc = decodeDsheet(content);
  if (!doc) return failed('invalid');
  try {
    const roots = isComplete(doc) ? listRoots(doc) : null;
    if (!roots) return failed('invalid');
    if (roots.length === 0) return failed('empty');
    if (!roots.includes(root)) return failed('no-such-root');
    const format = readStoreFormat(doc, root);
    if (format > STORE_FORMAT) return failed('unsupported-format');
    // v2 is not read yet.
    if (format === STORE_FORMAT) return failed('invalid');
    return { ok: true, format: 1, ...readV1Sheets(doc, root) };
  } catch {
    return failed('invalid');
  } finally {
    doc.destroy();
  }
}
