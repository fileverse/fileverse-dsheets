import { isValid, toUint8Array } from 'js-base64';
import * as Y from 'yjs';

/** A sheet body: a Yjs update as bytes or base64. Hosts unwrap their own envelopes first. */
export type DsheetContent = Uint8Array | string;

/** A private doc holding `content`, which the caller destroys; null when it is not a Yjs update. */
export function decodeDsheet(content: DsheetContent): Y.Doc | null {
  if (typeof content === 'string' && !isValid(content)) return null;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(
      doc,
      typeof content === 'string' ? toUint8Array(content) : content,
    );
    return doc;
  } catch {
    doc.destroy();
    return null;
  }
}

/**
 * False while `doc` holds changes that wait for others it never received. They
 * cannot be read, so the sheet could look empty or older than it is.
 */
export const isComplete = (doc: Y.Doc) =>
  !doc.store.pendingStructs && !doc.store.pendingDs;
