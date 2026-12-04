// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  V1_ROOT,
  emptyDocBytes,
  filledV1,
  format3,
} from '../../content/testing/fixtures';
import {
  RICH_ROOT,
  richMigrated,
  richV1,
} from '../../content/testing/rich-fixtures';
import { dumpXlsx } from './testing/xlsx-dump';
import {
  exportContentToXLSX,
  exportContentToXLSXBytes,
} from './xlsx-export-content';
import { exportToXLSXBytes } from './xlsx-export-impl';

vi.mock('@fileverse/ui', () => ({ toast: vi.fn() }));

const dump = async (content: Uint8Array, root = RICH_ROOT) =>
  dumpXlsx(await exportContentToXLSXBytes(content, root));

/** ddocs.new `buildHeadlessSheetWorkbook` handed to the mounted editor's export. */
async function asDdocsToday(content: Uint8Array, root: string) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, content);
  const sheets = doc
    .getArray<any>(root)
    .toArray()
    .map((value) => {
      const raw = value.toJSON();
      return { ...raw, celldata: Object.values(raw.celldata ?? {}) };
    });
  const workbook = {
    getAllSheets: () => sheets,
    getWorkbookContext: () => ({ luckysheetfile: sheets }),
  } as any;
  return dumpXlsx(
    await exportToXLSXBytes({ current: workbook }, { current: doc }, root),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('exporting sheet bytes to XLSX', () => {
  it('exports v1 bytes as ddocs.new does today', async () => {
    expect(await dump(richV1())).toEqual(
      await asDdocsToday(richV1(), RICH_ROOT),
    );
  });

  it('exports a migrated sheet as its v1 source', async () => {
    expect(await dump(richMigrated())).toEqual(await dump(richV1()));
  });

  it('keeps number formats of a v2 sheet', async () => {
    const [sheet] = (await dump(richMigrated())).sheets;
    expect(sheet.cells.A6.numFmt).toBe('0%');
    expect(sheet.cells.B6.numFmt).toBe('yyyy-mm-dd');
  });

  it('exports a formula with no stored result as a formula', async () => {
    const [sheet] = (await dump(richMigrated())).sheets;
    expect(sheet.cells.B3.value).toEqual({ formula: 'A1*10' });
  });

  it.each([
    ['invalid', 'bm90LXlqcw=='],
    ['empty', emptyDocBytes()],
    ['unsupported-format', format3()],
  ])('rejects with %s', async (reason, content) => {
    await expect(exportContentToXLSXBytes(content, V1_ROOT)).rejects.toThrow(
      `dsheet export: ${reason}`,
    );
  });

  it.each([
    ['the document title', async () => 'Report', 'Report.xlsx'],
    ['no title', undefined, 'Untitled.xlsx'],
  ])('downloads under %s', async (_, getTitle, name) => {
    const anchor = { href: '', download: '', click: vi.fn() };
    vi.stubGlobal('document', { createElement: () => anchor });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
    await exportContentToXLSX(filledV1(), V1_ROOT, getTitle);
    expect(anchor.download).toBe(name);
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith('blob:x');
  });

  it('downloads nothing for content it cannot read', async () => {
    const createElement = vi.fn();
    vi.stubGlobal('document', { createElement });
    await expect(exportContentToXLSX('bm90LXlqcw==', V1_ROOT)).rejects.toThrow(
      'dsheet export: invalid',
    );
    expect(createElement).not.toHaveBeenCalled();
  });
});
