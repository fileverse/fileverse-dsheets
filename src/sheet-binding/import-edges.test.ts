import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import {
  writeCsvIntoSheet,
  type CsvCell,
} from '../editor/utils/csv-store-import';
import { loadEngineLocale } from './testing/engine-harness';
import { bindEngine, makeBoundPair } from './testing/bound-engines';

beforeAll(loadEngineLocale);

const text = (v: string) => ({ v, m: v, ct: { fa: 'General', t: 'g' } });
const side = { style: 1, color: '#000' };

const plain = (id: string, name: string) => ({
  id,
  name,
  row: 5,
  column: 3,
  order: 0,
  celldata: [{ r: 0, c: 0, v: text('x') }],
});

describe('large imports', () => {
  it('a 135,000-cell CSV written into the shown tab does not throw, and a later edit still reaches the other engine', async () => {
    const { a, b, sync } = await makeBoundPair();
    const cells: CsvCell[] = [];
    for (let r = 0; r < 9000; r += 1)
      for (let c = 0; c < 15; c += 1)
        cells.push({ r, c, v: text(`v${r}_${c}`) });
    expect(() =>
      a.edit((d) => writeCsvIntoSheet(d, cells, {}, 'replace')),
    ).not.toThrow();
    a.edit((d) => updateCell(d, 0, 0, null, 'after'));
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(b.ctx.luckysheetfile[0].data![8999][14]?.v).toBe('v8999_14');
    expect(b.ctx.luckysheetfile[0].data![0][0]?.v).toBe('after');
    expect([...a.events, ...b.events]).toEqual([]);
  }, 120000);

  it('a sheet with 130,000 per-cell border ranges imports, reaches the other engine and survives a reopen', async () => {
    const borderInfo = [];
    for (let r = 0; r < 13000; r += 1)
      for (let c = 0; c < 10; c += 1)
        borderInfo.push({
          rangeType: 'cell',
          value: {
            row_index: r,
            col_index: c,
            l: side,
            r: side,
            t: side,
            b: side,
          },
        });
    const sheet = {
      id: 'bx',
      name: 'Bordered',
      row: 13000,
      column: 10,
      order: 0,
      celldata: [{ r: 0, c: 0, v: text('x') }],
      config: { borderInfo },
    };
    const { a, b, sync } = await makeBoundPair();
    const [added] = a.binding.importSheets([sheet], { replace: false });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(b.doc));
    const reopened = await bindEngine(doc);
    for (const engine of [a, b, reopened]) {
      const shown = engine.ctx.luckysheetfile.find((s) => s.id === added);
      expect(shown?.name).toBe('Bordered');
      expect(shown?.data![0][0]?.v).toBe('x');
    }
  }, 300000);

  it('an import that replaces the workbook with a sheet whose ID a deleted tab had keeps the imported tab under a new ID', async () => {
    const { a, b, sync } = await makeBoundPair();
    a.binding.importSheets([{ ...plain('x1', 'Old') }], { replace: false });
    await a.binding.idle();
    a.binding.importSheets([{ ...plain('x2', 'Mid') }], { replace: true });
    await a.binding.idle();
    const [added] = a.binding.importSheets([{ ...plain('x1', 'New') }], {
      replace: true,
    });
    await a.binding.idle();
    sync();
    await b.binding.idle();
    expect(added).not.toBe('x1');
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(b.doc));
    const reopened = await bindEngine(doc);
    for (const engine of [a, b, reopened]) {
      expect(engine.ctx.luckysheetfile.map((s) => s.name)).toEqual(['New']);
      expect(engine.ctx.luckysheetfile[0].id).toBe(added);
    }
  });
});
