import * as Y from 'yjs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { updateCell } from '../sheet-engine/core/modules/cell';
import { addSheet, deleteSheet } from '../sheet-engine/core/modules/sheet';
import {
  addDefinedName,
  updateDefinedName,
} from '../sheet-engine/core/modules/namedRanges';
import type { Context } from '../sheet-engine/core/context';
import type { TabChunk } from '../sheet-store';
import { loadEngineLocale } from './testing/engine-harness';
import {
  TAB,
  bindEngine,
  makeRelayedPair,
  newSheetDocs,
  relay,
  type BoundEngine,
} from './testing/bound-engines';

beforeAll(loadEngineLocale);
afterEach(() => {
  vi.useRealTimers();
});

const set =
  (r: number, c: number, text: string, tab?: string) => (d: Context) => {
    if (tab && d.currentSheetId !== tab) {
      const was = d.currentSheetId;
      d.currentSheetId = tab;
      updateCell(d, r, c, null, text);
      d.currentSheetId = was;
      return;
    }
    updateCell(d, r, c, null, text);
  };

const shown = (engine: BoundEngine, r: number, c: number, tab = TAB) =>
  engine.ctx.luckysheetfile.find((s) => s.id === tab)!.data?.[r]?.[c]?.v ??
  null;

async function stored(engine: BoundEngine, r: number, c: number, tab = TAB) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(tab, (chunk) => chunks.push(chunk));
  const rows = engine.ctx.luckysheetfile.find((s) => s.id === tab)!.rowIds!;
  const cols = engine.ctx.luckysheetfile.find((s) => s.id === tab)!.colIds!;
  const cell = chunks
    .flatMap((chunk) => chunk.cells)
    .find((x) => x.row === rows[r] && x.col === cols[c]);
  return cell?.result?.v ?? null;
}

const resultWrites = (engine: BoundEngine) =>
  engine.batches.filter(
    (batch) =>
      batch.origin === 'results' &&
      batch.maps.some((change) => change.type === 'results'),
  ).length;

type Pair = Awaited<ReturnType<typeof makeRelayedPair>>;

/** Delivers everything both ways until nothing is left, flushing repairs in between. */
async function settle({ a, b, toA, toB }: Pair) {
  for (let i = 0; i < 4; i += 1) {
    toB.all();
    await b.binding.idle();
    toA.all();
    await a.binding.idle();
    a.binding.flushRepairs();
    b.binding.flushRepairs();
  }
  toB.all();
  toA.all();
  await a.binding.idle();
  await b.binding.idle();
}

