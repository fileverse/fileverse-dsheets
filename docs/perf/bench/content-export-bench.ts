/**
 * Node benchmark for XLSX export from sheet bytes on a 104,000-cell sheet
 * (4,000 rows x 26 columns): the method ddocs.new uses today (a fake workbook
 * over `getArray` handed to `exportToXLSXBytes`) on v1 bytes, against
 * `exportContentToXLSXBytes` on v1 and on v2 bytes.
 *
 * Each case runs in fresh processes. Peak memory is the process's peak
 * resident size after its first export: the export blocks the event loop, so
 * sampling `process.memoryUsage` during it would miss the peak. Time is the
 * median of five later exports in the same process. Both figures are then the
 * median over seven processes. Peak memory depends on when the garbage
 * collector runs, so its lowest and highest values are printed too.
 *
 * Run from the repo root:
 *   npx vite-node docs/perf/bench/content-export-bench.ts
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fromUint8Array, toUint8Array } from 'js-base64';
import * as Y from 'yjs';
import { dumpXlsx } from '../../../src/editor/utils/testing/xlsx-dump';
import { exportContentToXLSXBytes } from '../../../src/editor/utils/xlsx-export-content';
import { exportToXLSXBytes } from '../../../src/editor/utils/xlsx-export-impl';
import { createSheetStore, initSheet } from '../../../src/sheet-store/store';
import { v1Doc, V1_ROOT } from '../../../src/sheet-store/v1/testing-v1';

const ROWS = 4000;
const COLS = 26;
const RUNS = 5;
const PROCESSES = 7;
const SCRIPT = 'docs/perf/bench/content-export-bench.ts';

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

/* eslint-disable @typescript-eslint/no-explicit-any */
/** ddocs.new `buildHeadlessSheetWorkbook`, then the package exporter. */
async function today(content: string) {
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, toUint8Array(content));
  const sheets = ydoc
    .getArray<any>(V1_ROOT)
    .toArray()
    .map((entry) => {
      const raw = entry instanceof Y.Map ? entry.toJSON() : entry;
      const cells = raw.celldata ?? [];
      return {
        ...raw,
        celldata: Array.isArray(cells) ? cells : Object.values(cells),
      };
    });
  const workbook = {
    getAllSheets: () => sheets,
    getWorkbookContext: () => ({ luckysheetfile: sheets }),
  } as any;
  try {
    return await exportToXLSXBytes(
      { current: workbook },
      { current: ydoc },
      V1_ROOT,
    );
  } finally {
    ydoc.destroy();
  }
}

const CASES = {
  'today-v1': today,
  'content-v1': (content: string) => exportContentToXLSXBytes(content, V1_ROOT),
  'content-v2': (content: string) => exportContentToXLSXBytes(content, V1_ROOT),
};
type Case = keyof typeof CASES;

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const peakMb = () => process.resourceUsage().maxRSS / 1024;

async function child(name: Case, dir: string) {
  const content = fs.readFileSync(path.join(dir, `${name}.in`), 'utf8');
  const before = peakMb();
  const first = await CASES[name](content);
  const peak = peakMb();
  const times: number[] = [];
  for (let i = 0; i < RUNS; i += 1) {
    const start = performance.now();
    await CASES[name](content);
    times.push(performance.now() - start);
  }
  fs.writeFileSync(path.join(dir, `${name}.xlsx`), first);
  console.log(
    `RESULT ${JSON.stringify({ ms: median(times), before, peak, size: first.length })}`,
  );
}

async function parent() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsheet-export-bench-'));
  const v1 = fromUint8Array(v1Bytes());
  const inputs: Record<Case, string> = {
    'today-v1': v1,
    'content-v1': v1,
    'content-v2': fromUint8Array(v2Bytes()),
  };
  const outputs: Array<[string, string]> = [];
  try {
    for (const name of Object.keys(CASES) as Case[]) {
      fs.writeFileSync(path.join(dir, `${name}.in`), inputs[name]);
      const results = Array.from({ length: PROCESSES }, () => {
        const out = execFileSync(
          process.execPath,
          ['node_modules/vite-node/vite-node.mjs', SCRIPT],
          { env: { ...process.env, CASE: name, DIR: dir }, encoding: 'utf8' },
        );
        return JSON.parse(out.split('RESULT ')[1].split('\n')[0]);
      });
      const of = (key: string) => median(results.map((r) => r[key]));
      const peaks = results.map((r) => r.peak);
      console.log(
        `${name.padEnd(11)} ${ROWS * COLS} cells  ${of('ms').toFixed(0)} ms  ` +
          `peak RSS ${of('peak').toFixed(0)} MB ` +
          `[${Math.min(...peaks).toFixed(0)}-${Math.max(...peaks).toFixed(0)}] ` +
          `(${of('before').toFixed(0)} MB before the export)  ` +
          `file ${(of('size') / 1e6).toFixed(2)} MB`,
      );
      const dump = await dumpXlsx(
        fs.readFileSync(path.join(dir, `${name}.xlsx`)),
      );
      const cells = dump.sheets[0].cells as Record<string, any>;
      if (cells.Z4000?.value !== 'r3999c25')
        throw new Error(`${name}: unexpected ${JSON.stringify(cells.Z4000)}`);
      outputs.push([name, JSON.stringify(cells)]);
    }
    for (const [name, cells] of outputs)
      console.log(`${name} cells equal today's: ${cells === outputs[0][1]}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.env.CASE)
  await child(process.env.CASE as Case, process.env.DIR as string);
else await parent();
