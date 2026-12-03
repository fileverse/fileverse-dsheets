import * as Y from 'yjs';
import { createSheetStore, initSheet, planImport } from '../../sheet-store';

type Plain = Record<string, unknown>;

/** A new v2 sheet under `dsheetId` that holds imported sheets and their names, as bytes. */
export function buildV2Content(
  dsheetId: string,
  sheets: Plain[],
  names: Plain[],
): Uint8Array {
  const doc = new Y.Doc();
  try {
    initSheet(doc, dsheetId, []);
    const store = createSheetStore(doc, dsheetId, { getFingerprint: () => '' });
    const plan = planImport(sheets, {
      existing: [],
      deleted: [],
      existingNames: [],
      replace: false,
      names,
    });
    store.apply(plan.commands);
    for (const [tab, writes] of plan.results)
      if (writes.length > 0) store.writeResults(tab, writes);
    store.destroy();
    return Y.encodeStateAsUpdate(doc);
  } finally {
    doc.destroy();
  }
}
