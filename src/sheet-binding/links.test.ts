import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  removeHyperlink,
  saveHyperlink,
} from '../sheet-engine/core/modules/hyperlink';
import {
  deleteRowCol,
  insertRowCol,
} from '../sheet-engine/core/modules/rowcol';
import { sortSelection } from '../sheet-engine/core/modules/sort';
import { copySheet } from '../sheet-engine/core/api/sheet';
import { pasteHandlerOfCopyPaste } from '../sheet-engine/core/paste/paste-internals';
import type { Context } from '../sheet-engine/core/context';
import type { TabChunk } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import { moveBlock } from './testing/move-block';
import {
  TAB,
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const sheetOf = (engine: BoundEngine, tab = TAB) =>
  engine.ctx.luckysheetfile.find((s) => s.id === tab)!;

const link =
  (r: number, c: number, text: string, address: string) => (d: Context) =>
    saveHyperlink(d, r, c, text, 'webpage', address);

const select =
  (row: [number, number], column: [number, number]) => (d: Context) => {
    d.luckysheet_select_save = [
      { row, column, row_focus: row[0], column_focus: column[0] } as never,
    ];
  };

/** The context menu's insert of one row above or below the selected row `index`. */
const insertRow =
  (index: number, direction: 'lefttop' | 'rightbottom' = 'rightbottom') =>
  (d: Context) =>
    insertRowCol(d, {
      type: 'row',
      index,
      count: 1,
      direction,
      id: d.currentSheetId,
      templateSourceRows: [index],
    });

const deleteRow =
  (start: number, end = start) =>
  (d: Context) =>
    deleteRowCol(d, { type: 'row', start, end, id: d.currentSheetId } as never);

/** Every link as `r_c` to its address, and whether its cell is marked as a link at that place. */
function linksOf(engine: BoundEngine, tab = TAB) {
  const sheet = sheetOf(engine, tab);
  const out: Record<string, string> = {};
  const map = (sheet.hyperlink ?? {}) as Record<
    string,
    { linkAddress: string }
  >;
  for (const key of Object.keys(map).sort()) {
    const [r, c] = key.split('_').map(Number);
    const hl = sheet.data?.[r]?.[c]?.hl;
    out[key] = `${map[key].linkAddress}${hl ? '' : ' (unmarked)'}`;
  }
  return out;
}

async function storedLinks(engine: BoundEngine, tab = TAB) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(tab, (chunk) => chunks.push(chunk));
  return chunks
    .flatMap((chunk) => chunk.cells)
    .filter((cell) => cell.link != null)
    .map((cell) => `${cell.row}:${cell.col}`)
    .sort();
}

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