describe("recalculation after a collaborator's change", () => {
  for (const order of ['theirs first', 'ours first', 'interleaved'] as const)
    it(`two collaborators changing two inputs of one formula at once leave its right value on both engines and in the store (${order})`, async () => {
      const pair = await makeRelayedPair();
      const { a, b, toA, toB } = pair;
      a.edit(set(0, 0, '1'));
      a.edit(set(1, 0, '2'));
      a.edit(set(0, 2, '=A1+A2'));
      await settle(pair);
      expect(shown(b, 0, 2)).toBe(3);
      a.edit(set(0, 0, '10'));
      b.edit(set(1, 0, '20'));
      await a.binding.idle();
      await b.binding.idle();
      expect(toB.pending()).toBeGreaterThan(1);
      if (order === 'theirs first') {
        toB.all();
        await b.binding.idle();
        toA.all();
      } else if (order === 'ours first') {
        toA.all();
        await a.binding.idle();
        toB.all();
      } else {
        toB.next();
        toA.next();
        await a.binding.idle();
        await b.binding.idle();
        toB.all();
        toA.all();
      }
      await a.binding.idle();
      await b.binding.idle();
      await settle(pair);
      for (const engine of [a, b]) {
        expect(shown(engine, 0, 2)).toBe(30);
        expect(await stored(engine, 0, 2)).toBe(30);
      }
      expect([...a.events, ...b.events]).toEqual([]);
    });

  it("a collaborator's formula shows its value here before its result arrives", async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    a.edit(set(0, 0, '4'));
    await settle(pair);
    a.edit(set(1, 2, '=A1*2'));
    await a.binding.idle();
    expect(toB.pending()).toBe(2);
    toB.next();
    await b.binding.idle();
    expect(shown(b, 1, 2)).toBe(8);
  });

  it("a formula on a tab this client does not show follows a collaborator's change to the cell it reads, and this client's own undo of it", async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    a.edit(set(0, 0, '5'));
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.edit((d) => {
      d.currentSheetId = TAB;
    });
    a.edit(set(0, 0, '=Sheet1!A1*3', 't2'));
    await settle(pair);
    expect(shown(b, 0, 0, 't2')).toBe(15);
    a.edit(set(0, 0, '6'));
    await a.binding.idle();
    expect(shown(a, 0, 0, 't2')).toBe(18);
    toB.next();
    await b.binding.idle();
    expect(b.ctx.currentSheetId).toBe(TAB);
    expect(shown(b, 0, 0, 't2')).toBe(18);
    a.binding.undo();
    await a.binding.idle();
    expect(shown(a, 0, 0, 't2')).toBe(15);
    expect(await stored(a, 0, 0, 't2')).toBe(15);
  });

  it('a results-only update from a collaborator makes this client recalculate and write nothing', async () => {
    const pair = await makeRelayedPair();
    const { a, b, toA, toB } = pair;
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=A1*2'));
    await settle(pair);
    a.edit(set(0, 0, '7'));
    await a.binding.idle();
    toB.next();
    await b.binding.idle();
    b.binding.flushRepairs();
    const written = resultWrites(b);
    toB.all();
    await b.binding.idle();
    b.binding.flushRepairs();
    expect(resultWrites(b)).toBe(written);
    const fromA = resultWrites(a);
    toA.all();
    await a.binding.idle();
    a.binding.flushRepairs();
    expect(resultWrites(a)).toBe(fromA);
    expect(await stored(a, 0, 2)).toBe(14);
  });

  it('a formula a collaborator types naming a tab this client deletes at once shows #REF! on both, and #REF! is stored', async () => {
    const pair = await makeRelayedPair();
    const { a, b } = pair;
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.edit(set(0, 0, '5', 't2'));
    a.edit((d) => {
      d.currentSheetId = TAB;
    });
    await settle(pair);
    a.edit((d) => deleteSheet(d, 't2'));
    b.edit(set(0, 2, '=Sheet2!A1'));
    await a.binding.idle();
    await b.binding.idle();
    expect(shown(b, 0, 2)).toBe(5);
    await settle(pair);
    for (const engine of [a, b]) {
      expect(shown(engine, 0, 2)).toBe('#REF!');
      expect(await stored(engine, 0, 2)).toBe('#REF!');
    }
  });

  it("a data block's cell keeps its stored result when a collaborator changes a cell it reads, and nothing is written for it", async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    a.edit(set(0, 0, '3'));
    a.edit(set(1, 1, '=A1*2'));
    await a.binding.idle();
    a.store.writeResults(TAB, [{ row: 'r1', col: 'c1', result: { v: 99 } }]);
    a.binding.writeDataBlocks(TAB, {
      '1_1': {
        row: 1,
        column: 1,
        rowRefrenced: [0],
        columnRefrenced: [0],
        formulaName: 'PRICE',
      },
    });
    await settle(pair);
    b.edit((d) => {
      d.luckysheetfile[0].data![1][1] = {
        ...d.luckysheetfile[0].data![1][1],
        v: 99,
        m: '99',
      } as never;
    });
    await b.binding.idle();
    expect(shown(b, 1, 1)).toBe(99);
    a.edit(set(0, 0, '4'));
    await a.binding.idle();
    toB.next();
    await b.binding.idle();
    expect(shown(b, 1, 1)).toBe(99);
    const written = resultWrites(b);
    b.binding.flushRepairs();
    expect(resultWrites(b)).toBe(written);
  });

  it("this client's own edit of a cell waiting for repair drops the repair", async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=A1*2'));
    await settle(pair);
    a.edit(set(0, 0, '5'));
    await a.binding.idle();
    toB.next();
    await b.binding.idle();
    expect(shown(b, 0, 2)).toBe(10);
    b.edit(set(0, 2, '=A1*3'));
    await b.binding.idle();
    b.binding.flushRepairs();
    expect(await stored(b, 0, 2)).toBe(15);
  });

  it("a collaborator's stale result arriving for a cell waiting for repair does not replace the value this client computed", async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    a.edit(set(0, 0, '1'));
    a.edit(set(1, 0, '2'));
    a.edit(set(0, 2, '=A1+A2'));
    await settle(pair);
    a.edit(set(0, 0, '10'));
    b.edit(set(1, 0, '20'));
    await a.binding.idle();
    await b.binding.idle();
    toB.next();
    await b.binding.idle();
    expect(shown(b, 0, 2)).toBe(30);
    toB.next();
    await b.binding.idle();
    expect(shown(b, 0, 2)).toBe(30);
  });

  it('a formula reading a formula a collaborator changes shows its new value here before their results arrive', async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=A1*2'));
    a.edit(set(0, 3, '=C1+1'));
    await settle(pair);
    expect(shown(b, 0, 3)).toBe(3);
    a.edit(set(0, 2, '=A1*3'));
    await a.binding.idle();
    toB.next();
    await b.binding.idle();
    expect(shown(b, 0, 2)).toBe(3);
    expect(shown(b, 0, 3)).toBe(4);
  });

  it("a collaborator's new tab and a formula naming it, arriving together before the formula's result, show its value here", async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    a.edit((d) => addSheet(d, { generateSheetId: () => 't2' } as never));
    a.edit(set(0, 0, '5', 't2'));
    a.edit((d) => {
      d.currentSheetId = TAB;
    });
    a.edit(set(0, 2, '=Sheet2!A1'));
    await a.binding.idle();
    const results = 1;
    toB.together(toB.pending() - results);
    await b.binding.idle();
    expect(b.ctx.luckysheetfile.map((s) => s.id)).toContain('t2');
    expect(shown(b, 0, 2)).toBe(5);
  });

  it("a volatile formula a collaborator's change reaches keeps its stored value here, and so do formulas computed from it, with nothing written for them", async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=RAND()+A1'));
    a.edit(set(0, 3, '=C1*2'));
    await settle(pair);
    const rolled = shown(b, 0, 2) as number;
    expect(shown(b, 0, 3)).toBeCloseTo(rolled * 2, 9);
    const written = resultWrites(b);
    a.edit(set(0, 0, '2'));
    await a.binding.idle();
    toB.next();
    await b.binding.idle();
    expect(shown(b, 0, 2)).toBe(rolled);
    expect(shown(b, 0, 3)).toBeCloseTo(rolled * 2, 9);
    b.binding.flushRepairs();
    expect(resultWrites(b)).toBe(written);
  });

  it('a waiting repair of a cell a collaborator then turns into a plain value writes nothing for it', async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=A1*2'));
    await settle(pair);
    a.edit(set(0, 0, '5'));
    await a.binding.idle();
    toB.next();
    await b.binding.idle();
    a.edit(set(0, 2, '7'));
    await a.binding.idle();
    toB.all();
    await b.binding.idle();
    b.binding.flushRepairs();
    expect(String(shown(b, 0, 2))).toBe('7');
    expect(await stored(b, 0, 2)).toBeNull();
  });

  it('a formula naming a name a collaborator repoints shows its new value here before their result arrives', async () => {
    const pair = await makeRelayedPair();
    const { a, b, toB } = pair;
    [1, 2, 3].forEach((v, r) => a.edit(set(r, 0, `${v}`)));
    a.edit((d) => {
      addDefinedName(d, {
        name: 'Rate',
        sheetId: TAB,
        range: { row: [0, 1], column: [0, 0] },
      });
    });
    a.edit(set(0, 2, '=SUM(Rate)'));
    await settle(pair);
    expect(shown(b, 0, 2)).toBe(3);
    const id = a.ctx.definedNames[0].id;
    a.edit((d) => {
      updateDefinedName(d, id, { range: { row: [0, 2], column: [0, 0] } });
    });
    await a.binding.idle();
    toB.all();
    await b.binding.idle();
    expect(shown(b, 0, 2)).toBe(6);
  });

  it('a repair is written after its delay without a flush, and destroying the binding cancels a waiting one', async () => {
    vi.useFakeTimers();
    const [docA, docB] = newSheetDocs(10, 5);
    const a = await bindEngine(docA, { repairDelay: () => 300 });
    const b = await bindEngine(docB, { repairDelay: () => 300 });
    const toB = relay(a.doc, b.doc);
    const toA = relay(b.doc, a.doc);
    a.edit(set(0, 0, '1'));
    a.edit(set(0, 2, '=A1*2'));
    toB.all();
    await b.binding.idle();
    toA.all();
    a.edit(set(0, 0, '6'));
    await a.binding.idle();
    toB.next();
    await b.binding.idle();
    expect(await stored(b, 0, 2)).toBe(2);
    vi.advanceTimersByTime(299);
    expect(await stored(b, 0, 2)).toBe(2);
    vi.advanceTimersByTime(1);
    expect(await stored(b, 0, 2)).toBe(12);
    a.edit(set(0, 0, '8'));
    await a.binding.idle();
    toB.next();
    await b.binding.idle();
    b.binding.destroy();
    vi.advanceTimersByTime(1000);
    expect(await stored(b, 0, 2)).toBe(12);
    void Y;
  });
});

