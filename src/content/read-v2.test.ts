import { toUint8Array } from 'js-base64';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { moveDsheetToRoot } from '../content';
import { readDsheetSheets } from '../content-read';
import { SheetBinding } from '../sheet-binding/binding';
import { createSheetStore, initSheet } from '../sheet-store/store';
import type { Command } from '../sheet-store/types';
import { V1_ROOT, filledV1, filledV2, v2Doc } from './testing/fixtures';
import { RICH_ROOT, richMigrated } from './testing/rich-fixtures';

async function read(content: Uint8Array, root = V1_ROOT) {
  const out = await readDsheetSheets(content, root);
  if (!out.ok) throw new Error(out.reason);
  return out;
}

const load = (update: Uint8Array) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  return doc;
};

const open = (doc: Y.Doc, root = V1_ROOT) =>
  createSheetStore(doc, root, { getFingerprint: () => '' });

/** Bytes of a new v2 sheet with two tabs, after `commands`. */
function written(commands: Command[]) {
  const doc = new Y.Doc();
  initSheet(doc, V1_ROOT, [
    { id: 'T', name: 'One', rows: ['r0', 'r1'], cols: ['c0', 'c1'] },
    { id: 'U', name: 'Two', rows: ['u0'], cols: ['v0'] },
  ]);
  const store = open(doc);
  store.apply(commands);
  store.destroy();
  return Y.encodeStateAsUpdate(doc);
}

describe('readDsheetSheets of v2 bytes', () => {
  it('returns what a mounted binding loads, with the names', async () => {
    const binding = new SheetBinding(open(load(richMigrated()), RICH_ROOT));
    const mounted = await binding.load();
    const out = await read(richMigrated(), RICH_ROOT);
    expect(out.format).toBe(2);
    expect(out.sheets).toEqual(mounted);
    expect(out.definedNames).toEqual([
      {
        id: 'n1',
        name: 'Total',
        sheetId: 's1',
        range: { row: [2, 2], column: [0, 0] },
        scope: 'workbook',
      },
    ]);
    binding.destroy();
  });

  it('leaves out a deleted row and a deleted tab', async () => {
    const out = await read(
      written([
        {
          op: 'setCells',
          tab: 'T',
          cells: [
            { row: 'r0', col: 'c0', content: { v: 'gone', m: 'gone' } },
            { row: 'r1', col: 'c0', content: { v: 'kept', m: 'kept' } },
          ],
        },
        { op: 'delete', tab: 'T', axis: 'rows', ids: ['r0'] },
        { op: 'deleteTab', tab: 'U' },
      ]),
    );
    expect(out.sheets.map((s) => s.name)).toEqual(['One']);
    expect(out.sheets[0].data).toHaveLength(1);
    expect(out.sheets[0].data?.[0][0]).toMatchObject({ v: 'kept' });
    expect(JSON.stringify(out.sheets)).not.toContain('gone');
  });

  it('keeps a formula with no stored result uncomputed', async () => {
    const [sheet] = (await read(richMigrated(), RICH_ROOT)).sheets;
    const cell = sheet.data?.[2][1];
    expect(cell?.f).toBe('=A1*10');
    expect(cell?.v ?? null).toBeNull();
  });

  it.each([
    ['filled v1', filledV1],
    ['filled v2', filledV2],
    ['migrated', richMigrated],
  ])('reads a moved %s sheet the same as its source', async (_, make) => {
    const input = make();
    const moved = moveDsheetToRoot(input, V1_ROOT, 'sheet');
    if (!moved.ok) throw new Error(moved.reason);
    expect(await read(toUint8Array(moved.content), 'sheet')).toEqual(
      await read(input),
    );
  });

  it('is invalid for a sheet it cannot read', async () => {
    const doc = v2Doc(V1_ROOT, true);
    doc.getMap('t/T/merges').set('broken', null);
    doc.getMap('t/T/merges').set('other', null);
    expect(await readDsheetSheets(Y.encodeStateAsUpdate(doc), V1_ROOT)).toEqual(
      { ok: false, reason: 'invalid' },
    );
  });

  it('is empty when no tab is left', async () => {
    const doc = new Y.Doc();
    doc.getMap(`${V1_ROOT}/meta`).set('format', 2);
    expect(await readDsheetSheets(Y.encodeStateAsUpdate(doc), V1_ROOT)).toEqual(
      { ok: false, reason: 'empty' },
    );
  });

  it('leaves its input alone', async () => {
    const input = richMigrated();
    const copy = input.slice();
    await read(input, RICH_ROOT);
    expect(input).toEqual(copy);
  });
});
