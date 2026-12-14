import * as Y from 'yjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { insertRowCol } from '../sheet-engine/core/modules/rowcol';
import { sortSelection } from '../sheet-engine/core/modules/sort';
import { insertImage } from '../sheet-engine/core/modules/image';
import { copySheet } from '../sheet-engine/core/api/sheet';
import { setActiveAxisIds } from '../sheet-engine/core/utils/axis-ids';
import type { Context } from '../sheet-engine/core/context';
import { createSheetStore } from '../sheet-store';
import { loadEngineLocale, produceRecipe } from './testing/engine-harness';
import { toStoreContent } from './engine-cell';
import { PositionIndex } from './position-index';
import {
  ROOT,
  TAB,
  bindEngine,
  newSheetDocs,
  sync,
  type BoundEngine,
} from './testing/bound-engines';

// Run with: BENCH=1 NODE_OPTIONS=--expose-gc npx vitest run src/sheet-binding/binding.bench.test.ts
// (1M cells: add COLS=125 and --max-old-space-size=8192; the four-tab part is skipped above 200k cells).
// One JSON line per measurement (Node, no rendering). "engine only" runs the
// same recipe on an unbound engine holding the same cells, so the difference
// is what the binding and the store add. Heap rows need --expose-gc.

const ROWS = Number(process.env.ROWS ?? 8_000);
const COLS = Number(process.env.COLS ?? 13);
const FORMULAS = Number(process.env.FORMULAS ?? 1_000);

const g = globalThis as { window?: unknown };

beforeAll(() => {
  loadEngineLocale();
  // The image insert reads the browser's user agent.
  if (!('window' in g)) g.window = { navigator: { userAgent: 'bench' } };
});

const ms = async (fn: () => unknown | Promise<unknown>) => {
  const start = performance.now();
  await fn();
  return Math.round((performance.now() - start) * 10) / 10;
};

const report = (what: string, value: number, unit = 'ms') =>
  console.log(JSON.stringify({ bench: what, value, unit }));

const gc = (globalThis as { gc?: () => void }).gc;

/** Heap in use after a full collection, in MB; NaN without --expose-gc. */
const heap = () => {
  if (!gc) return Number.NaN;
  gc();
  gc();
  return Math.round(process.memoryUsage().heapUsed / 1e5) / 10;
};

/** Writes the cells as an engine edit would: formulas as tokens, so the store moves them with their rows. */
function seed(doc: Y.Doc) {
  const store = createSheetStore(doc, ROOT, { getFingerprint: () => '' });
  const index = new PositionIndex();
  index.setOrder(
    TAB,
    'rows',
    Array.from({ length: ROWS }, (_, i) => `r${i}`),
  );
  index.setOrder(
    TAB,
    'cols',
    Array.from({ length: COLS }, (_, i) => `c${i}`),
  );
  const resolver = index.resolver([{ id: TAB, name: 'Sheet1' }]);
  for (let start = 0; start < ROWS; start += 1_000) {
    const cells = [];
    for (let r = start; r < start + 1_000; r += 1)
      for (let c = 0; c < COLS; c += 1) {
        const content =
          c === COLS - 1 && r < FORMULAS
            ? toStoreContent({ f: `=A${r + 1}*2` }, TAB, resolver)
            : { v: r * COLS + c, ct: { fa: 'General', t: 'n' } };
        cells.push({ row: `r${r}`, col: `c${c}`, content });
      }
    store.apply([{ op: 'setCells', tab: TAB, cells }] as never);
  }
  store.destroy();
}

