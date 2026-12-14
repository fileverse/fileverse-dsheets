/**
 * Node benchmark for the sheet store at 100k cells (4,000 rows x 25 columns).
 *
 * Run from the repo root:
 *   npx vite-node docs/perf/bench/sheet-store-bench.ts
 *   npx vite-node docs/perf/bench/sheet-store-bench.ts -- --rows=40000
 */
import * as Y from 'yjs';
import { createSheetStore, initSheet } from '../../../src/sheet-store/store';
import type { TabChunk } from '../../../src/sheet-store/types';

const arg = (name: string, fallback: number) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split('=')[1]) : fallback;
};
const ROWS = arg('rows', 4000);
const COLS = 25;
const ROOT = 'bench';

const time = <T>(fn: () => T): [T, number] => {
  const start = performance.now();
  const out = fn();
  return [out, performance.now() - start];
};

function build() {
  const doc = new Y.Doc();
  const rows = Array.from({ length: ROWS }, (_, i) => `r${i}`);
  const cols = Array.from({ length: COLS }, (_, i) => `c${i}`);
  initSheet(doc, ROOT, [{ id: 'T', name: 'Sheet1', rows, cols }]);
  const store = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
  const cells = [];
  for (const row of rows)
    for (const col of cols)
      cells.push({
        row,
        col,
        content: { v: `${row}${col}`, m: `${row}${col}` },
      });
  store.apply([{ op: 'setCells', tab: 'T', cells }]);
  return { doc, store, rows };
}

async function main() {
  const results: Array<[string, string]> = [];
  const { doc, store, rows } = build();
  const update = Y.encodeStateAsUpdate(doc);
  results.push(['document size', `${(update.byteLength / 1e6).toFixed(2)} MB`]);

  const [, load] = time(() => {
    const d = new Y.Doc();
    Y.applyUpdate(d, update);
    return d;
  });
  results.push(['load the document', `${load.toFixed(0)} ms`]);

  const fresh = new Y.Doc();
  Y.applyUpdate(fresh, update);
  const [opened, open] = time(() =>
    createSheetStore(fresh, ROOT, { getFingerprint: () => '' }),
  );
  results.push(['create the store', `${open.toFixed(1)} ms`]);
  const chunks: TabChunk[] = [];
  const [, read] = time(() => opened.readTab('T', (c) => chunks.push(c)));
  results.push(['read the tab (all chunks)', `${read.toFixed(1)} ms`]);

  const sizeOf = (fn: () => void) => {
    const before = Y.encodeStateVector(doc);
    const [, ms] = time(fn);
    return [ms, Y.encodeStateAsUpdate(doc, before).byteLength] as const;
  };
  const [insertMs, insertBytes] = sizeOf(() =>
    store.apply([
      { op: 'insert', tab: 'T', axis: 'rows', after: rows[4], ids: ['new1'] },
    ]),
  );
  results.push([
    'insert one row near the top',
    `${insertMs.toFixed(1)} ms, ${insertBytes} bytes`,
  ]);
  let order: string[] = [];
  await store.readTab('T', (c) => (order = c.rows ?? order), {
    chunkRows: 1e9,
  });
  const [sortMs, sortBytes] = sizeOf(() =>
    store.apply([
      { op: 'sort', tab: 'T', axis: 'rows', orderedIds: [...order].reverse() },
    ]),
  );
  results.push([
    `sort ${ROWS} rows`,
    `${sortMs.toFixed(1)} ms, ${(sortBytes / 1e3).toFixed(0)} KB`,
  ]);
  const [editMs, editBytes] = sizeOf(() =>
    store.apply([
      {
        op: 'setCells',
        tab: 'T',
        cells: [{ row: rows[100], col: 'c3', content: { v: 1, m: '1' } }],
      },
    ]),
  );
  results.push([
    'type one cell',
    `${editMs.toFixed(2)} ms, ${editBytes} bytes`,
  ]);

  const peer = new Y.Doc();
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
  const peerStore = createSheetStore(peer, ROOT, { getFingerprint: () => '' });
  let received = 0;
  peerStore.onChange(() => (received += 1));
  const before = Y.encodeStateVector(doc);
  store.apply([
    {
      op: 'setCells',
      tab: 'T',
      cells: [{ row: rows[200], col: 'c4', content: { v: 2 } }],
    },
  ]);
  const remote = Y.encodeStateAsUpdate(doc, before);
  const [, applyMs] = time(() => Y.applyUpdate(peer, remote, 'remote'));
  results.push([
    "apply a collaborator's cell edit (to batch)",
    `${applyMs.toFixed(2)} ms, ${received} batch`,
  ]);

  const [, snapMs] = time(() => store.snapshot());
  results.push(['snapshot (encode)', `${snapMs.toFixed(0)} ms`]);

  console.log(`sheet store, ${ROWS} x ${COLS} = ${ROWS * COLS} cells`);
  for (const [label, value] of results)
    console.log(`  ${label.padEnd(44)} ${value}`);
}

void main();
