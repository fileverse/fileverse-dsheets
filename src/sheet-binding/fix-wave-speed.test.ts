import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { setRowHeight } from '../sheet-engine/core/api/rowcol';
import { createFilter, saveFilter } from '../sheet-engine/core/modules/filter';
import type { Context } from '../sheet-engine/core/context';
import type { RangeEntry } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  bindEngine,
  makeBoundPair,
  type BoundEngine,
} from './testing/bound-engines';
import { PositionIndex } from './position-index';
import { RangeBook, toStoreRanges } from './range-sync';

beforeAll(loadEngineLocale);

const sheetOf = (engine: BoundEngine) => engine.ctx.luckysheetfile[0];

async function reopened(engine: BoundEngine): Promise<BoundEngine> {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(engine.doc));
  return bindEngine(doc);
}

async function timed(run: () => unknown): Promise<number> {
  const start = performance.now();
  await run();
  return performance.now() - start;
}

describe('many row settings and links at once', () => {
  it('a filter that hides 3,000 rows of a 6,000-row table is sent and shown quickly', async () => {
    const n = 6000;
    const { a, b, sync } = await makeBoundPair(n + 2, 2);
    a.edit((d) => {
      const data = d.luckysheetfile[0].data!;
      data[0][0] = { v: 'n', m: 'n' } as never;
      for (let r = 1; r <= n; r += 1)
        data[r][0] = {
          v: r % 2,
          m: String(r % 2),
          ct: { fa: 'General', t: 'n' },
        } as never;
    });
    a.edit((d) => {
      d.luckysheet_select_save = [
        { row: [0, n], column: [0, 1], row_focus: 0, column_focus: 0 } as never,
      ];
      createFilter(d);
    });
    sync();
    await a.binding.idle();
    await b.binding.idle();
    const hidden: Record<number, number> = {};
    for (let r = 2; r <= n; r += 2) hidden[r] = 0;
    const sender = await timed(async () => {
      a.edit((d) =>
        saveFilter(d, true, hidden, { value: 'cellValue' }, 0, n, 0, 0, 1),
      );
      await a.binding.idle();
    });
    const collaborator = await timed(async () => {
      sync();
      await b.binding.idle();
    });
    for (const engine of [a, b])
      expect(Object.keys(sheetOf(engine).config?.rowhidden ?? {})).toHaveLength(
        n / 2,
      );
    expect([...a.events, ...b.events]).toEqual([]);
    expect(sender).toBeLessThan(1500);
    expect(collaborator).toBeLessThan(1500);
  }, 300000);

  it('8,000 row heights set at once are sent, shown and reopened quickly', async () => {
    const n = 8000;
    const { a, b, sync } = await makeBoundPair(n + 2, 2);
    const heights: Record<number, number> = {};
    for (let r = 0; r < n; r += 1) heights[r] = 30 + (r % 7);
    const sender = await timed(async () => {
      a.edit((d: Context) => setRowHeight(d, heights, {}, true));
      await a.binding.idle();
    });
    const collaborator = await timed(async () => {
      sync();
      await b.binding.idle();
    });
    let again: BoundEngine | null = null;
    const reopen = await timed(async () => {
      again = await reopened(a);
    });
    for (const engine of [a, b, again!])
      expect(sheetOf(engine).config?.rowlen).toEqual(heights);
    expect([...a.events, ...b.events]).toEqual([]);
    expect(sender).toBeLessThan(1500);
    expect(collaborator).toBeLessThan(1500);
    expect(reopen).toBeLessThan(1500);
  }, 300000);

  it('6,000 links reach a collaborator and a reopened sheet quickly', async () => {
    const n = 6000;
    const { a, b, sync } = await makeBoundPair(n + 2, 2);
    a.edit((d) => {
      const sheet = d.luckysheetfile[0];
      const map: Record<string, unknown> = {};
      for (let r = 0; r < n; r += 1) {
        map[`${r}_0`] = {
          linkType: 'webpage',
          linkAddress: `https://e.com/${r}`,
        };
        sheet.data![r][0] = {
          v: `l${r}`,
          m: `l${r}`,
          hl: { r, c: 0, id: sheet.id },
        } as never;
      }
      sheet.hyperlink = map as never;
    });
    await a.binding.idle();
    const collaborator = await timed(async () => {
      sync();
      await b.binding.idle();
    });
    let again: BoundEngine | null = null;
    const reopen = await timed(async () => {
      again = await reopened(a);
    });
    for (const engine of [b, again!]) {
      expect(Object.keys(sheetOf(engine).hyperlink ?? {})).toHaveLength(n);
      expect(sheetOf(engine).hyperlink?.[`${n - 1}_0`]).toEqual({
        linkType: 'webpage',
        linkAddress: `https://e.com/${n - 1}`,
      });
      expect(sheetOf(engine).data?.[n - 1]?.[0]?.hl).toEqual({
        r: n - 1,
        c: 0,
        id: sheetOf(engine).id,
      });
    }
    expect([...a.events, ...b.events]).toEqual([]);
    expect(collaborator).toBeLessThan(1000);
    expect(reopen).toBeLessThan(1000);
  }, 300000);
});

const cellBorder = (r: number, c: number) => ({
  rangeType: 'cell',
  value: { row_index: r, col_index: c, b: { style: 1, color: '#000' } },
});

describe('range lists of a tab with many entries', () => {
  it('one border added to a tab with 8,000 cell borders is one command, worked out quickly', () => {
    const n = 8000;
    const index = new PositionIndex();
    const rows = Array.from({ length: n }, (_, i) => `r${i}`);
    index.setOrder('T', 'rows', rows);
    index.setOrder('T', 'cols', ['c0', 'c1']);
    const list = rows.map((_, r) => cellBorder(r, 0));
    const stored: Record<string, RangeEntry> = {};
    list.forEach((entry, i) => {
      const [drawn] = toStoreRanges('border', entry, 'T', index);
      stored[`e${i}`] = { ...drawn, seq: i + 1 } as RangeEntry;
    });
    const book = new RangeBook();
    book.load('T', stored);
    const after = [...list, cellBorder(0, 1)];
    const start = performance.now();
    const commands = book.diff('T', 'border', list, after, index);
    const ms = performance.now() - start;
    expect(commands).toEqual([
      expect.objectContaining({
        op: 'setRange',
        range: { kind: 'cells', r1: 'r0', r2: 'r0', c1: 'c1', c2: 'c1' },
      }),
    ]);
    expect(ms).toBeLessThan(400);
  }, 120000);

  it('removing one of two equal entries deletes the one that wins, and each entry once', () => {
    const index = new PositionIndex();
    index.setOrder('T', 'rows', ['a', 'b', 'c']);
    index.setOrder('T', 'cols', ['x', 'y']);
    const bold = { row: [0, 1], column: [0, 1], bl: 1 };
    const italic = { row: [2, 2], column: [0, 0], it: 1 };
    const [drawn] = toStoreRanges('format', bold, 'T', index);
    const [other] = toStoreRanges('format', italic, 'T', index);
    const book = new RangeBook();
    book.load('T', {
      low: { ...drawn, seq: 1 },
      high: { ...drawn, seq: 3 },
      mid: { ...drawn, seq: 2 },
      it1: { ...other, seq: 4 },
    } as Record<string, RangeEntry>);
    expect(
      book.diff('T', 'format', [bold, bold, bold, italic], [bold], index),
    ).toEqual([
      { op: 'deleteRange', tab: 'T', id: 'high' },
      { op: 'deleteRange', tab: 'T', id: 'mid' },
      { op: 'deleteRange', tab: 'T', id: 'it1' },
    ]);
  });
});
