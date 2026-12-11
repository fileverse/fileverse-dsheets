import type * as Y from 'yjs';
import type { SheetBinding } from '../../sheet-binding/binding';
import { readFormatVersion, STORE_SUPPORTED_FORMAT } from './format-gate';

const IMPORT_REFUSED = 'dsheet import: the sheet cannot be written now';

const bindings = new WeakMap<object, () => SheetBinding | null>();

/**
 * Lets an import called with the editor's handle find the editor's store
 * binding. `read` gives the binding at the time of the import.
 */
export function registerStoreBinding(
  handle: object,
  read: () => SheetBinding | null,
): void {
  bindings.set(handle, read);
}

export type ImportTarget =
  | { kind: 'store'; binding: SheetBinding }
  | { kind: 'v1' };

/**
 * Where an import writes: the sheet store through the binding passed or the
 * one registered on the editor's handle, or the v1 array of a v1 sheet.
 * Throws when the sheet cannot be written, so no import is lost in silence.
 */
export function importTarget({
  handle,
  explicit,
  doc,
  dsheetId,
}: {
  handle: object | null | undefined;
  explicit?: SheetBinding | null;
  doc: Y.Doc;
  dsheetId: string;
}): ImportTarget {
  const format = readFormatVersion(doc, dsheetId);
  // A binding passed in may have been captured before a store rebuild; the
  // one registered on the handle is then the live one.
  const passed = explicit?.destroyed ? null : explicit;
  const binding = passed ?? (handle ? bindings.get(handle)?.() : null);
  if (format > STORE_SUPPORTED_FORMAT || binding?.readOnly)
    throw new Error(IMPORT_REFUSED);
  if (binding) return { kind: 'store', binding };
  if (format > 1) throw new Error(IMPORT_REFUSED);
  return { kind: 'v1' };
}
