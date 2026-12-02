import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { inspectDsheetContent } from '../content';
import { readDsheetSheets } from '../content-read';
import {
  V1_ROOT,
  emptyDocBytes,
  filledV1,
  format3,
  mapsOnly,
  withoutBase,
} from './testing/fixtures';
import { RICH_ROOT, richMigrated, richV1 } from './testing/rich-fixtures';

async function read(content: Uint8Array | string, root = V1_ROOT) {
  const out = await readDsheetSheets(content, root);
  if (!out.ok) throw new Error(out.reason);
  return out;
}

/** v1 bytes whose sheet array holds `entries` under the root `a`. */
function arrayOf(...entries: unknown[]) {
  const doc = new Y.Doc();
  doc.getArray('a').push(entries);
  return Y.encodeStateAsUpdate(doc);
}

describe('readDsheetSheets of v1 bytes', () => {
  it('returns the sheets as stored, with celldata as an array', async () => {
    const out = await read(filledV1());
    expect(out.format).toBe(1);
    expect(out.sheets).toEqual([
      {
        id: 's1',
        name: 'Sheet1',
        celldata: [{ r: 0, c: 0, v: { v: 1, m: '1' } }],
      },
    ]);
    expect(out.definedNames).toEqual([
      {
        id: 'n1',
        name: 'Total',
        sheetId: 's1',
        range: { row: [0, 0], column: [0, 0] },
        scope: 'workbook',
      },
    ]);
  });

  it('expands interned data validation', async () => {
    const [sheet] = (await read(richV1(), RICH_ROOT)).sheets;
    const validation = sheet.dataVerification as Record<string, unknown>;
    expect(validation['6_0']).toMatchObject({ type: 'dropdown' });
    expect(validation['6_1']).toEqual(validation['6_0']);
    expect(validation['7_0']).toMatchObject({ type: 'checkbox' });
  });

  it('takes a plain sheet object, and gives a sheet without cells none', async () => {
    const out = await read(arrayOf({ id: 'p', name: 'Plain' }), 'a');
    expect(out.sheets).toEqual([{ id: 'p', name: 'Plain', celldata: [] }]);
    expect(out.definedNames).toEqual([]);
  });

  it('keeps a celldata array as it is', async () => {
    const celldata = [{ r: 1, c: 1, v: { v: 2 } }];
    const out = await read(arrayOf({ id: 'p', celldata }), 'a');
    expect(out.sheets[0].celldata).toEqual(celldata);
  });

  it.each([
    ['an entry that is not a sheet', arrayOf(1)],
    ['an entry that is a list', arrayOf([1])],
    ['celldata that is neither', arrayOf({ id: 'p', celldata: 'x' })],
    ['one bad entry after a good one', arrayOf({ id: 'p' }, null)],
  ])('is invalid for %s', async (_, content) => {
    expect(await readDsheetSheets(content, 'a')).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it.each([
    ['invalid', 'bm90LXlqcw==', V1_ROOT],
    ['invalid', withoutBase().adds, V1_ROOT],
    ['invalid', withoutBase().deletes, V1_ROOT],
    ['empty', emptyDocBytes(), V1_ROOT],
    ['empty', mapsOnly(), V1_ROOT],
    ['no-such-root', filledV1(), 'other'],
    ['unsupported-format', format3(), V1_ROOT],
  ])('reports %s', async (reason, content, root) => {
    expect(await readDsheetSheets(content, root)).toEqual({
      ok: false,
      reason,
    });
  });

  it('has a rich fixture that also migrates to v2', () => {
    expect(inspectDsheetContent(richMigrated())).toEqual({
      status: 'ok',
      roots: [{ root: RICH_ROOT, format: 2, hasContent: true }],
    });
  });

  it('leaves its input alone', async () => {
    const input = richV1();
    const copy = input.slice();
    await read(input, RICH_ROOT);
    expect(input).toEqual(copy);
  });
});
