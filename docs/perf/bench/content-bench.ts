/**
 * Node benchmark for `inspectDsheetContent` on a 104,000-cell sheet
 * (4,000 rows x 26 columns), against the method ddocs.new uses today to ask
 * whether a sheet has content: apply the update, then `toJSON` every array
 * root. dsheets.new's current check is a length test on the base64 string, so
 * it is not comparable work and is left out.
 *
 * Run from the repo root:
 *   npx vite-node docs/perf/bench/content-bench.ts
 */
import { fromUint8Array, toUint8Array } from 'js-base64';
import * as Y from 'yjs';
import { inspectDsheetContent } from '../../../src/content';
import { createSheetStore, initSheet } from '../../../src/sheet-store/store';
import { v1Doc, V1_ROOT } from '../../../src/sheet-store/v1/testing-v1';

const ROWS = 4000;
const COLS = 26;
const RUNS = 5;

const value = (r: number, c: number) => ({ v: `r${r}c${c}`, m: `r${r}c${c}` });

function v1Bytes() {
  const cells: Array<[number, number, unknown]> = [];
  for (let r = 0; r < ROWS; r += 1)
    for (let c = 0; c < COLS; c += 1) cells.push([r, c, value(r, c)]);
  return Y.encodeStateAsUpdate(v1Doc([{ id: 's1', name: 'Sheet1', cells }]));
}

function v2Bytes() {
  const doc = new Y.Doc();
  const rows = Array.from({ length: ROWS }, (_, i) => `r${i}`);
  const cols = Array.from({ length: COLS }, (_, i) => `c${i}`);
  initSheet(doc, V1_ROOT, [{ id: 'T', name: 'Sheet1', rows, cols }]);
  const store = createSheetStore(doc, V1_ROOT, { getFingerprint: () => '' });
  store.apply([
    {
      op: 'setCells',
      tab: 'T',
      cells: rows.flatMap((row, r) =>
        cols.map((col, c) => ({ row, col, content: value(r, c) })),
      ),
    },
  ]);
  store.destroy();
  return Y.encodeStateAsUpdate(doc);
}

/** The reading half of ddocs.new `getYjsSheetUpdateData`. */
function arrayRootsAsJson(content: string) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, toUint8Array(content));
  const arrays = [...doc.share].flatMap(([name, type]) =>
    type._start != null && type._map.size === 0 ? [name] : [],
  );
  const data = arrays.flatMap((name) => doc.getArray(name).toJSON());
  doc.destroy();
  return data;
}

function median(run: () => void) {
  run(); // warm up
  const times = Array.from({ length: RUNS }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  });
  return times.sort((a, b) => a - b)[Math.floor(RUNS / 2)];
}

for (const [format, bytes] of [
  ['v1', v1Bytes()],
  ['v2', v2Bytes()],
] as const) {
  const content = fromUint8Array(bytes);
  const result = inspectDsheetContent(content);
  if (result.status !== 'ok' || !result.roots[0].hasContent)
    throw new Error(`${format}: unexpected ${JSON.stringify(result)}`);
  console.log(
    `${format}  ${ROWS * COLS} cells  ${(bytes.length / 1e6).toFixed(2)} MB  ` +
      `inspectDsheetContent ${median(() => inspectDsheetContent(content)).toFixed(1)} ms  ` +
      `toJSON of array roots ${median(() => arrayRootsAsJson(content)).toFixed(1)} ms`,
  );
}
