import { test, expect } from '@playwright/test';
import { snapshotOf } from './normalize';
import type { RawSheet } from './types';

const sheet = (over: Partial<RawSheet>): RawSheet => ({
  name: 'Sheet1',
  order: 0,
  hide: 0,
  data: null,
  celldata: null,
  config: {},
  frozen: null,
  ...over,
});

test('cell style reads as text values with defaults left out, and a styled empty cell is kept', () => {
  const snap = snapshotOf([
    sheet({
      data: [
        [
          { v: 1, m: '1', bl: 1, fc: '#ff0000', ct: { fa: 'General', t: 'n' } },
          { bg: '#00ff00' },
          { v: 2, m: '2', bl: '1' },
        ],
      ],
    }),
  ]);
  expect(snap.tabs[0].cells.A1).toEqual({
    text: '1',
    formula: null,
    value: 1,
    align: 'right',
    style: '{"bl":"1","fc":"#ff0000"}',
  });
  expect(snap.tabs[0].cells.B1).toEqual({
    text: null,
    formula: null,
    value: null,
    style: '{"bg":"#00ff00"}',
  });
  expect(snap.tabs[0].cells.C1.style).toBe('{"bl":"1"}');
});

test('rules, borders and format ranges read with cell names and without ids or pixel positions', () => {
  const snap = snapshotOf([
    sheet({
      config: {
        borderInfo: [
          {
            rangeType: 'range',
            borderType: 'border-all',
            style: 1,
            color: '#000',
            range: [
              {
                row: [0, 1],
                column: [0, 2],
                left: 0,
                top: 0,
                width: 10,
                height: 10,
              },
            ],
          },
          {
            rangeType: 'cell',
            value: {
              row_index: 3,
              col_index: 1,
              l: { style: 1, color: '#000' },
            },
          },
        ],
        cellFormatRanges: [{ row: [0, 4], column: [1, 1], tb: '2' }],
      },
      luckysheet_conditionformat_save: [
        {
          type: 'default',
          cellrange: [{ row: [1, 3], column: [0, 0], row_focus: 1, left: 5 }],
          format: { textColor: '#f00' },
          conditionName: 'greaterThan',
          conditionValue: ['5'],
          id: 'rule-1',
        },
      ],
    }),
  ]);
  const tab = snap.tabs[0];
  expect(tab.borders).toEqual([
    '{"borderType":"border-all","color":"#000","range":["A1:C2"],"rangeType":"range","style":1}',
    '{"rangeType":"cell","value":{"cell":"B4","l":{"color":"#000","style":1}}}',
  ]);
  expect(tab.formatRanges).toEqual(['{"range":"B1:B5","tb":"2"}']);
  expect(tab.rules).toEqual([
    '{"cellrange":["A2:A4"],"conditionName":"greaterThan","conditionValue":["5"],"format":{"textColor":"#f00"},"type":"default"}',
  ]);
});

test('dropdowns, links and the filter read by cell name, with shared dropdown entries resolved', () => {
  const snap = snapshotOf([
    sheet({
      dataVerification: { '0_0': 0, '2_1': { type: 'checkbox' } },
      dataVerificationDefs: [{ type: 'dropdown', value1: 'a,b' }],
      hyperlink: {
        '1_1': { linkType: 'webpage', linkAddress: 'https://example.com' },
      },
      filter_select: { row: [0, 9], column: [0, 2] },
    }),
  ]);
  const tab = snap.tabs[0];
  expect(tab.validations).toEqual({
    A1: '{"type":"dropdown","value1":"a,b"}',
    B3: '{"type":"checkbox"}',
  });
  expect(tab.hyperlinks).toEqual({
    B2: '{"linkAddress":"https://example.com","linkType":"webpage"}',
  });
  expect(tab.filter).toBe('{"columns":{},"range":"A1:C10"}');
});

const dropdownFromDialog = {
  type: 'dropdown',
  type2: '',
  rangeTxt: 'A1:A5',
  value1: 'a,b',
  value2: '',
  validity: '',
  remote: false,
  prohibitInput: false,
  hintShow: false,
  hintValue: '',
  checked: false,
};

test('a dropdown reads the same whether the engine kept its dialog fields or the store dropped them, and a checkbox keeps its state', () => {
  const stored: Record<string, unknown> = { ...dropdownFromDialog };
  delete stored.rangeTxt;
  delete stored.checked;
  const v1 = snapshotOf([
    sheet({
      dataVerification: {
        '0_0': dropdownFromDialog,
        '0_1': { type: 'checkbox', value1: 'y', value2: 'n', checked: true },
      },
    }),
  ]).tabs[0];
  const store = snapshotOf([
    sheet({
      dataVerification: {
        '0_0': stored,
        '0_1': { type: 'checkbox', value1: 'y', value2: 'n', checked: false },
      },
    }),
  ]).tabs[0];
  expect(store.validations!.A1).toBe(v1.validations!.A1);
  expect(store.validations!.B1).not.toBe(v1.validations!.B1);
});

