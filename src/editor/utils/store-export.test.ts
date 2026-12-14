/* eslint-disable @typescript-eslint/no-explicit-any */
import * as Y from 'yjs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as api from '../../sheet-engine/core/api';
import { updateCell } from '../../sheet-engine/core/modules/cell';
import { addSheet, changeSheet } from '../../sheet-engine/core/modules/sheet';
import { deleteRowCol } from '../../sheet-engine/core/modules/rowcol';
import { syncAndDemoteInactiveFlowdata } from '../../sheet-engine/core/api/sheet-flowdata-lifecycle';
import type { Context } from '../../sheet-engine/core/context';
import { loadEngineLocale } from '../../sheet-binding/testing/engine-harness';
import {
  TAB,
  bindEngine,
  newSheetDocs,
  type BoundEngine,
} from '../../sheet-binding/testing/bound-engines';
import { workbookApi } from '../testing/store-editor';
import { handleExportToCSV } from './csv-export';
import { handleExportToJSON } from './json-export';
import { dumpXlsx } from './testing/xlsx-dump';
import { exportToXLSXBytes } from './xlsx-export-impl';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@fileverse/ui', () => ({ toast }));

beforeAll(loadEngineLocale);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  toast.mockClear();
});

/** Catches what an exporter downloads: the file's name and text. */
function captureDownload() {
  const blobs: Blob[] = [];
  const link: Record<string, any> = {
    click: () => {},
    setAttribute: (name: string, value: string) => {
      link[name] = value;
    },
  };
  vi.stubGlobal('document', {
    createElement: () => link,
    body: { appendChild: () => {}, removeChild: () => {} },
  });
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return 'blob:export';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  return {
    name: () => link.download as string,
    text: () => {
      expect(toast).not.toHaveBeenCalled();
      expect(blobs).toHaveLength(1);
      return blobs[0].text();
    },
  };
}

const refs = (engine: BoundEngine) => ({
  workbook: {
    current: { ...workbookApi(engine), dataToCelldata: api.dataToCelldata },
  } as any,
  ydoc: { current: engine.doc as Y.Doc },
});

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

/** Switches tabs and settles grids as the store-mode Workbook does. */
const show = (id: string, from: string) => (d: Context) => {
  changeSheet(d, id);
  syncAndDemoteInactiveFlowdata(d, id, from, true);
};

/** A v2 sheet with two tabs of values, opened again from its stored content. */
async function reopenedSheet() {
  const [doc] = newSheetDocs(10, 5, 1);
  const a = await bindEngine(doc);
  a.edit(set(0, 0, 'name, full'));
  a.edit(set(0, 1, '2'));
  a.edit(set(1, 0, 'gone'));
  a.edit(set(2, 0, '=B1*3'));
  a.edit(set(2, 1, '2025-01-05'));
  a.edit((d) =>
    deleteRowCol(d, { type: 'row', start: 1, end: 1, id: TAB } as never),
  );
  a.edit((d) => addSheet(d, { generateSheetId: () => 'tab2' } as never));
  a.edit(show('tab2', TAB));
  a.edit(set(0, 0, 'second'));
  a.edit(show(TAB, 'tab2'));
  await a.binding.idle();
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(a.doc));
  return bindEngine(copy);
}

describe('exports of a v2 sheet', () => {
  it('keeps typed and imported number formats in XLSX', async () => {
    const [doc] = newSheetDocs(10, 5, 1);
    const engine = await bindEngine(doc);
    engine.edit(set(0, 0, '25%'));
    engine.binding.importSheets(
      [
        {
          id: 'imp',
          name: 'Data',
          row: 20,
          column: 6,
          order: 0,
          celldata: [
            {
              r: 0,
              c: 0,
              v: { v: 14.5, m: '14.50', ct: { fa: '#,##0.00', t: 'n' } },
            },
          ],
        },
      ],
      { replace: false },
    );
    await engine.binding.idle();
    const { workbook, ydoc } = refs(engine);
    const { sheets } = await dumpXlsx(
      await exportToXLSXBytes(workbook, ydoc, 'sheet1'),
    );
    expect(sheets.map((s) => s.cells.A1?.numFmt)).toEqual(['0%', '#,##0.00']);
    expect(sheets.map((s) => s.cells.A1?.value)).toEqual([0.25, 14.5]);
  });

  it('exports the active v2 sheet to CSV', async () => {
    const engine = await reopenedSheet();
    const download = captureDownload();
    const { workbook, ydoc } = refs(engine);
    await handleExportToCSV(workbook, ydoc, 'sheet1', async () => 'Doc');
    const date = engine.ctx.luckysheetfile[0].data![1][1]!;
    expect(date.ct?.t).toBe('d');
    expect(await download.text()).toBe(`"name, full",2\r\n6,${date.m}`);
    expect(String(date.m)).toContain('2025');
    expect(download.name()).toBe('Doc - Sheet1.csv');
  });

  it('exports every v2 sheet to JSON with celldata and no data', async () => {
    const engine = await reopenedSheet();
    const download = captureDownload();
    const { workbook, ydoc } = refs(engine);
    handleExportToJSON(workbook, ydoc, 'sheet1');
    const sheets = JSON.parse(await download.text());
    expect(sheets).toHaveLength(2);
    for (const sheet of sheets) expect(sheet).not.toHaveProperty('data');
    const values = (i: number) =>
      sheets[i].celldata.map((c: any) => [c.r, c.c, c.v.v]);
    expect(values(0)).toContainEqual([0, 0, 'name, full']);
    expect(values(0)).toContainEqual([1, 0, 6]);
    expect(JSON.stringify(values(0))).not.toContain('gone');
    expect(values(1)).toEqual([[0, 0, 'second']]);
  });
});
