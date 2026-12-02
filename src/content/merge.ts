import { fromUint8Array } from 'js-base64';
import * as Y from 'yjs';
import { fingerprintFromDocument } from '../editor/utils/content-fingerprint';
import type { DsheetContent } from './decode';
import { decodeDsheet, isComplete } from './decode';

export type DsheetMerge =
  | {
      status: 'ok';
      /** Base64 full state. */
      content: string;
      stateVector: string;
      fingerprint: string;
    }
  | { status: 'invalid'; content: null; stateVector: null; fingerprint: null };

const invalid = (): DsheetMerge => ({
  status: 'invalid',
  content: null,
  stateVector: null,
  fingerprint: null,
});

/**
 * One body holding every update of one sheet, with the original Yjs structs, so
 * that peers which bootstrapped apart converge. It neither migrates nor
 * repairs. Any bad member fails the whole call, and so does a change whose base
 * is in none of the members: a partial merge could be published. Updates of
 * different sheets must not be passed together.
 */
export function mergeDsheetUpdates(updates: DsheetContent[]): DsheetMerge {
  if (updates.length === 0) return invalid();
  const merged = new Y.Doc();
  try {
    for (const update of updates) {
      // Each member is checked in a doc of its own: a failed apply can leave
      // part of the member behind.
      const member = decodeDsheet(update);
      if (!member) return invalid();
      Y.applyUpdate(merged, Y.encodeStateAsUpdate(member));
      member.destroy();
    }
    if (!isComplete(merged)) return invalid();
    return {
      status: 'ok',
      content: fromUint8Array(Y.encodeStateAsUpdate(merged)),
      stateVector: fromUint8Array(Y.encodeStateVector(merged)),
      fingerprint: fingerprintFromDocument(merged),
    };
  } finally {
    merged.destroy();
  }
}
