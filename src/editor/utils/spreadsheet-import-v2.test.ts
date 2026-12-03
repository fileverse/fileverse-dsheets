// @vitest-environment node
import { Workbook } from 'exceljs';
import { toUint8Array } from 'js-base64';
import * as Y from 'yjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { inspectDsheetContent } from '../../content/inspect';
import { RICH_ROOT, richV1 } from '../../content/testing/rich-fixtures';
import { createSheetStore, readStoreFormat } from '../../sheet-store';
import { view } from '../../sheet-store/testing';
import { importSpreadsheetFile } from './spreadsheet-import';
import { dumpXlsx } from './testing/xlsx-dump';
import { exportContentToXLSXBytes } from './xlsx-export-content';

vi.mock('@fileverse/ui', () => ({ toast: vi.fn() }));

const ROOT = RICH_ROOT;

beforeAll(() => {
  // Node has no FileReader; the CSV and XLSX parsers read files through it.
  vi.stubGlobal(
    'FileReader',
    class {
      onload: ((e: unknown) => void) | null = null;
      onloadend: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      result: unknown = null;
      private done(result: unknown) {
        this.result = result;
        const event = { target: this };
        this.onload?.(event);
        this.onloadend?.(event);
      }
      readAsText(file: Blob) {
        void file.text().then((text) => this.done(text));
      }
      readAsArrayBuffer(file: Blob) {
        void file.arrayBuffer().then((buffer) => this.done(buffer));
      }
    },
  );
});
afterAll(() => vi.unstubAllGlobals());

const docOf = (encoded: string) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, toUint8Array(encoded));
  return doc;
};

const richXlsx = async () => {
  const bytes = await exportContentToXLSXBytes(richV1(), ROOT);
  return new File([new Uint8Array(bytes)], 'rich.xlsx');
};

const csvFile = (text: string) => new File([text], 'fruit.csv');

async function importAs(file: File, type: 'csv' | 'xlsx', format?: 1 | 2) {
  return importSpreadsheetFile(file, { type, dsheetId: ROOT, format });
}

describe('importSpreadsheetFile with format 2', () => {
  it('returns a clean v2 doc', async () => {
    const { encodedContent, title } = await importAs(
      await richXlsx(),
      'xlsx',
      2,
    );
    const doc = docOf(encodedContent);
    expect(readStoreFormat(doc, ROOT)).toBe(2);
    expect(doc.getArray(ROOT).length).toBe(0);
    const store = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
    const meta = await store.open();
    expect(meta.tabs.length).toBeGreaterThan(0);
    for (const tab of meta.tabs) expect(tab.id.length).toBeLessThanOrEqual(16);
    expect(store.deletedTabIds()).toEqual([]);
    expect(inspectDsheetContent(encodedContent)).toEqual({
      status: 'ok',
      roots: [{ root: ROOT, format: 2, hasContent: true }],
    });
    expect(title).toBe('rich');
  });

  it('keeps what the v1 import keeps', async () => {
    const exported = async (format: 1 | 2) => {
      const { encodedContent } = await importAs(
        await richXlsx(),
        'xlsx',
        format,
      );
      return dumpXlsx(
        await exportContentToXLSXBytes(toUint8Array(encodedContent), ROOT),
      );
    };
    const v1 = await exported(1);
    // The comparison means something only if the import read the sheet.
    expect(Object.keys(v1.sheets[0].cells).length).toBeGreaterThan(5);
    // One known difference: v2 keeps no cell for an empty merge anchor (A5),
    // so the export gives it no default font. Values and formulas match.
    expect(v1.sheets[0].cells.A5).toEqual({
      font: { size: 10, name: 'Calibri' },
    });
    delete v1.sheets[0].cells.A5;
    expect(await exported(2)).toEqual(v1);
  });

  it('imports a CSV as v2, with its values, link and title', async () => {
    const { encodedContent, title } = await importAs(
      csvFile('name,url\napple,https://x.io/a\n'),
      'csv',
      2,
    );
    const doc = docOf(encodedContent);
    const store = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
    const [tab] = (await store.open()).tabs;
    expect(tab.props.name).toBe('fruit.csv');
    const { grid, chunks } = await view(store, tab.id);
    expect(grid['1,0']).toMatchObject({ v: 'apple' });
    const links = chunks.flatMap((chunk) => chunk.cells.map((c) => c.link));
    expect(JSON.stringify(links)).toContain('https://x.io/a');
    expect(title).toBe('fruit');
  });

  it('defaults to v1', async () => {
    const { encodedContent } = await importAs(csvFile('a\n1\n'), 'csv');
    const doc = docOf(encodedContent);
    expect(doc.getArray(ROOT).length).toBe(1);
    expect(readStoreFormat(doc, ROOT)).toBe(1);
  });

  it('rejects a file with no sheets', async () => {
    const bytes = await new Workbook().xlsx.writeBuffer();
    const file = new File([new Uint8Array(bytes)], 'empty.xlsx');
    await expect(importAs(file, 'xlsx', 2)).rejects.toThrow(
      'No sheets were imported',
    );
  });
});