describe("a collaborator's formula whose new result is not a plain number, read by a formula outside their change", () => {
  const agree = async (pair: Pair, r: number, c: number) => {
    await settle(pair);
    const here = shown(pair.a, r, c);
    expect(shown(pair.b, r, c)).toEqual(here);
    expect(await stored(pair.a, r, c)).toEqual(here);
    expect(await stored(pair.b, r, c)).toEqual(here);
    return here;
  };

  it('an error', async () => {
    const pair = await makeRelayedPair();
    pair.a.edit(set(0, 0, '2'));
    pair.a.edit(set(0, 1, '=A1*3'));
    pair.a.edit(set(0, 2, '=B1+1'));
    await settle(pair);
    expect(await agree(pair, 0, 2)).toBe(7);
    pair.a.edit(set(0, 1, '=A1/0'));
    const value = await agree(pair, 0, 2);
    expect(String(value)).toMatch(/^#/);
  });

  it('a range result', async () => {
    const pair = await makeRelayedPair();
    pair.a.edit(set(0, 0, '2'));
    pair.a.edit(set(1, 0, '5'));
    pair.a.edit(set(0, 1, '=A1'));
    pair.a.edit(set(0, 2, '=B1*2'));
    await settle(pair);
    expect(await agree(pair, 0, 2)).toBe(4);
    pair.a.edit(set(0, 1, '=A1:A2'));
    await agree(pair, 0, 2);
  });

  it('a sum of crypto amounts', async () => {
    const pair = await makeRelayedPair();
    pair.a.edit((d) => {
      d.luckysheetfile[0].data![0][0] = {
        v: 6,
        m: '6.00 ETH',
        ct: { fa: 'General', t: 'n' },
      } as never;
      d.luckysheetfile[0].data![1][0] = {
        v: 6,
        m: '6.00 ETH',
        ct: { fa: 'General', t: 'n' },
      } as never;
    });
    pair.a.edit(set(0, 1, '=A1'));
    pair.a.edit(set(0, 2, '=B1*2'));
    await settle(pair);
    pair.a.edit(set(0, 1, '=SUM(A1:A2)'));
    expect(await agree(pair, 0, 1)).toBe(12);
    for (const engine of [pair.a, pair.b])
      expect(engine.ctx.luckysheetfile[0].data![0][1]?.m).toBe('12.00 ETH');
    await agree(pair, 0, 2);
  });
});