describe('links', () => {
  it('a link saved on a cell shows on the other engine with its text and style, and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(link(0, 0, 'Fileverse', 'https://fileverse.io'));
    sync();
    await b.binding.idle();
    const expected = { '0_0': 'https://fileverse.io' };
    expect(linksOf(a)).toEqual(expected);
    expect(linksOf(b)).toEqual(expected);
    expect(sheetOf(b).hyperlink!['0_0']).toEqual({
      linkType: 'webpage',
      linkAddress: 'https://fileverse.io',
    });
    expect(sheetOf(b).data![0][0]).toMatchObject({ v: 'Fileverse', un: 1 });
    expect(await storedLinks(a)).toEqual(['r0:c0']);
    expect(linksOf(await reopened(a))).toEqual(expected);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a removed link goes from both engines and the store', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(link(0, 0, 'Fileverse', 'https://fileverse.io'));
    sync();
    await b.binding.idle();
    expect(linksOf(b)).toEqual({ '0_0': 'https://fileverse.io' });
    a.edit((d) => removeHyperlink(d, 0, 0));
    sync();
    await b.binding.idle();
    expect(linksOf(a)).toEqual({});
    expect(linksOf(b)).toEqual({});
    expect(sheetOf(b).data![0][0]?.un).toBeUndefined();
    expect(await storedLinks(a)).toEqual([]);
  });

  it('links saved at once by two collaborators on different cells both stay', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(link(0, 0, 'A', 'https://a.example'));
    b.edit(link(1, 1, 'B', 'https://b.example'));
    sync();
    await a.binding.idle();
    await b.binding.idle();
    const both = { '0_0': 'https://a.example', '1_1': 'https://b.example' };
    expect(linksOf(a)).toEqual(both);
    expect(linksOf(b)).toEqual(both);
  });

  it('a link moves with its cell when the cell is dragged, on both engines and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(link(1, 0, 'Fileverse', 'https://fileverse.io'));
    a.edit(moveBlock({ row: [1, 1], column: [0, 0] }, [6, 3]));
    sync();
    await b.binding.idle();
    const moved = { '6_3': 'https://fileverse.io' };
    expect(linksOf(a)).toEqual(moved);
    expect(linksOf(b)).toEqual(moved);
    expect(linksOf(await reopened(a))).toEqual(moved);
    expect([...a.events, ...b.events]).toEqual([]);
  });

  it('a link moves with its row when a collaborator inserts a row above it', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(link(2, 0, 'Fileverse', 'https://fileverse.io'));
    sync();
    await b.binding.idle();
    b.edit(insertRow(1, 'lefttop'));
    sync();
    await a.binding.idle();
    const moved = { '3_0': 'https://fileverse.io' };
    expect(linksOf(a)).toEqual(moved);
    expect(linksOf(b)).toEqual(moved);
    expect(linksOf(await reopened(b))).toEqual(moved);
  });

  it("a deleted row's link comes back with undo, on both engines", async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(link(2, 1, 'Fileverse', 'https://fileverse.io'));
    a.edit(deleteRow(2));
    sync();
    await b.binding.idle();
    expect(linksOf(b)).toEqual({});
    a.binding.undo();
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const back = { '2_1': 'https://fileverse.io' };
    expect(linksOf(a)).toEqual(back);
    expect(linksOf(b)).toEqual(back);
  });

  it('links follow their rows in a whole-row sort, on both engines and after a reopen', async () => {
    const { a, b, sync } = await makeBoundPair();
    [3, 1, 2].forEach((v, r) =>
      a.edit((d) => updateCell(d, r, 0, null, `${v}`)),
    );
    a.edit(link(0, 1, 'three', 'https://three.example'));
    a.edit((d) => {
      select([0, 2], [0, 4])(d);
      sortSelection(d, true, 0);
    });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const sorted = { '2_1': 'https://three.example' };
    expect(linksOf(a)).toEqual(sorted);
    expect(linksOf(b)).toEqual(sorted);
    expect(linksOf(await reopened(a))).toEqual(sorted);
  });

  it('a pasted cell takes its link, on both engines', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(link(0, 0, 'Fileverse', 'https://fileverse.io'));
    a.edit((d) => {
      d.luckysheet_copy_save = {
        copyRange: [{ row: [0, 0], column: [0, 0] }],
        dataSheetId: d.currentSheetId,
        HasMC: false,
        RowlChange: false,
      } as never;
      select([4, 4], [2, 2])(d);
      pasteHandlerOfCopyPaste(d, d.luckysheet_copy_save);
    });
    sync();
    await b.binding.idle();
    expect(linksOf(a)).toEqual(linksOf(b));
    expect(linksOf(b)['4_2']).toBe('https://fileverse.io');
  });

  it('a copied tab gets its links, and removing one on the copy leaves the source', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.edit(link(0, 0, 'Fileverse', 'https://fileverse.io'));
    a.edit((d) => copySheet(d, TAB));
    const copy = a.ctx.currentSheetId;
    sync();
    await b.binding.idle();
    expect(linksOf(b, copy)).toEqual({ '0_0': 'https://fileverse.io' });
    a.edit((d) => removeHyperlink(d, 0, 0));
    sync();
    await b.binding.idle();
    expect(linksOf(b, TAB)).toEqual({ '0_0': 'https://fileverse.io' });
    expect(linksOf(b, copy)).toEqual({});
    expect(await storedLinks(a, copy)).toEqual([]);
    expect([...a.events, ...b.events]).toEqual([]);
  });
});
