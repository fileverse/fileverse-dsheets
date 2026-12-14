/* eslint-disable @typescript-eslint/no-explicit-any */
import { Workbook } from 'exceljs';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { parseXlsxWorkbook } from './xlsx-import-pipeline';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  // luckyexcel reads the File through jszip, which needs FileReader for Blobs.
  vi.stubGlobal(
    'FileReader',
    class {
      onload: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      result: ArrayBuffer | null = null;
      readAsArrayBuffer(blob: Blob) {
        blob.arrayBuffer().then((buffer) => {
          this.result = buffer;
          this.onload?.({ target: this });
        });
      }
    },
  );
});

async function buildWorkbook(): Promise<ArrayBuffer> {
  const wb = new Workbook();
  const first = wb.addWorksheet('First');
  first.getCell('A1').value = 'first';
  first.getCell('A1').font = { bold: true };
  first.getCell('B1').value = {
    text: 'site',
    hyperlink: 'https://example.com/',
  };
  first.views = [{ state: 'frozen', ySplit: 1 }];
  const second = wb.addWorksheet('Second');
  second.getCell('A1').value = 'second';
  wb.definedNames.add("'First'!$A$1", 'Anchor');
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

async function rewriteParts(
  buffer: ArrayBuffer,
  rewrite: (name: string, xml: string) => string,
): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(buffer);
  for (const name of Object.keys(zip.files)) {
    if (!name.endsWith('.xml')) continue;
    const xml = await zip.files[name].async('string');
    const next = rewrite(name, xml);
    if (next !== xml) zip.file(name, next);
  }
  return zip.generateAsync({ type: 'arraybuffer' });
}

const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

/** Same XML, with the spreadsheet namespace bound to `x:` instead of default. */
const addMainPrefix = (_name: string, xml: string) =>
  xml.includes(`xmlns="${MAIN_NS}"`)
    ? xml
        .replace(/<(\/?)(?=[A-Za-z][\w.-]*[\s/>])/g, '<$1x:')
        .replace(`xmlns="${MAIN_NS}"`, `xmlns:x="${MAIN_NS}"`)
    : xml;

/** Hyperlink ids bound to `ns0:` instead of the usual `r:`. */
const renameHyperlinkIdPrefix = (_name: string, xml: string) =>
  xml.replace(
    /<((?:x:)?hyperlink) ([^>]*?)r:id=/g,
    '<$1 xmlns:ns0="http://schemas.openxmlformats.org/officeDocument/2006/relationships" $2ns0:id=',
  );

/** Give the first tab the higher sheetId, as when a tab is moved to the front. */
const swapSheetIds = (name: string, xml: string) =>
  name === 'xl/workbook.xml'
    ? xml
        .replace('sheetId="1"', 'sheetId="tmp"')
        .replace('sheetId="2"', 'sheetId="1"')
        .replace('sheetId="tmp"', 'sheetId="2"')
    : xml;

const parse = (buffer: ArrayBuffer) =>
  parseXlsxWorkbook(new File([buffer], 'sample.xlsx'));

const cellAt = (sheet: any, r: number, c: number) =>
  sheet.celldata.find((cell: any) => cell.r === r && cell.c === c)?.v;

function expectFirstSheetContent(result: any) {
  const [first, second] = result.sheets;
  expect(result.sheets.map((s: any) => s.name)).toEqual(['First', 'Second']);
  expect(cellAt(first, 0, 0).bl).toBe(1);
  expect(cellAt(second, 0, 0).bl).not.toBe(1);
  expect(
    first.hyperlink['0_1'].linkAddress ?? first.hyperlink['0_1'][0].linkAddress,
  ).toBe('https://example.com/');
  expect(first.frozen?.type).toBe('rangeRow');
  expect(second.frozen).toBeUndefined();
}

describe('parseXlsxWorkbook', () => {
  it('imports a workbook written without a namespace prefix', async () => {
    const result = await parse(await buildWorkbook());

    expectFirstSheetContent(result);
    expect(result.workbookName).toContain('sample');
  });

  it('imports a workbook whose spreadsheet XML uses the x: prefix', async () => {
    const buffer = await rewriteParts(await buildWorkbook(), addMainPrefix);

    const result = await parse(buffer);

    expectFirstSheetContent(result);
    expect(result.definedNameEntries.map((e) => e.name)).toEqual(['Anchor']);
    expect(result.workbookName).toContain('sample');
  });

  it('keeps hyperlinks whose relationship id uses another prefix', async () => {
    const buffer = await rewriteParts(
      await buildWorkbook(),
      renameHyperlinkIdPrefix,
    );

    expectFirstSheetContent(await parse(buffer));
  });

  it('puts formatting on the right tab when sheetId differs from tab order', async () => {
    const buffer = await rewriteParts(await buildWorkbook(), swapSheetIds);

    expectFirstSheetContent(await parse(buffer));
  });
});

describe('parseXlsxWorkbook formula results', () => {
  async function importFormula(
    formula: string,
    result: number | string | boolean | Date | { error: '#DIV/0!' },
    numFmt?: string,
  ) {
    const wb = new Workbook();
    const cell = wb.addWorksheet('S').getCell('A1');
    cell.value = { formula, result };
    if (numFmt) cell.numFmt = numFmt;
    const [sheet] = (await parse((await wb.xlsx.writeBuffer()) as ArrayBuffer))
      .sheets as any[];
    return { cell: cellAt(sheet, 0, 0), calcChain: sheet.calcChain };
  }

  it('shows a numeric result in the cell number format', async () => {
    const { cell, calcChain } = await importFormula(
      '1000*3',
      3182612.3024605666,
      '"$"#,##0',
    );

    expect(cell.v).toBe(3182612.3024605666);
    expect(cell.m).toBe('$3,182,612');
    expect(cell.ct).toMatchObject({ fa: '"$"#,##0', t: 'n' });
    expect(cell.f).toBe('=1000*3');
    expect(cell.ht).toBe(2);
    expect(calcChain).toHaveLength(1);
  });

  it('shows an unformatted numeric result without float noise', async () => {
    const { cell } = await importFormula('0.1+0.2', 0.30000000000000004);

    expect(cell.m).toBe('0.3');
    expect(cell.ct).toMatchObject({ fa: 'General', t: 'g' });
  });

  it('formats a zero result', async () => {
    const { cell } = await importFormula('1-1', 0, '0.00%');

    expect(cell.v).toBe(0);
    expect(cell.m).toBe('0.00%');
  });

  it('formats a date result and keeps it recalculating', async () => {
    const { cell, calcChain } = await importFormula(
      'DATE(2026,12,1)',
      new Date(Date.UTC(2026, 11, 1)),
      'yyyy-mm-dd',
    );

    expect(cell.m).toBe('2026-12-01');
    expect(cell.ct.t).toBe('d');
    expect(typeof cell.v).toBe('number');
    expect(calcChain).toHaveLength(1);
  });

  it.each([
    ['a text result that looks numeric', 'TEXT(7,"000")', '007'],
    ['a boolean result', '1=1', true],
    ['an error result', '1/0', { error: '#DIV/0!' as const }],
  ])('leaves %s as it was', async (_label, formula, result) => {
    const { cell } = await importFormula(formula, result, '0.00');

    expect(typeof cell.v).not.toBe('number');
    expect(cell.m).toBeUndefined();
    expect(cell.ct.t).toBe('str');
  });
});
