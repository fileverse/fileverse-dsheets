// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Workbook } from 'exceljs';
import { toUint8Array } from 'js-base64';
import JSZip from 'jszip';
import * as Y from 'yjs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readDsheetSheets } from '../../content/read';
import { runXlsxFileUpload } from '../hooks/use-xlsx-import-impl';
import { readOdsHiddenSheetNames } from './ods-hidden-sheets';
import { firstShownPosition } from './sheet-visibility';
import { importSpreadsheetFile } from './spreadsheet-import';
import { buildWorkbookFile } from './xlsx-build';
import { exportContentToXLSXBytes } from './xlsx-export-content';
import { parseXlsxWorkbook } from './xlsx-import-pipeline';

vi.mock('@fileverse/ui', () => ({ toast: vi.fn() }));

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  // Node has no FileReader; the XLSX and ODS parsers read files through it.
  vi.stubGlobal(
    'FileReader',
    class {
      onload: ((e: unknown) => void) | null = null;
      onloadend: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      result: unknown = null;
      readAsArrayBuffer(blob: Blob) {
        void blob.arrayBuffer().then((buffer) => {
          this.result = buffer;
          this.onload?.({ target: this });
          this.onloadend?.({ target: this });
        });
      }
    },
  );
});

const ROOT = 'root';

const sheet = (name: string, extra: object = {}): any => ({
  id: name,
  name,
  data: [[{ v: name, m: name }]],
  ...extra,
});

const build = async (sheets: any[], format: 'xlsx' | 'ods') =>
  (await buildWorkbookFile({ sheets, definedNames: [] }, format)).data;

async function xlsxWith(
  states: Array<'visible' | 'hidden' | 'veryHidden'>,
): Promise<File> {
  const wb = new Workbook();
  states.forEach((state, i) => {
    wb.addWorksheet(`S${i}`, { state }).getCell('A1').value = i;
  });
  return new File([(await wb.xlsx.writeBuffer()) as ArrayBuffer], 'in.xlsx');
}

async function importBytes(
  bytes: Uint8Array,
  type: 'xlsx' | 'ods',
  format: 1 | 2 = 1,
) {
  const { encodedContent } = await importSpreadsheetFile(
    new File([new Uint8Array(bytes)], `in.${type}`),
    { type, dsheetId: ROOT, format },
  );
  const update = toUint8Array(encodedContent);
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  const read = await readDsheetSheets(update, ROOT);
  if (!read.ok) throw new Error(read.reason);
  return { update, sheets: read.sheets as any[] };
}

const hiddenOf = (sheets: any[]) =>
  [...sheets]
    .sort((a, b) => a.order - b.order)
    .map((s) => Number(s.hide) === 1);

describe('hidden sheets in XLSX', () => {
  it('are written as hidden, with the active tab on a visible one', async () => {
    const bytes = await build(
      [
        sheet('A', { hide: 1 }),
        sheet('B'),
        sheet('A tab name longer than thirty chars here', { hide: 1 }),
      ],
      'xlsx',
    );
    const wb = new Workbook();
    await wb.xlsx.load(bytes as any);
    expect(wb.worksheets.map((ws) => ws.state)).toEqual([
      'hidden',
      'visible',
      'hidden',
    ]);
    const zip = await JSZip.loadAsync(bytes);
    expect(await zip.file('xl/workbook.xml')!.async('string')).toMatch(
      /activeTab="1"/,
    );
  });

  it('are read from hidden and veryHidden tabs', async () => {
    const parsed = await parseXlsxWorkbook(
      await xlsxWith(['visible', 'hidden', 'veryHidden']),
    );
    expect(parsed.sheets.map((s) => s.hide === 1)).toEqual([false, true, true]);
  });

  it('leave the first tab visible when a file hides them all', async () => {
    const parsed = await parseXlsxWorkbook(
      await xlsxWith(['hidden', 'hidden']),
    );
    expect(parsed.sheets.map((s) => s.hide === 1)).toEqual([false, true]);
  });
});

describe('hidden sheets in ODS', () => {
  // SheetJS hands ODS sheet names back still XML-escaped.
  it.each(['B', 'R&D', 'a<b>c', 'say "hi"', "it's"])(
    'keep a tab named %s hidden through export and import',
    async (name) => {
      const bytes = await build([sheet('A'), sheet(name, { hide: 1 })], 'ods');
      const { sheets } = await importBytes(bytes, 'ods');
      expect(hiddenOf(sheets)).toEqual([false, true]);
    },
  );

  it('are read from a file another app styled', async () => {
    const zip = await JSZip.loadAsync(
      await build([sheet('A'), sheet('B')], 'ods'),
    );
    const xml = (await zip.file('content.xml')!.async('string'))
      .replace(
        '</office:automatic-styles>',
        '<style:style style:family="table" style:name="other7">' +
          '<style:table-properties table:display="false"/>' +
          '</style:style></office:automatic-styles>',
      )
      .replace(
        /<table:table table:name="B"[^>]*>/,
        '<table:table table:style-name="other7" table:name="B">',
      );
    zip.file('content.xml', xml);
    const buffer = await zip.generateAsync({ type: 'arraybuffer' });
    expect(await readOdsHiddenSheetNames(buffer)).toEqual(new Set(['B']));
  });
});

describe('a second export and import', () => {
  it.each(['xlsx', 'ods'] as const)(
    'keeps the same tabs hidden in %s',
    async (type) => {
      const first = await importBytes(
        await build(
          [sheet('A', { hide: 1 }), sheet('B'), sheet('C', { hide: 1 })],
          type,
        ),
        type,
        2,
      );
      const again =
        type === 'xlsx'
          ? await exportContentToXLSXBytes(first.update, ROOT)
          : await build(first.sheets, 'ods');
      const second = await importBytes(again, type, 2);
      expect(hiddenOf(second.sheets)).toEqual([true, false, true]);
    },
  );
});

describe('the tab shown after an import', () => {
  it('counts in tab order, not array order', () => {
    expect(firstShownPosition([{ order: 1 }, { hide: 1, order: 0 }])).toBe(1);
  });

  it('is the first visible one in the sheet store', async () => {
    const activateSheet = vi.fn();
    await runXlsxFileUpload(
      {
        sheetEditorRef: {
          current: {
            activateSheet,
            getSettings: () => ({ generateSheetId: () => 'id' }),
            getAllSheets: () => [],
            getWorkbookContext: () => ({ luckysheetfile: [] }),
          } as any,
        },
        ydocRef: { current: new Y.Doc() },
        setForceSheetRender: () => undefined,
        dsheetId: ROOT,
        currentDataRef: { current: null },
        filterToastShown: true,
        setFilterToastShown: () => undefined,
        storeBinding: {
          readOnly: false,
          importSheets: () => ['t1', 't2'],
          idle: () => Promise.resolve(),
        } as any,
      },
      undefined,
      await xlsxWith(['hidden', 'visible']),
      'new-dsheet',
    );
    expect(activateSheet).toHaveBeenCalledWith({ id: 't2' });
  });
});
