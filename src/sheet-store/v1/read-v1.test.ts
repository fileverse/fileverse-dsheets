import { describe, expect, it } from 'vitest';
import { readV1Workbook } from './read-v1';
import { v1Doc, V1_ROOT } from './testing-v1';

describe('v1 reader', () => {
  it('reads Y.Map sheets and legacy plain sheets, and expands interned validation', () => {
    const doc = v1Doc([
      {
        id: 'S1',
        name: 'One',
        order: 0,
        cells: [[0, 0, { v: 1, m: '1' }]],
        dataVerification: {
          '1_1': 0,
          '2_1': { type: 'checkbox', checked: true },
        },
        dataVerificationDefs: [{ type: 'dropdown', value1: 'a,b' }],
      },
    ]);
    doc.getArray(V1_ROOT).push([
      {
        id: 'S2',
        name: 'Two',
        order: 1,
        celldata: [{ r: 3, c: 1, v: { v: 'x' } }],
        config: { merge: {} },
      },
    ]);
    const wb = readV1Workbook(doc, V1_ROOT);
    expect(wb.sheets.map((s) => s.raw.id)).toEqual(['S1', 'S2']);
    expect(wb.sheets[0].cells).toEqual([{ r: 0, c: 0, v: { v: 1, m: '1' } }]);
    expect(wb.sheets[0].dataVerification).toEqual({
      '1_1': { type: 'dropdown', value1: 'a,b' },
      '2_1': { type: 'checkbox', checked: true },
    });
    expect(wb.sheets[1].cells).toEqual([{ r: 3, c: 1, v: { v: 'x' } }]);
    expect(wb.sheets[1].config).toEqual({ merge: {} });
  });

  it('reads comment anchors and defined names from their sibling maps', () => {
    const doc = v1Doc([{ id: 'S1', name: 'One' }], {
      anchors: { c1: 'S1_2_3', empty: '' },
      names: {
        dn_1: {
          id: 'dn_1',
          name: 'Rate',
          sheetId: 'S1',
          range: { row: [0, 0], column: [1, 1] },
        },
      },
    });
    const wb = readV1Workbook(doc, V1_ROOT);
    expect(wb.commentAnchors).toEqual({ c1: 'S1_2_3' });
    expect(Object.keys(wb.definedNames)).toEqual(['dn_1']);
  });
});