describe.skipIf(!process.env.BENCH)(
  'binding at 104k cells (8,000 rows by 13; the engine caps a tab at 10,000 rows)',
  () => {
    it('measures load, edits, structure, sort, self-check, copies and memory', async () => {
      const heapEmpty = heap();
      const [docA, docB, docC] = newSheetDocs(ROWS, COLS, 3);
      seed(docA);
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
      Y.applyUpdate(docC, Y.encodeStateAsUpdate(docA));
      const size = () => Y.encodeStateAsUpdate(docA).length / 1e6;
      report('doc size', size(), 'MB');
      const heapDocs = heap();
      report('heap of one doc (of three)', (heapDocs - heapEmpty) / 3, 'MB');
      let a!: BoundEngine;
      report(
        'open (store read + engine build)',
        await ms(async () => {
          a = await bindEngine(docA);
        }),
      );
      report('heap added by one bound engine', heap() - heapDocs, 'MB');
      const b = await bindEngine(docB);
      const unbound = await bindEngine(docC);
      unbound.binding.destroy();
      let alone = unbound.ctx;
      const both = async (
        what: string,
        recipe: (d: Context) => void,
        collaborator = true,
      ) => {
        report(
          `${what}: engine only`,
          await ms(() => {
            setActiveAxisIds(unbound.binding.idPool());
            try {
              [alone] = produceRecipe(alone, recipe);
            } finally {
              setActiveAxisIds(null);
            }
          }),
        );
        report(
          `${what}: bound`,
          await ms(async () => {
            a.edit(recipe);
            await a.binding.idle();
          }),
        );
        if (collaborator)
          report(
            `${what}: collaborator applies it`,
            await ms(async () => {
              sync(docA, docB);
              await b.binding.idle();
            }),
          );
      };
      await both(
        'edit of a cell no formula reads',
        (d) => updateCell(d, 5_000, 0, null, '7'),
        false,
      );
      await both('edit of a cell one formula reads', (d) =>
        updateCell(d, 10, 0, null, '7'),
      );
      await both('row insert near the top', (d) =>
        insertRowCol(d, {
          type: 'row',
          index: 1,
          count: 1,
          direction: 'lefttop',
          id: TAB,
        } as never),
      );
      await both('sort of 4,000 whole rows', (d) => {
        d.luckysheet_select_save = [
          {
            row: [2, 4_001],
            column: [0, COLS - 1],
            row_focus: 2,
            column_focus: 0,
          } as never,
        ];
        sortSelection(d, false, 0);
      });
      let found: number | null = -1;
      report(
        'self-check of the tab',
        await ms(async () => {
          found = await a.binding.selfCheck();
        }),
      );
      expect(found).toBe(0);
      report(
        'publish (store snapshot)',
        await ms(async () => {
          await a.store.snapshot();
        }),
      );
      let before = size();
      await both('copy of the tab', (d) => copySheet(d, TAB));
      report('doc growth from the copy', size() - before, 'MB');
      const picture = `data:image/png;base64,${'A'.repeat(1_000_000)}`;
      before = size();
      await both('insert of a 1 MB pasted picture', (d) => {
        d.luckysheet_select_save = [
          {
            row: [0, 0],
            column: [0, 0],
            row_focus: 0,
            column_focus: 0,
          } as never,
        ];
        insertImage(d, {
          src: picture,
          width: 200,
          height: 100,
        } as HTMLImageElement);
      });
      report('doc growth from the picture', size() - before, 'MB');
      if (ROWS * COLS > 200_000) return;
      for (let i = 0; i < 2; i += 1) a.edit((d) => copySheet(d, TAB));
      await a.binding.idle();
      sync(docA, docB);
      await b.binding.idle();
      report('doc size with four dense tabs', size(), 'MB');
      const heapBeforeD = heap();
      const docD = new Y.Doc();
      Y.applyUpdate(docD, Y.encodeStateAsUpdate(docA));
      const heapDocD = heap();
      report(
        'heap of a doc with four dense tabs',
        heapDocD - heapBeforeD,
        'MB',
      );
      let d!: BoundEngine;
      report(
        'open of a doc with four dense tabs',
        await ms(async () => {
          d = await bindEngine(docD);
        }),
      );
      report('heap added by its bound engine', heap() - heapDocD, 'MB');
      void d;
    }, 600_000);
  },
);
