/* eslint-disable @typescript-eslint/no-explicit-any */
// XLSX export from sheet bytes, v1 or v2, with no editor mounted. No toasts:
// a host reports a rejected export itself.
import type { DsheetContent } from '../../content/decode';
import { readDsheetSheets } from '../../content/read';
import type { Sheet } from '../../sheet-engine/core/types';
import { buildWorkbookFile } from './xlsx-build';

/** A cell the engine holds only to mark a merge; a stored v1 sheet lists none. */
const onlyMerged = (v: object) => Object.keys(v).every((key) => key === 'mc');

/**
 * A v2 sheet is read with its cells in `data` only, and the builder writes
 * number formats from `celldata`.
 */
const withCelldata = (sheet: Sheet): Sheet => ({
  ...sheet,
  celldata: (sheet.data ?? []).flatMap((row, r) =>
    row.flatMap((v, c) => (v == null || onlyMerged(v) ? [] : [{ r, c, v }])),
  ),
});

async function buildFromContent(content: DsheetContent, root: string) {
  const read = await readDsheetSheets(content, root);
  if (!read.ok) throw new Error(`dsheet export: ${read.reason}`);
  return buildWorkbookFile(
    {
      sheets: read.format === 1 ? read.sheets : read.sheets.map(withCelldata),
      definedNames: read.definedNames,
    },
    'xlsx',
  );
}

/** The XLSX file of the sheet at `root`; rejects when the bytes cannot be read. */
export async function exportContentToXLSXBytes(
  content: DsheetContent,
  root: string,
): Promise<Uint8Array> {
  return (await buildFromContent(content, root)).data;
}

/** Downloads the sheet at `root` as XLSX, named by its document title. */
export async function exportContentToXLSX(
  content: DsheetContent,
  root: string,
  getDocumentTitle?: (root: string) => Promise<string>,
): Promise<void> {
  const file = await buildFromContent(content, root);
  const title = (await getDocumentTitle?.(root)) || 'Untitled';
  const blob = new Blob([file.data as BlobPart], { type: file.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title}.${file.extension}`;
  a.click();
  URL.revokeObjectURL(url);
}
