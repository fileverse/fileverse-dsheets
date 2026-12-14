import * as Y from 'yjs';
import { initSheet, createSheetStore, type SheetStore } from './store';
import type { ChangeBatch, TabChunk } from './types';

export const ROOT = 'sheet1';

export type Peer = { doc: Y.Doc; store: SheetStore; batches: ChangeBatch[] };

/** Sends each side the updates it lacks, tagged as a remote origin. */
export function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), 'remote');
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)), 'remote');
}

export function syncAll(peers: Peer[]) {
  for (let round = 0; round < 2; round += 1) {
    for (let i = 0; i < peers.length; i += 1) {
      for (let j = i + 1; j < peers.length; j += 1)
        sync(peers[i].doc, peers[j].doc);
    }
  }
}

/** A sheet with one tab `T` of rows r0.. and columns c0.., opened by `count` peers. */
export function makePeers(
  count: number,
  rows = 5,
  cols = 3,
  now?: () => number,
): Peer[] {
  const seed = new Y.Doc();
  initSheet(seed, ROOT, [
    {
      id: 'T',
      name: 'Sheet1',
      rows: Array.from({ length: rows }, (_, i) => `r${i}`),
      cols: Array.from({ length: cols }, (_, i) => `c${i}`),
    },
  ]);
  const update = Y.encodeStateAsUpdate(seed);
  return Array.from({ length: count }, (_, i) => {
    const doc = new Y.Doc();
    doc.clientID = i + 1;
    Y.applyUpdate(doc, update, 'remote');
    const store = createSheetStore(doc, ROOT, {
      getFingerprint: () => '',
      now,
    });
    const batches: ChangeBatch[] = [];
    store.onChange((batch) => batches.push(batch));
    return { doc, store, batches };
  });
}

export type TabView = {
  rows: string[];
  cols: string[];
  chunks: TabChunk[];
  /** Cell content by display position "row,col". */
  grid: Record<string, unknown>;
};

export async function view(store: SheetStore, tab = 'T'): Promise<TabView> {
  const chunks: TabChunk[] = [];
  await store.readTab(tab, (chunk) => chunks.push(chunk));
  const rows = chunks[0].rows!;
  const cols = chunks[0].cols!;
  const grid: Record<string, unknown> = {};
  for (const chunk of chunks) {
    for (const cell of chunk.cells) {
      if (cell.content)
        grid[`${rows.indexOf(cell.row)},${cols.indexOf(cell.col)}`] =
          cell.content;
    }
  }
  return { rows, cols, chunks, grid };
}
