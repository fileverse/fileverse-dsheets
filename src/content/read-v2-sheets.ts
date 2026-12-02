import type * as Y from 'yjs';
import { SheetBinding } from '../sheet-binding/binding';
import type { DefinedName, Sheet } from '../sheet-engine/core/types';
import { createSheetStore } from '../sheet-store/store';

const never = () => null;

/**
 * The sheets and defined names of the v2 sheet at `root`, as a binding loads
 * them: a read-only store and a binding that is never connected, so nothing is
 * written or recalculated. Throws if a tab cannot be read.
 */
export async function readV2Sheets(
  doc: Y.Doc,
  root: string,
): Promise<{ sheets: Sheet[]; definedNames: DefinedName[] }> {
  const store = createSheetStore(doc, root, {
    getFingerprint: () => '',
    readOnly: true,
  });
  const binding = new SheetBinding(store, undefined, {
    repairDelay: never,
    selfCheckDelay: never,
  });
  try {
    const sheets = await binding.load();
    return { sheets, definedNames: binding.definedNames(sheets) };
  } finally {
    binding.destroy();
    store.destroy();
  }
}
