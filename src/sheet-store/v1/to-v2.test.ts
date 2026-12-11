import { describe, expect, it } from 'vitest';
import { readV1Workbook } from './read-v1';
import { v1Doc, V1_ROOT } from './testing-v1';
import {
  anchorsToV2,
  migrationResolver,
  namesToV2,
  planTabs,
  sheetToV2,
} from './to-v2';

const convert = (sheets: Array<Record<string, unknown>>, extra = {}) => {
  const wb = readV1Workbook(v1Doc(sheets, extra), V1_ROOT);
  const refs = planTabs(wb);
  const resolver = migrationResolver(refs);
  const bySheet = new Map(wb.sheets.map((s) => [s.index, s]));
  return {
    wb,
    refs,
    tabs: refs.map((r) => sheetToV2(bySheet.get(r.index)!, r, resolver)),
  };
};

describe('v1 to v2', () => {
  it('orders tabs by v1 order and remaps a repeated or invalid tab ID', () => {
    const { refs } = convert([
      { id: 'B', name: 'Second', order: 1 },
      { id: 'A', name: 'First', order: 0 },
      { id: 'A', name: 'Copy', order: 2 },
      { id: 'x/y', name: 'Bad', order: 3 },
    ]);
    expect(refs.map((r) => [r.tab, r.name])).toEqual([
      ['A', 'First'],
      ['B', 'Second'],
      ['mt2', 'Copy'],
      ['mt3', 'Bad'],
    ]);
  });

  it('sizes the grid as the v1 grid builder does, grown to cover positional data', () => {
    const { refs } = convert([
      {
        id: 'A',
        name: 'A',
        row: 10,
        column: 4,
        cells: [[2, 1, { v: 1 }]],
        config: { rowlen: { 30: 40 } },
      },
    ]);
    expect([refs[0].rows, refs[0].cols]).toEqual([31, 4]);
  });

  it('splits a cell into content, result and per-cell style, and drops derived fields', () => {
    const { tabs } = convert([
      {
        id: 'A',
        name: 'A',
        cells: [
          [
            0,
            0,
            {
              v: 3,
              m: '3',
              f: '=B1+1',
              ct: { fa: 'General', t: 'n' },
              bl: 1,
              mc: { r: 0, c: 0, rs: 1, cs: 2 },
              ps: { value: 'x' },
            },
          ],
          [0, 1, { mc: { r: 0, c: 0 }, fs: 22 }],
          [
            1,
            0,
            { v: 'plain', m: 'plain', qp: 1, hl: { r: 1, c: 0, id: 'A' } },
          ],
        ],
      },
    ]);
    const t = tabs[0];
    expect(t.cells['m_0:m_0']).toEqual({
      ct: { fa: 'General', t: 'n' },
      fx: { s: ['=', 0, '+1'], refs: [{ t: 'cell', r: 'm_0', c: 'm_1' }] },
    });
    expect(t.results['m_0:m_0']).toEqual({ v: 3, m: '3' });
    expect(t.format).toEqual({ 'm_0:m_0:bl': 1, 'm_0:m_1:fs': 22 });
    expect(t.cells['m_0:m_1']).toBeUndefined();
    expect(t.cells['m_1:m_0']).toEqual({ v: 'plain', m: 'plain', qp: 1 });
  });

  it('keeps a formula the converter refuses as A1 text', () => {
    const { tabs } = convert([
      { id: 'A', name: 'A', cells: [[0, 0, { v: 0, f: '=Missing!A1' }]] },
    ]);
    expect(tabs[0].cells['m_0:m_0']).toEqual({ f: '=Missing!A1' });
  });

  it('gives a content cell inside a format range the style v1 shows, as its own keys', () => {
    const { tabs } = convert([
      {
        id: 'A',
        name: 'A',
        cells: [[1, 1, { v: 'x', bg: 'blue', ct: { fa: 'General' } }]],
        config: {
          cellFormatRanges: [
            { row: [0, 3], column: [0, 3], bg: 'red', bl: 1, ct: { t: 'n' } },
          ],
        },
      },
    ]);
    expect(tabs[0].format).toEqual({ 'm_1:m_1:bg': 'red', 'm_1:m_1:bl': 1 });
    expect(tabs[0].cells['m_1:m_1']).toEqual({
      v: 'x',
      ct: { fa: 'General', t: 'n' },
    });
    expect(tabs[0].ranges.v1f0).toEqual({
      range: { kind: 'cells', r1: 'm_0', r2: 'm_3', c1: 'm_0', c2: 'm_3' },
      kind: 'format',
      props: { bl: 1, bg: 'red', ct: { t: 'n' } },
      seq: 1,
    });
  });

  it('maps merges, borders, row and column props, links, validation and conditional formats to IDs', () => {
    const { tabs } = convert([
      {
        id: 'A',
        name: 'A',
        config: {
          merge: { '0_0': { r: 0, c: 0, rs: 2, cs: 3 } },
          borderInfo: [
            {
              rangeType: 'cell',
              value: {
                row_index: 4,
                col_index: 1,
                l: { style: 1, color: 'red' },
              },
            },
            {
              rangeType: 'range',
              borderType: 'border-all',
              color: '#000',
              style: 1,
              range: [{ row: [1, 2], column: [0, 0], left: 5 }],
            },
          ],
          rowlen: { 2: 40 },
          colhidden: { 1: 0 },
        },
        hyperlink: { '3_0': { linkType: 'webpage', linkAddress: 'https://x' } },
        dataVerification: {
          '0_5': { type: 'dropdown', value1: 'a,b', rangeTxt: 'F1' },
          '1_5': { type: 'dropdown', value1: 'a,b', rangeTxt: 'F2' },
          '0_6': { type: 'dropdown', value1: 'a,b', rangeTxt: 'G1' },
          '1_6': { type: 'dropdown', value1: 'a,b', rangeTxt: 'G2' },
          '4_5': { type: 'checkbox', checked: false },
        },
        luckysheet_conditionformat_save: [
          {
            type: 'default',
            cellrange: [{ row: [0, 9], column: [2, 2], top: 0 }],
            format: { cellColor: 'red' },
            conditionName: 'greaterThan',
            conditionRange: [],
            conditionValue: ['5'],
          },
        ],
      },
    ]);
    const t = tabs[0];
    expect(t.merges).toEqual({
      v1m0x0: {
        range: { kind: 'cells', r1: 'm_0', r2: 'm_1', c1: 'm_0', c2: 'm_2' },
      },
    });
    expect(t.ranges.v1b0).toEqual({
      range: { kind: 'cells', r1: 'm_4', r2: 'm_4', c1: 'm_1', c2: 'm_1' },
      kind: 'border',
      props: { rangeType: 'cell', l: { style: 1, color: 'red' } },
      seq: 1,
    });
    expect(t.ranges.v1b1x0).toEqual({
      range: { kind: 'cells', r1: 'm_1', r2: 'm_2', c1: 'm_0', c2: 'm_0' },
      kind: 'border',
      props: {
        rangeType: 'range',
        borderType: 'border-all',
        color: '#000',
        style: 1,
      },
      seq: 2,
    });
    expect(t.rowProps).toEqual({ 'm_2:len': 40 });
    expect(t.colProps).toEqual({ 'm_1:hidden': 0 });
    expect(t.links).toEqual({
      'm_3:m_0': { linkType: 'webpage', linkAddress: 'https://x' },
    });
    expect(t.dv).toEqual({
      v1dv1: {
        ranges: [{ kind: 'cells', r1: 'm_0', r2: 'm_1', c1: 'm_5', c2: 'm_6' }],
        rule: { type: 'dropdown', value1: 'a,b' },
        seq: 1,
      },
      v1dv2: {
        ranges: [{ kind: 'cells', r1: 'm_4', r2: 'm_4', c1: 'm_5', c2: 'm_5' }],
        rule: { type: 'checkbox', checked: false },
        seq: 2,
      },
    });
    expect(t.cf.v1cf0).toEqual({
      ranges: [{ kind: 'cells', r1: 'm_0', r2: 'm_9', c1: 'm_2', c2: 'm_2' }],
      rule: {
        type: 'default',
        format: { cellColor: 'red' },
        conditionName: 'greaterThan',
        conditionValue: ['5'],
      },
      seq: 1,
    });
  });

  it('maps filters, frozen panes, images and data blocks', () => {
    const { tabs } = convert([
      {
        id: 'A',
        name: 'A',
        frozen: { type: 'row', range: { row_focus: 0, column_focus: 0 } },
        filter_select: { row: [0, 9], column: [1, 3], left: 3 },
        filter: {
          '1': {
            caljs: {},
            rowhidden: { 4: 0, 2: 0 },
            optionstate: true,
            str: 1,
            edr: 9,
            cindex: 2,
            stc: 1,
            edc: 3,
          },
        },
        images: [
          { id: 'img1', src: 'data:', left: 10, top: 20, width: 5, height: 5 },
        ],
        dataBlockCalcFunction: {
          '8_0': {
            formulaName: 'EOA',
            row: 8,
            column: 0,
            rowRefrenced: [2, 3],
            columnRefrenced: [1, 1],
          },
        },
      },
    ]);
    const t = tabs[0];
    expect(t.tabProps.frozen).toEqual({
      type: 'row',
      range: { row_focus: 0, column_focus: 0 },
    });
    expect(t.props.filterRange).toEqual({
      kind: 'cells',
      r1: 'm_0',
      r2: 'm_9',
      c1: 'm_1',
      c2: 'm_3',
    });
    expect(t.props.filter).toEqual({
      m_2: { caljs: {}, optionstate: true, hiddenRows: ['m_2', 'm_4'] },
    });
    expect(t.entries.v1img0).toEqual({
      id: 'img1',
      src: 'data:',
      left: 10,
      top: 20,
      width: 5,
      height: 5,
      kind: 'image',
    });
    expect(t.entries.v1db8x0).toEqual({
      formulaName: 'EOA',
      kind: 'dataBlock',
      row: 'm_8',
      col: 'm_0',
      referenced: [
        { row: 'm_2', col: 'm_1' },
        { row: 'm_3', col: 'm_1' },
      ],
    });
  });

  it('maps comment anchors and defined names to tab and row IDs', () => {
    const { wb, refs } = convert([{ id: 'S1', name: 'One', order: 0 }], {
      anchors: { c1: 'S1_2_3', c2: 'WITHOUT_CELL_c2', c3: '0_1_1' },
      names: {
        dn_1: {
          id: 'dn_1',
          name: 'Rate',
          sheetId: 'S1',
          range: { row: [0, 4], column: [1, 1] },
          scope: 'workbook',
        },
      },
    });
    expect(anchorsToV2(wb, refs)).toEqual({
      c1: { tab: 'S1', row: 'm_2', col: 'm_3' },
      c2: { detached: true },
      c3: { tab: 'S1', row: 'm_1', col: 'm_1' },
    });
    expect(namesToV2(wb, refs)).toEqual({
      dn_1: {
        name: 'Rate',
        ref: {
          t: 'range',
          tab: 'S1',
          r1: 'm_0',
          c1: 'm_1',
          r2: 'm_4',
          c2: 'm_1',
        },
        scope: 'workbook',
      },
    });
  });

  it('keys defined names whose v1 ID is not a valid ID the same whatever order they were read in', () => {
    const name = (n: string) => ({
      name: n,
      sheetId: 'S1',
      range: { row: [0, 0], column: [0, 0] },
    });
    const keys = (names: Record<string, Record<string, unknown>>) => {
      const { wb, refs } = convert([{ id: 'S1', name: 'One', order: 0 }], {
        names,
      });
      return Object.entries(namesToV2(wb, refs)).map(
        ([key, value]) => `${key}=${(value as { name: string }).name}`,
      );
    };
    const forward = keys({ 'a:1': name('First'), 'b:2': name('Second') });
    const backward = keys({ 'b:2': name('Second'), 'a:1': name('First') });
    expect(new Set(forward)).toEqual(new Set(backward));
  });
});

