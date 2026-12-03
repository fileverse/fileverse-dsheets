import * as Y from 'yjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { updateCell } from '../../sheet-engine/core/modules/cell';
import { saveHyperlink } from '../../sheet-engine/core/modules/hyperlink';
import { mergeCells } from '../../sheet-engine/core/modules/merge';
import { addSheet, changeSheet } from '../../sheet-engine/core/modules/sheet';
import { setRowHeight } from '../../sheet-engine/core/api/rowcol';
import type { Context } from '../../sheet-engine/core/context';
import type { TabChunk } from '../../sheet-store';
import { loadEngineLocale } from '../../sheet-binding/testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  newSheetDocs,
  ROOT,
  type BoundEngine,
} from '../../sheet-binding/testing/bound-engines';
import { handleCSVUpload } from './csv-import';
import { writeCsvIntoSheet, type CsvCell } from './csv-store-import';
import { registerStoreBinding } from './import-target';

beforeAll(loadEngineLocale);

const text = (v: string) => ({ v, m: v, ct: { fa: 'General', t: 'g' } });

/** A header row and `rows` data rows, two columns, with a link in the first data row. */
function csv(rows: number): {
  cells: CsvCell[];
  links: Record<string, { linkType: string; linkAddress: string }>;
} {
  const cells: CsvCell[] = [
    { r: 0, c: 0, v: text('name') },
    { r: 0, c: 1, v: text('url') },
  ];
  for (let r = 1; r <= rows; r += 1) {
    cells.push({ r, c: 0, v: text(`n${r}`) });
    cells.push({ r, c: 1, v: text(`https://x.io/${r}`) });
  }
  return {
    cells,
    links: { '1_1': { linkType: 'webpage', linkAddress: 'https://x.io/1' } },
  };
}

const at = (engine: BoundEngine, r: number, c: number) =>
  engine.ctx.luckysheetfile[0].data?.[r]?.[c]?.v ?? null;

const select = (r: number, c: number) => (d: Context) => {
  d.luckysheet_select_save = [
    { row: [r, r], column: [c, c], row_focus: r, column_focus: c } as never,
  ];
};

describe('CSV into the shown tab (store mode)', () => {
  it("replacing the tab's content leaves only the CSV's cells and links on both engines, and one undo puts the old content back", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) => updateCell(d, 5, 3, null, 'old'));
    a.edit((d) => saveHyperlink(d, 5, 3, 'old', 'webpage', 'https://old.io'));
    const { cells, links } = csv(2);
    a.edit((d) => writeCsvIntoSheet(d, cells, links, 'replace'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(at(engine, 0, 0)).toBe('name');
      expect(at(engine, 2, 1)).toBe('https://x.io/2');
      expect(at(engine, 5, 3)).toBeNull();
      expect(Object.keys(engine.ctx.luckysheetfile[0].hyperlink ?? {})).toEqual(
        ['1_1'],
      );
    }
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(at(engine, 0, 0)).toBeNull();
      expect(at(engine, 5, 3)).toBe('old');
      expect(Object.keys(engine.ctx.luckysheetfile[0].hyperlink ?? {})).toEqual(
        ['5_3'],
      );
    }
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('appending writes after the last used row and adds the rows it needs, on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    const rowsBefore = a.ctx.luckysheetfile[0].data!.length;
    a.edit((d) => updateCell(d, 1, 0, null, 'kept'));
    const { cells, links } = csv(rowsBefore);
    a.edit((d) => writeCsvIntoSheet(d, cells, links, 'append'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(at(engine, 1, 0)).toBe('kept');
      expect(at(engine, 2, 0)).toBe('name');
      expect(at(engine, 2 + rowsBefore, 0)).toBe(`n${rowsBefore}`);
      expect(engine.ctx.luckysheetfile[0].data!.length).toBe(rowsBefore + 3);
      expect(engine.ctx.luckysheetfile[0].hyperlink?.['3_1']).toMatchObject({
        linkAddress: 'https://x.io/1',
      });
    }
    expect(b.ctx.luckysheetfile[0].rowIds).toEqual(
      a.ctx.luckysheetfile[0].rowIds,
    );
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('writing at the selected cell offsets the CSV to it, adding columns it needs, on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    const colsBefore = a.ctx.luckysheetfile[0].data![0].length;
    a.edit(select(3, colsBefore - 1));
    const { cells, links } = csv(1);
    a.edit((d) => writeCsvIntoSheet(d, cells, links, 'at-selection'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    for (const engine of [a, b]) {
      expect(at(engine, 3, colsBefore - 1)).toBe('name');
      expect(at(engine, 4, colsBefore)).toBe('https://x.io/1');
      expect(engine.ctx.luckysheetfile[0].data![0].length).toBe(colsBefore + 1);
    }
    expect([...a.events, ...b.events]).toEqual([]);
  });
});

async function storedLayout(engine: BoundEngine) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(TAB, (chunk) => chunks.push(chunk));
  const first = chunks.find((chunk) => chunk.first)!;
  return { rowProps: first.rowProps ?? {}, merges: first.merges ?? {} };
}

function shownLayout(engine: BoundEngine) {
  const sheet = engine.ctx.luckysheetfile.find((s) => s.id === TAB)!;
  return {
    rowlen: sheet.config?.rowlen ?? {},
    merge: sheet.config?.merge ?? {},
    mc: sheet.data?.[0]?.[1]?.mc ?? null,
  };
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

describe('CSV in place of the shown tab, then a tab switch', () => {
  it('brings back neither the old merge nor the old row height, in the store, on a collaborator or on a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit((d) =>
      mergeCells(
        d,
        TAB,
        [{ row: [0, 1], column: [0, 1] }] as never,
        'merge-all',
      ),
    );
    a.edit((d) => setRowHeight(d, { 3: 40 }, {}, true));
    await a.binding.idle();
    const csvCells: CsvCell[] = [
      { r: 0, c: 0, v: text('a') },
      { r: 0, c: 1, v: text('b') },
      { r: 1, c: 0, v: text('c') },
    ];
    a.edit((d) => writeCsvIntoSheet(d, csvCells, {}, 'replace'));
    await a.binding.idle();
    a.edit((d) => addSheet(d, { generateSheetId: () => 'tab2' } as never));
    a.edit((d) => changeSheet(d, 'tab2'));
    a.edit((d) => changeSheet(d, TAB));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const empty = { rowlen: {}, merge: {}, mc: null };
    expect(await storedLayout(a)).toEqual({ rowProps: {}, merges: {} });
    expect(shownLayout(a)).toEqual(empty);
    expect(shownLayout(b)).toEqual(empty);
    expect(shownLayout(await reopened(a))).toEqual(empty);
    expect(at(b, 0, 1)).toBe('b');
    expect([...a.events, ...b.events]).toEqual([]);
  });
});

