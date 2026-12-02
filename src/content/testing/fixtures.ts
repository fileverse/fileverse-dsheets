import * as Y from 'yjs';
import { createSheetStore, initSheet } from '../../sheet-store/store';
import { migrateV1 } from '../../sheet-store/v1/migrate';
import { V1_ROOT, v1Doc } from '../../sheet-store/v1/testing-v1';
import {
  v1CommentAnchorsName,
  v1DefinedNamesName,
} from '../../sheet-store/v1/read-v1';

export { V1_ROOT };

const ANCHORS = { c1: 's1_0_0' };
const NAMES = {
  n1: {
    id: 'n1',
    name: 'Total',
    sheetId: 's1',
    range: { row: [0, 0], column: [0, 0] },
  },
};

const bytes = (doc: Y.Doc) => Y.encodeStateAsUpdate(doc);

export const emptyDocBytes = () => bytes(new Y.Doc());

export const freshV1 = () => bytes(v1Doc([{ id: 's1', name: 'Sheet1' }]));

const filledV1Doc = () =>
  v1Doc([{ id: 's1', name: 'Sheet1', cells: [[0, 0, { v: 1, m: '1' }]] }], {
    anchors: ANCHORS,
    names: NAMES,
  });

export const filledV1 = () => bytes(filledV1Doc());

export function v2Doc(root = V1_ROOT, filled = false): Y.Doc {
  const doc = new Y.Doc();
  initSheet(doc, root, [
    { id: 'T', name: 'Sheet1', rows: ['r0', 'r1'], cols: ['c0', 'c1'] },
  ]);
  if (filled) {
    const store = createSheetStore(doc, root, { getFingerprint: () => '' });
    store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: 'r0', col: 'c0', content: { v: 1, m: '1' } }],
      },
    ]);
    store.destroy();
  }
  return doc;
}

export const freshV2 = () => bytes(v2Doc());

export const filledV2 = () => bytes(v2Doc(V1_ROOT, true));

export function migrated(): Uint8Array {
  const doc = filledV1Doc();
  migrateV1(doc, V1_ROOT);
  return bytes(doc);
}

export function format3(): Uint8Array {
  const doc = v2Doc(V1_ROOT, true);
  doc.getMap(`${V1_ROOT}/meta`).set('format', 3);
  return bytes(doc);
}

/** Comment anchors and defined names, and no sheet. */
export function mapsOnly(): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap(v1CommentAnchorsName(V1_ROOT)).set('c1', ANCHORS.c1);
  doc.getMap(v1DefinedNamesName(V1_ROOT)).set('n1', NAMES.n1);
  return bytes(doc);
}

/** Every top-level type of the bytes as JSON, each read by the shape it was stored in. */
export function jsonOf(update: Uint8Array): Record<string, unknown> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  const json: Record<string, unknown> = {};
  for (const [name, type] of [...doc.share]) {
    const isMap = type._map.size > 0 && type._start === null;
    json[name] = (isMap ? doc.getMap(name) : doc.getArray(name)).toJSON();
  }
  doc.destroy();
  return json;
}

/**
 * Updates that miss their base, and the base: one adds entries, one only
 * deletes. Neither can be read until the base is applied.
 */
export function withoutBase() {
  const doc = new Y.Doc();
  const cells = doc.getArray(V1_ROOT);
  cells.push([1]);
  const base = Y.encodeStateAsUpdate(doc);
  let seen = Y.encodeStateVector(doc);
  cells.push([2]);
  const adds = Y.encodeStateAsUpdate(doc, seen);
  const full = Y.encodeStateAsUpdate(doc);
  seen = Y.encodeStateVector(doc);
  const updates: Uint8Array[] = [];
  doc.on('update', (update: Uint8Array) => updates.push(update));
  cells.delete(0, 1);
  doc.destroy();
  return { base, adds, deletes: updates[0], full };
}