describe('v1 to v2: a sheet with no row or column count', () => {
  it('gets the default grid, not one cell', () => {
    const { refs } = convert([{ id: 'A', name: 'A' }]);
    expect([refs[0].rows, refs[0].cols]).toEqual([84, 60]);
  });

  it('grows past the default to hold its content', () => {
    const { refs } = convert([
      { id: 'A', name: 'A', cells: [[100, 70, { v: 1 }]] },
    ]);
    expect([refs[0].rows, refs[0].cols]).toEqual([101, 71]);
  });

  it('stores a whole-column or whole-row rule as such, without growing the grid', () => {
    const { refs, tabs } = convert([
      {
        id: 'A',
        name: 'A',
        row: 10,
        column: 4,
        luckysheet_conditionformat_save: [
          {
            type: 'default',
            cellrange: [{ row: [0, 1048575], column: [1, 2] }],
            conditionRange: [{ row: [0, 1048575], column: [3, 3] }],
          },
          {
            type: 'default',
            cellrange: [{ row: [2, 3], column: [0, 16383] }],
          },
          {
            type: 'default',
            cellrange: [{ row: [0, 1048575], column: [0, 16383] }],
          },
        ],
      },
    ]);
    expect([refs[0].rows, refs[0].cols]).toEqual([10, 4]);
    const [a, b, c] = ['v1cf0', 'v1cf1', 'v1cf2'].map((id) => tabs[0].cf[id]);
    expect(a.ranges).toEqual([{ kind: 'cols', c1: 'm_1', c2: 'm_2' }]);
    expect((a.rule as { conditionRange: unknown }).conditionRange).toEqual([
      { kind: 'cols', c1: 'm_3', c2: 'm_3' },
    ]);
    expect(b.ranges).toEqual([{ kind: 'rows', r1: 'm_2', r2: 'm_3' }]);
    expect(c.ranges).toEqual([{ kind: 'all' }]);
  });

  it('cuts a rule that runs to the end of an XLSX sheet at the last row or column', () => {
    const { refs, tabs } = convert([
      {
        id: 'A',
        name: 'A',
        row: 10,
        column: 4,
        luckysheet_conditionformat_save: [
          {
            type: 'default',
            cellrange: [{ row: [1, 1048575], column: [0, 0] }],
          },
          {
            type: 'default',
            cellrange: [{ row: [0, 0], column: [2, 16383] }],
          },
          {
            type: 'default',
            cellrange: [{ row: [20, 1048575], column: [0, 0] }],
          },
        ],
      },
    ]);
    // The grid still reaches the first row of a rule that starts past it.
    expect([refs[0].rows, refs[0].cols]).toEqual([21, 4]);
    const [a, b, c] = ['v1cf0', 'v1cf1', 'v1cf2'].map(
      (id) => tabs[0].cf[id].ranges,
    );
    const cells = (r1: number, r2: number, c1: number, c2: number) => [
      {
        kind: 'cells',
        r1: `m_${r1}`,
        r2: `m_${r2}`,
        c1: `m_${c1}`,
        c2: `m_${c2}`,
      },
    ];
    expect(a).toEqual(cells(1, 20, 0, 0));
    expect(b).toEqual(cells(0, 0, 2, 3));
    expect(c).toEqual(cells(20, 20, 0, 0));
  });
});
