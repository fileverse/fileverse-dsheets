import * as Y from 'yjs';
import { migratedAxisId } from '../ids';
import {
  FORMAT_KEY,
  STORE_FORMAT,
  migratedByKey,
  tabPropKey,
  tabTypeName,
  workbookTypeName,
} from '../layout';
import { STORE_ORIGINS } from '../origins';
import { createSheetStore, readStoreFormat, type SheetStore } from '../store';
import type { TabMapName } from '../types';
import { watchV1Inbox, type InboxSkip } from './inbox';
import { readV1Workbook } from './read-v1';
import {
  anchorsToV2,
  migrationResolver,
  namesToV2,
  planTabs,
  sheetToV2,
  type V1TabRef,
} from './to-v2';

/** Meta keys the migration writes besides `format`. */
export const V1_STATE_KEY = 'v1StateVector';
export const V1_TABS_KEY = 'v1Tabs';

export type V1TabLink = { index: number; v1Id: string | null; tab: string };

const TAB_MAP_FIELDS: Array<[TabMapName, keyof ReturnType<typeof sheetToV2>]> =
  [
    ['cells', 'cells'],
    ['results', 'results'],
    ['format', 'format'],
    ['links', 'links'],
    ['rowProps', 'rowProps'],
    ['colProps', 'colProps'],
    ['ranges', 'ranges'],
    ['merges', 'merges'],
    ['dv', 'dv'],
    ['cf', 'cf'],
    ['entries', 'entries'],
    ['props', 'props'],
  ];

export const tabLinks = (refs: V1TabRef[]): V1TabLink[] =>
  refs.map((r) => ({
    index: r.index,
    v1Id:
      typeof r.v1Id === 'string' || typeof r.v1Id === 'number'
        ? String(r.v1Id)
        : null,
    tab: r.tab,
  }));

/**
 * Writes the v2 copy of a v1 sheet in one transaction and sets `meta.format`
 * to 2. Every key and value depends only on the v1 content, so two clients
 * migrating the same content write the same entries. When their content
 * differs, the inbox replays the cell edits the winning `meta.v1StateVector`
 * does not cover, but keys and rows only the losing migration wrote stay:
 * one that saw an old client's row insert leaves its extra rows. Last, it
 * records the clock range of its own writes, so the inbox can tell a cell
 * nothing has written since and clean-up can tell a migrated row. The v1
 * data is left in place.
 * Returns false when the sheet is not v1 or has no v1 sheets.
 */
export function migrateV1(doc: Y.Doc, root: string): boolean {
  if (readStoreFormat(doc, root) !== 1) return false;
  const workbook = readV1Workbook(doc, root);
  if (workbook.sheets.length === 0) return false;
  const refs = planTabs(workbook);
  const resolver = migrationResolver(refs);
  const bySheet = new Map(workbook.sheets.map((s) => [s.index, s]));
  const tabs = refs.map((ref) =>
    sheetToV2(bySheet.get(ref.index)!, ref, resolver),
  );
  const stateVector = [...Y.decodeStateVector(Y.encodeStateVector(doc))].sort(
    (a, b) => a[0] - b[0],
  );
  const wb = (name: string) =>
    doc.getMap<unknown>(workbookTypeName(root, name));
  const firstClock = Y.getState(doc.store, doc.clientID);

  doc.transact(() => {
    const meta = wb('meta');
    meta.set(FORMAT_KEY, STORE_FORMAT);
    meta.set(V1_STATE_KEY, stateVector);
    meta.set(V1_TABS_KEY, tabLinks(refs));
    const tabProps = wb('tabs');
    doc
      .getArray<string>(workbookTypeName(root, 'tabOrder'))
      .push(refs.map((r) => r.tab));
    for (const tab of tabs) {
      const id = tab.ref.tab;
      for (const [prop, value] of Object.entries(tab.tabProps))
        tabProps.set(tabPropKey(id, prop), value);
      doc
        .getArray<string>(tabTypeName(root, id, 'rows'))
        .push(
          Array.from({ length: tab.ref.rows }, (_, i) => migratedAxisId(i)),
        );
      doc
        .getArray<string>(tabTypeName(root, id, 'cols'))
        .push(
          Array.from({ length: tab.ref.cols }, (_, i) => migratedAxisId(i)),
        );
      for (const [mapName, field] of TAB_MAP_FIELDS) {
        const map = doc.getMap<unknown>(tabTypeName(root, id, mapName));
        for (const [key, value] of Object.entries(
          tab[field] as Record<string, unknown>,
        ))
          map.set(key, value);
      }
    }
    const names = wb('names');
    for (const [id, value] of Object.entries(namesToV2(workbook, refs)))
      names.set(id, value);
    const anchors = wb('commentAnchors');
    for (const [id, value] of Object.entries(anchorsToV2(workbook, refs)))
      anchors.set(id, value);
    meta.set(migratedByKey(doc.clientID), [
      firstClock,
      Y.getState(doc.store, doc.clientID),
    ]);
  }, STORE_ORIGINS.migration);
  return true;
}

/**
 * A read-only v2 view of a v1 sheet, for viewers, who must not write. It
 * migrates a private copy of the document and keeps the copy fed with the
 * live document's updates; v1 edits arriving later reach it through the inbox.
 */
export function openV1AsV2(
  doc: Y.Doc,
  root: string,
  options: { onInboxSkip?: (skip: InboxSkip) => void } = {},
): { store: SheetStore; dispose: () => void } {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  if (readStoreFormat(copy, root) === 1 && !migrateV1(copy, root)) {
    throw new Error('sheet-store: nothing to migrate');
  }
  const stopInbox = watchV1Inbox(copy, root, { onSkip: options.onInboxSkip });
  const forward = (update: Uint8Array) => Y.applyUpdate(copy, update, 'remote');
  doc.on('update', forward);
  const store = createSheetStore(copy, root, {
    getFingerprint: () => '',
    readOnly: true,
  });
  return {
    store,
    dispose: () => {
      doc.off('update', forward);
      stopInbox();
      store.destroy();
      copy.destroy();
    },
  };
}