test('a literal-condition rule reads the same with an empty condition range or none', () => {
  const rule = {
    type: 'default',
    cellrange: [{ row: [1, 3], column: [0, 0] }],
    format: { textColor: '#000000', cellColor: '#ff0000' },
    conditionName: 'greaterThan',
    conditionRange: [],
    conditionValue: ['5'],
  };
  const stored: Record<string, unknown> = { ...rule };
  delete stored.conditionRange;
  const v1 = snapshotOf([sheet({ luckysheet_conditionformat_save: [rule] })]);
  const store = snapshotOf([
    sheet({ luckysheet_conditionformat_save: [stored] }),
  ]);
  expect(store.tabs[0].rules).toEqual(v1.tabs[0].rules);
});

test('borders and format ranges compare as sets, with a border over several selections read once per selection', () => {
  const v1 = snapshotOf([
    sheet({
      config: {
        borderInfo: [
          {
            rangeType: 'range',
            borderType: 'border-all',
            style: 1,
            color: '#000',
            range: [
              { row: [0, 1], column: [0, 0] },
              { row: [3, 4], column: [2, 2] },
            ],
          },
        ],
        cellFormatRanges: [
          { row: [0, 9], column: [0, 0], bl: 1 },
          { row: [0, 4], column: [0, 0], it: 1 },
        ],
      },
    }),
  ]);
  const store = snapshotOf([
    sheet({
      config: {
        borderInfo: [
          {
            rangeType: 'range',
            borderType: 'border-all',
            style: 1,
            color: '#000',
            range: [{ row: [3, 4], column: [2, 2] }],
          },
          {
            rangeType: 'range',
            borderType: 'border-all',
            style: 1,
            color: '#000',
            range: [{ row: [0, 1], column: [0, 0] }],
          },
        ],
        cellFormatRanges: [
          { row: [0, 4], column: [0, 0], it: 1 },
          { row: [0, 9], column: [0, 0], bl: 1 },
        ],
      },
    }),
  ]);
  expect(store.tabs[0].borders).toEqual(v1.tabs[0].borders);
  expect(store.tabs[0].formatRanges).toEqual(v1.tabs[0].formatRanges);
  expect(v1.tabs[0].borders).toHaveLength(2);
});

test('a cell with a comment marker reads it in its style, in both modes alike', () => {
  const snap = snapshotOf([
    sheet({
      data: [[{ v: 1, m: '1', ps: { value: '' } }, { ps: { isShow: false } }]],
    }),
  ]);
  expect(snap.tabs[0].cells.A1.style).toBe('{"ps":"comment"}');
  expect(snap.tabs[0].cells.B1).toEqual({
    text: null,
    formula: null,
    value: null,
    style: '{"ps":"comment"}',
  });
});

test('a format range holding only the defaults a typed cell gets reads as no format range', () => {
  const left = snapshotOf([
    sheet({
      config: {
        cellFormatRanges: [
          {
            row: [0, 1],
            column: [0, 0],
            ct: { fa: 'General', t: 'g' },
            tb: '1',
          },
          {
            row: [2, 2],
            column: [0, 0],
            ct: { fa: 'General', t: 'g' },
            tb: '1',
            bl: 1,
          },
        ],
      },
    }),
  ]);
  const right = snapshotOf([
    sheet({
      config: { cellFormatRanges: [{ row: [2, 2], column: [0, 0], bl: 1 }] },
    }),
  ]);
  expect(left.tabs[0].formatRanges).toEqual(right.tabs[0].formatRanges);
  expect(left.tabs[0].formatRanges).toEqual(['{"bl":1,"range":"A3"}']);
});

test('a border reads the same with or without the selection drag position the engine adds', () => {
  const border = (range: Record<string, unknown>) =>
    snapshotOf([
      sheet({
        config: {
          borderInfo: [
            {
              rangeType: 'range',
              borderType: 'border-all',
              style: '1',
              color: '#000000',
              range: [range],
            },
          ],
        },
      }),
    ]).tabs[0].borders;
  expect(
    border({ row: [0, 2], column: [2, 3], moveXY: { x: 0, y: 2 } }),
  ).toEqual(border({ row: [0, 2], column: [2, 3] }));
});

test('a link reads from the sheet link map only, not from a marker on the cell', () => {
  const withMarker = snapshotOf([
    sheet({ data: [[{ v: 'site', m: 'site', fs: 10, hl: { r: 0, c: 0 } }]] }),
  ]);
  const without = snapshotOf([
    sheet({ data: [[{ v: 'site', m: 'site', fs: 10 }]] }),
  ]);
  expect(withMarker.tabs[0].cells.A1).toEqual(without.tabs[0].cells.A1);
});
