import { beforeAll, describe, expect, it } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { setCellValue } from '../sheet-engine/core/api/cell';
import type { Context } from '../sheet-engine/core/context';
import type { TabChunk } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  makeRelayedPair,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);

const set = (r: number, c: number, text: string) => (d: Context) =>
  updateCell(d, r, c, null, text);

const shown = (engine: BoundEngine, r: number, c: number) =>
  engine.ctx.luckysheetfile[0].data?.[r]?.[c]?.v ?? null;

async function stored(engine: BoundEngine, row: string, col: string) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(TAB, (chunk) => chunks.push(chunk));
  return (
    chunks
      .flatMap((chunk) => chunk.cells)
      .find((x) => x.row === row && x.col === col)?.result?.v ?? null
  );
}

/** This client's own result writes. */
const writes = (engine: BoundEngine) =>
  engine.batches.filter((batch) => batch.origin === 'results').length;

/** What the editor does when a data block's fetch returns one value: it sets the formula cell's value through the Workbook API. */
const land = (r: number, c: number, value: number) => (d: Context) => {
  const cell = d.luckysheetfile[0].data![r][c]!;
  setCellValue(d, r, c, { ...cell, v: value, m: String(value) } as never, null);
};

describe('network results', () => {
  it("a fetched value lands as its formula cell's result outside undo history; the collaborator shows it, does not recompute it, and writes nothing", async () => {
    const pair = await makeRelayedPair();
    const { a, b, toA, toB } = pair;
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=A1*2'));
    a.binding.writeDataBlocks(TAB, {
      '0_2': { row: 0, column: 2, rowRefrenced: [0], columnRefrenced: [0] },
    });
    await a.binding.idle();
    toB.all();
    await b.binding.idle();
    const history = a.ctx.storeHistory;
    a.edit(land(0, 2, 42));
    await a.binding.idle();
    expect(a.ctx.storeHistory).toEqual(history);
    expect(await stored(a, 'r0', 'c2')).toBe(42);
    toB.all();
    await b.binding.idle();
    expect(shown(b, 0, 2)).toBe(42);
    const before = writes(b);
    b.binding.flushRepairs();
    expect(writes(b)).toBe(before);
    a.edit(set(0, 0, '3'));
    await a.binding.idle();
    toB.next();
    await b.binding.idle();
    expect(shown(b, 0, 2)).toBe(42);
    b.binding.flushRepairs();
    expect(writes(b)).toBe(before);
    toA.all();
  });
});
