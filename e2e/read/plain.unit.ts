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
