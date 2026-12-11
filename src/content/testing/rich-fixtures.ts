import * as Y from 'yjs';
import { migrateV1 } from '../../sheet-store/v1/migrate';
import { V1_ROOT, v1Doc } from '../../sheet-store/v1/testing-v1';

/**
 * One sheet that uses what the XLSX export writes, for comparing an export of
 * v1 bytes with an export of the same sheet migrated to v2.
 */
export const RICH_ROOT = V1_ROOT;

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const number = (v: number, m: string, fa = 'General') => ({
  v,
  m,
  ct: { fa, t: 'n' },
});

const SHEET = {
  id: 's1',
  name: 'Data',
  order: 0,
  row: 12,
  column: 5,
  cells: [
    [0, 0, number(1, '1')],
    [1, 0, { ...number(2, '2'), bl: 1, bg: '#ff0000' }],
    [2, 0, { ...number(3, '3'), f: '=A1+A2' }],
    // A formula whose result was never written back.
    [2, 1, { f: '=A1*10' }],
    [3, 1, { v: 'link', m: 'link' }],
    [5, 0, number(0.5, '50%', '0%')],
    [5, 1, { v: 46000, m: '2025-12-09', ct: { fa: 'yyyy-mm-dd', t: 'd' } }],
    [
      8,
      0,
      {
        ct: {
          fa: 'General',
          t: 'inlineStr',
          s: [{ v: 'bold ', bl: 1 }, { v: 'plain' }],
        },
      },
    ],
  ] as Array<[number, number, unknown]>,
  config: {
    merge: { '4_0': { r: 4, c: 0, rs: 1, cs: 2 } },
    columnlen: { 1: 200 },
    rowlen: { 2: 40 },
    borderInfo: [
      {
        rangeType: 'range',
        borderType: 'border-all',
        color: '#000000',
        style: '1',
        // Over cells with values: today's export drops a border on an empty cell.
        range: [{ row: [0, 1], column: [0, 0] }],
      },
    ],
  },
  hyperlink: {
    '3_1': { linkType: 'webpage', linkAddress: 'https://example.com' },
  },
  // Two cells share one definition, stored once and referred to by its index.
  dataVerification: {
    '6_0': 0,
    '6_1': 0,
    '7_0': {
      type: 'checkbox',
      value1: 'TRUE',
      value2: 'FALSE',
      checked: false,
    },
  },
  dataVerificationDefs: [
    { type: 'dropdown', value1: 'a,b', value2: '', checked: false },
  ],
  luckysheet_conditionformat_save: [
    {
      type: 'default',
      cellrange: [{ row: [0, 2], column: [0, 0] }],
      format: { textColor: '#9c0006', cellColor: '#ffc7ce' },
      conditionName: 'greaterThan',
      conditionRange: [],
      conditionValue: [1],
    },
  ],
  images: [
    { id: 'img1', src: PIXEL, left: 300, top: 40, width: 50, height: 50 },
  ],
};

const richDoc = () =>
  v1Doc([SHEET], {
    names: {
      n1: {
        id: 'n1',
        name: 'Total',
        sheetId: 's1',
        range: { row: [2, 2], column: [0, 0] },
      },
    },
  });

export const richV1 = () => Y.encodeStateAsUpdate(richDoc());

export function richMigrated(): Uint8Array {
  const doc = richDoc();
  migrateV1(doc, RICH_ROOT);
  return Y.encodeStateAsUpdate(doc);
}
