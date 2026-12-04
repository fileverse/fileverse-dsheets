import * as Y from 'yjs';
import throttle from 'lodash/throttle';
import { NON_USER_STORE_ORIGINS } from '../../sheet-store';

export { computeHasContent } from '../../content/has-content';

/**
 * Cheap change signal for hosts (Stabilize A1). Built from the live Y.Doc
 * without encoding it; full state stays available through
 * editorStateRef.getContentSnapshot().
 */
export type DSheetContentChange = {
  /** Same meaning as dsheets.new `isEmptySheet(...) === false`. */
  hasContent: boolean;
  /** A local user edit has happened since this editor mounted. */
  userEdited: boolean;
  /**
   * base64 state vector + ":" + deleted count. Changes on every change,
   * deletes included; compare with === only. null until y-indexeddb is
   * attached and synced.
   */
  fingerprint: string | null;
};

/** Default-workbook seed and legacy migration: content, but not a user edit. */
export const INIT_ORIGIN = 'init';
/** Idle celldata compaction: rewrites storage, not a user edit. */
export const COMPACTION_ORIGIN = 'compaction';

const NON_USER_ORIGINS: ReadonlySet<unknown> = new Set([
  'self',
  'remote',
  INIT_ORIGIN,
  COMPACTION_ORIGIN,
  'dsheet-package-ingress',
  ...NON_USER_STORE_ORIGINS,
]);

const changedDocument = (tr: Y.Transaction) => {
  if (tr.deleteSet.clients.size > 0) return true;
  for (const [client, clock] of tr.afterState) {
    if ((tr.beforeState.get(client) ?? 0) !== clock) return true;
  }
  return false;
};

export type UserEditTracker = {
  userEdited(): boolean;
  dispose(): void;
};

/**
 * Turns on at the first transaction that changes the document and whose
 * origin is not a known non-user origin or the IndexedDB provider.
 */
export function attachUserEditTracker(
  doc: Y.Doc,
  getIndexeddbOrigin: () => unknown,
): UserEditTracker {
  let edited = false;
  const onAfterTransaction = (tr: Y.Transaction) => {
    if (edited) return;
    if (NON_USER_ORIGINS.has(tr.origin)) return;
    const provider = getIndexeddbOrigin();
    if (provider != null && tr.origin === provider) return;
    if (!changedDocument(tr)) return;
    edited = true;
    doc.off('afterTransaction', onAfterTransaction);
  };
  doc.on('afterTransaction', onAfterTransaction);
  return {
    userEdited: () => edited,
    dispose: () => doc.off('afterTransaction', onAfterTransaction),
  };
}

export const CONTENT_CHANGE_WAIT_MS = 1000;

/**
 * At most one host call per second (trailing only); local and remote changes
 * share the throttle. The change is built when the call fires, never per edit.
 */
export function createContentChangeNotifier(
  getChange: () => DSheetContentChange,
  getHandler: () => ((change: DSheetContentChange) => void) | undefined,
  waitMs = CONTENT_CHANGE_WAIT_MS,
) {
  const fire = throttle(
    () => {
      const handler = getHandler();
      if (handler) handler(getChange());
    },
    waitMs,
    { leading: false, trailing: true },
  );
  return {
    notify: () => {
      fire();
    },
    flush: () => {
      fire.flush();
    },
    cancel: () => fire.cancel(),
  };
}
