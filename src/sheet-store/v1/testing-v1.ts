import * as Y from 'yjs';
import { v1CommentAnchorsName, v1DefinedNamesName } from './read-v1';

type Plain = Record<string, unknown>;

export const V1_ROOT = 'sheet1';

const MAP_KEYS = new Set([
  'celldata',
  'calcChain',
  'config',
  'dataVerification',
  'hyperlink',
  'filter',
  'filter_select',
  'dataBlockCalcFunction',
  'liveQueryList',
]);

/**
 * A v1 sheet as today's writers store it: a Y.Map per sheet, `celldata` a Y.Map
 * keyed `r_c` of `{ r, c, v }`, config and the per-feature maps as Y.Maps of
 * plain values, conditional formats a Y.Array.
 */
export function v1SheetMap(
  sheet: Plain & { cells?: Array<[number, number, unknown]> },
): Y.Map<unknown> {
  const map = new Y.Map<unknown>();
  const { cells, ...rest } = sheet;
  const celldata = new Y.Map<unknown>();
  for (const [r, c, v] of cells ?? []) celldata.set(`${r}_${c}`, { r, c, v });
  map.set('celldata', celldata);
  for (const [key, value] of Object.entries(rest)) {
    if (
      MAP_KEYS.has(key) &&
      value &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      const inner = new Y.Map<unknown>();
      for (const [k, v] of Object.entries(value)) inner.set(k, v);
      map.set(key, inner);
    } else if (
      key === 'luckysheet_conditionformat_save' &&
      Array.isArray(value)
    ) {
      const inner = new Y.Array<unknown>();
      inner.push(value);
      map.set(key, inner);
    } else {
      map.set(key, value);
    }
  }
  return map;
}

export function v1Doc(
  sheets: Array<Plain | Y.Map<unknown>>,
  extra: {
    anchors?: Record<string, string>;
    names?: Record<string, Plain>;
  } = {},
  clientID = 100,
): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  doc.transact(() => {
    doc
      .getArray<unknown>(V1_ROOT)
      .push(sheets.map((s) => (s instanceof Y.Map ? s : v1SheetMap(s))));
    for (const [k, v] of Object.entries(extra.anchors ?? {}))
      doc.getMap(v1CommentAnchorsName(V1_ROOT)).set(k, v);
    for (const [k, v] of Object.entries(extra.names ?? {}))
      doc.getMap(v1DefinedNamesName(V1_ROOT)).set(k, v);
  });
  return doc;
}

export function cloneDoc(doc: Y.Doc, clientID: number): Y.Doc {
  const copy = new Y.Doc();
  copy.clientID = clientID;
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc), 'remote');
  return copy;
}

/**
 * Writes v1 cells, and sheet fields such as the `row` count an insert sets,
 * the way an old client does, in one transaction.
 */
export function writeV1Cells(
  doc: Y.Doc,
  sheetIndex: number,
  cells: Array<[number, number, unknown | undefined]>,
  fields: Plain = {},
) {
  const sheet = doc.getArray<Y.Map<unknown>>(V1_ROOT).get(sheetIndex);
  const celldata = sheet.get('celldata') as Y.Map<unknown>;
  doc.transact(() => {
    for (const [r, c, v] of cells) {
      if (v === undefined) celldata.delete(`${r}_${c}`);
      else celldata.set(`${r}_${c}`, { r, c, v });
    }
    for (const [key, value] of Object.entries(fields)) sheet.set(key, value);
  });
}
