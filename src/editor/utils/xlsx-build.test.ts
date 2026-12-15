// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as Y from 'yjs';
import { describe, expect, it, vi } from 'vitest';
import { readDsheetSheets } from '../../content-read';
import { RICH_ROOT, richV1 } from '../../content/testing/rich-fixtures';
import { V1_ROOT, filledV1, v2Doc } from '../../content/testing/fixtures';
import { dumpXlsx } from './testing/xlsx-dump';
import { exportToXLSXBytes } from './xlsx-export-impl';

vi.mock('@fileverse/ui', () => ({ toast: vi.fn() }));

const load = (update: Uint8Array) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  return doc;
};

/** The workbook ref the exporter reads, over plain sheets. */
const workbookRef = (sheets: unknown[], context: object = {}) => ({
  current: {
    getAllSheets: () => sheets,
    getWorkbookContext: () => ({ luckysheetfile: sheets, ...context }),
  } as any,
});

async function exported(doc: Y.Doc, root: string, context?: object) {
  const read = await readDsheetSheets(richV1(), RICH_ROOT);
  if (!read.ok) throw new Error(read.reason);
  return dumpXlsx(
    await exportToXLSXBytes(
      workbookRef(read.sheets, context),
      { current: doc },
      root,
    ),
  );
}

describe('the XLSX builder', () => {
  it('writes the same workbook for the rich sheet', async () => {
    const read = await readDsheetSheets(richV1(), RICH_ROOT);
    if (!read.ok) throw new Error(read.reason);
    const out = await exported(load(richV1()), RICH_ROOT, {
      definedNames: read.definedNames,
    });
    // The fixture must really put these into the file, or comparing proves little.
    const [sheet] = out.sheets;
    expect(sheet.images).toHaveLength(1);
    expect(sheet.conditionalFormats).toHaveLength(1);
    expect(Object.keys(sheet.validations)).toEqual(['A7', 'B7', 'A8']);
    expect(sheet.cells.A1.border).toBeDefined();
    expect(sheet.cells.A9.value.richText).toHaveLength(2);
    expect(out).toMatchSnapshot();
  });

  it('writes number formats of cells held only in data, as a mounted tab holds them', async () => {
    const number = (v: number, fa: string, t = 'n') => ({
      v,
      m: String(v),
      ct: { fa, t },
    });
    const sheet = {
      id: 's1',
      name: 'Sheet1',
      row: 3,
      column: 3,
      data: [
        [number(0.25, '0%'), number(14.5, '#,##0.00'), number(3, 'General')],
        [
          { ...number(29, '0.00%'), f: '=14.5*2' },
          { ...number(0.5, '0.00%'), bl: 1 },
          number(45662, 'yyyy-mm-dd', 'd'),
        ],
        [null, null, null],
      ],
    };
    const out = await dumpXlsx(
      await exportToXLSXBytes(
        workbookRef([sheet]),
        { current: v2Doc(V1_ROOT, true) },
        V1_ROOT,
      ),
    );
    const { cells } = out.sheets[0];
    expect(
      ['A1', 'B1', 'C1', 'A2', 'B2', 'C2'].map((ref) => cells[ref]?.numFmt),
    ).toEqual(['0%', '#,##0.00', undefined, '0.00%', '0.00%', 'yyyy-mm-dd']);
    expect(cells.A1.value).toBe(0.25);
    expect(cells.A2.value).toMatchObject({ formula: '14.5*2', result: 29 });
    expect(cells.B2.font).toMatchObject({ bold: true });
  });

  it('gives plain and formatted cells held only in data the same font size', async () => {
    const sheet = {
      id: 's1',
      name: 'Sheet1',
      data: [
        [
          { v: 1, m: '1' },
          { v: 'text', m: 'text' },
          { v: 2, m: '2', bl: 1 },
          { v: 3, m: '3', fs: 14 },
        ],
      ],
    };
    const out = await dumpXlsx(
      await exportToXLSXBytes(
        workbookRef([sheet]),
        { current: v2Doc(V1_ROOT, true) },
        V1_ROOT,
      ),
    );
    const { cells } = out.sheets[0];
    expect(
      ['A1', 'B1', 'C1', 'D1'].map(
        (ref) => (cells[ref]?.font as { size?: number })?.size,
      ),
    ).toEqual([10, 10, 10, 14]);
  });

  it('still reads the v1 name key of a v1 sheet', async () => {
    const out = await exported(load(filledV1()), V1_ROOT);
    expect(out.names).toEqual([expect.objectContaining({ name: 'Total' })]);
  });

  it('does not read the v1 name key of a v2 sheet', async () => {
    const doc = v2Doc(V1_ROOT, true);
    doc.getMap(`${V1_ROOT}:definedNames`).set('n9', {
      id: 'n9',
      name: 'Stale',
      sheetId: 's1',
      range: { row: [0, 0], column: [0, 0] },
    });
    expect((await exported(doc, V1_ROOT)).names).toEqual([]);
  });

  it('creates nothing in a doc that has no such sheet', async () => {
    const doc = v2Doc(V1_ROOT, true);
    const before = [...doc.share.keys()];
    await exported(doc, V1_ROOT);
    expect([...doc.share.keys()]).toEqual(before);
  });
});

describe('overlapping merges', () => {
  it('keeps the first and exports', async () => {
    const sheet = {
      id: 's',
      name: 'S',
      celldata: [{ r: 0, c: 0, v: { v: 1, m: '1' } }],
      config: {
        merge: {
          '0_0': { r: 0, c: 0, rs: 2, cs: 2 },
          '1_1': { r: 1, c: 1, rs: 2, cs: 2 },
          '4_0': { r: 4, c: 0, rs: 1, cs: 2 },
        },
      },
    };
    const doc = new Y.Doc();
    const out = await exportToXLSXBytes(
      workbookRef([sheet]),
      { current: doc },
      'root',
    );
    expect(JSON.stringify(await dumpXlsx(out))).toContain('A5:B5');
  });
});