describe('CSV with many links', () => {
  it('writes 6,000 links in one edit quickly, and every one reaches the collaborator', async () => {
    const rows = 6000;
    const { a, b, sync } = await makeBoundPair(rows, 2);
    const csvCells: CsvCell[] = [];
    const links: Record<string, { linkType: string; linkAddress: string }> = {};
    for (let r = 0; r < rows; r += 1) {
      csvCells.push({ r, c: 1, v: text(`https://x.io/${r}`) });
      links[`${r}_1`] = {
        linkType: 'webpage',
        linkAddress: `https://x.io/${r}`,
      };
    }
    const started = performance.now();
    a.edit((d) => writeCsvIntoSheet(d, csvCells, links, 'replace'));
    const took = performance.now() - started;
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(took).toBeLessThan(2000);
    for (const engine of [a, b]) {
      const sheet = engine.ctx.luckysheetfile[0];
      expect(Object.keys(sheet.hyperlink ?? {})).toHaveLength(rows);
      expect(sheet.data?.[rows - 1]?.[1]?.hl).toEqual({
        r: rows - 1,
        c: 1,
        id: TAB,
      });
    }
    expect([...a.events, ...b.events]).toEqual([]);
  }, 30000);
});

describe('handleCSVUpload on a mounted v2 editor, called without options', () => {
  /** Node has no FileReader; the import uses only readAsText and onload. */
  beforeAll(() => {
    vi.stubGlobal(
      'FileReader',
      class {
        onload: ((e: unknown) => void) | null = null;
        readAsText(file: File) {
          void file
            .text()
            .then((result) => this.onload?.({ target: { result } }));
        }
      },
    );
  });
  afterAll(() => vi.unstubAllGlobals());

  const upload = (
    doc: Y.Doc,
    handle: object,
    importType = 'merge-current-dsheet',
  ) =>
    handleCSVUpload(
      undefined,
      doc,
      () => {},
      ROOT,
      { current: null },
      { current: handle } as never,
      undefined,
      new File(['name,qty\napple,3\n'], 'fruit.csv'),
      importType,
    );

  const handleOf = (engine: BoundEngine) => ({
    activateSheet: () => {},
    getWorkbookContext: () => engine.ctx,
  });

  it('adds the CSV as a tab of the sheet, through the handle', async () => {
    const [doc] = newSheetDocs();
    const engine = await bindEngine(doc);
    const handle = handleOf(engine);
    registerStoreBinding(handle, () => engine.binding);
    await upload(doc, handle);
    await engine.binding.idle();
    const added = engine.ctx.luckysheetfile.find((s) => s.name === 'fruit.csv');
    expect(added?.data?.[1]?.[0]?.v).toBe('apple');
    expect(doc.getArray(ROOT).length).toBe(0);
  });

  it.each(['merge-current-dsheet', 'new-dsheet', 'replace-current-sheet'])(
    'rejects and leaves the doc alone when it cannot write: %s',
    async (importType) => {
      const [doc] = newSheetDocs();
      const before = Y.encodeStateVector(doc);
      await expect(upload(doc, {}, importType)).rejects.toThrow(
        'dsheet import: the sheet cannot be written now',
      );
      expect(Y.encodeStateVector(doc)).toEqual(before);
    },
  );
});
