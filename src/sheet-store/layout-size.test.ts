import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { initSheet, createSheetStore } from './store';
import { newColId, newRowId, newTabId } from './ids';

const ROWS = 200;
const COLS = 20;

/** Raw bytes of the update that holds a tab of ROWS x COLS cells. */
async function rawBytes(root: string, tab: string): Promise<number> {
  const doc = new Y.Doc();
  const rows = Array.from({ length: ROWS }, newRowId);
  const cols = Array.from({ length: COLS }, newColId);
  initSheet(doc, root, [{ id: tab, name: 'Sheet1', rows, cols }]);
  const store = createSheetStore(doc, root, { getFingerprint: () => '' });
  store.apply([
    {
      op: 'setCells',
      tab,
      cells: rows.flatMap((row, r) =>
        cols.map((col, c) => ({
          row,
          col,
          content: { v: r * COLS + c, m: String(r * COLS + c) },
        })),
      ),
    },
  ]);
  return Y.encodeStateAsUpdate(doc).byteLength;
}

describe('store layout size', () => {
  it('a cell costs the same raw bytes whatever the root key is', async () => {
    const longRoot = 'dsheet-3f2b8c1e-5d4a-4b7e-9c10-6a1d2e3f4a5b';
    const tab = newTabId();
    const long = await rawBytes(
      longRoot,
      'c8f28425-aebd-4a01-bcde-4dd1de410bfa',
    );
    const short = await rawBytes(longRoot, tab);
    const shortRoot = await rawBytes('sheet', tab);
    expect(short).toBeLessThan(long);
    // Cells no longer carry the root; only the few workbook entries do.
    expect(short - shortRoot).toBeLessThan(1000);
    expect(short / (ROWS * COLS)).toBeLessThan(62);
  });
});
