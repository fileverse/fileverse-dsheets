import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cell } from '../../sheet-engine/core/types';
import { updateCell } from '../../sheet-engine/core/modules/cell';
import type { TabChunk } from '../../sheet-store';
import { loadEngineLocale } from '../../sheet-binding/testing/engine-harness';
import {
  TAB,
  makeRelayedPair,
  type BoundEngine,
} from '../../sheet-binding/testing/bound-engines';
import { hooksForMode } from '../components/store-mode-hooks';
import {
  editorDataBlocks,
  installHooks,
  storeAfterUpdateCell,
  watchV1Writes,
} from '../testing/store-editor';
import { updateYdocSheetData } from './update-ydoc';

// shared-constants pulls in @fileverse/ui, which vitest cannot transform.
vi.mock('@fileverse/ui', () => ({ toast: vi.fn() }));

const fetched = vi.hoisted(() => ({
  calls: 0,
  resolvers: [] as Array<(value: unknown) => void>,
}));

vi.mock('@fileverse-dev/formulajs', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  EOA: () => {
    fetched.calls += 1;
    return new Promise((resolve) => fetched.resolvers.push(resolve));
  },
}));

vi.mock('./update-ydoc', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  updateYdocSheetData: vi.fn(),
}));

beforeAll(loadEngineLocale);
beforeEach(() => {
  fetched.calls = 0;
  fetched.resolvers.length = 0;
});

const FORMULA = '=EOA("0xabc","balance","ethereum")';

const timers = () => new Promise((resolve) => setTimeout(resolve, 0));

async function settle(...engines: BoundEngine[]) {
  for (let i = 0; i < 3; i += 1) {
    await timers();
    for (const engine of engines) await engine.binding.idle();
  }
}

async function storedA1(engine: BoundEngine) {
  const chunks: TabChunk[] = [];
  await engine.store.readTab(TAB, (chunk) => chunks.push(chunk));
  return (
    chunks
      .flatMap((chunk) => chunk.cells)
      .find((cell) => cell.row === 'r0' && cell.col === 'c0')?.result ?? null
  );
}

const shownA1 = (engine: BoundEngine) => {
  const cell = engine.ctx.luckysheetfile[0].data?.[0]?.[0] as Cell | null;
  return { v: cell?.v ?? null, m: cell?.m ?? null };
};

describe('a network formula in store mode', () => {
  it('reaches the store and the collaborator as loading, then as the landed value, with no v1 write', async () => {
    const { a, b, toB } = await makeRelayedPair();
    const v1 = [watchV1Writes(a.doc), watchV1Writes(b.doc)];
    const blocks = editorDataBlocks(a);
    installHooks(
      a,
      hooksForMode(true, { afterUpdateCell: storeAfterUpdateCell(a, blocks) }),
    );
    a.edit((d) => updateCell(d, 0, 0, null, FORMULA));
    expect(fetched.calls).toBe(1);
    // The commit reaches the collaborator before the hook runs.
    toB.all();
    await b.binding.idle();
    // The collaborator evaluates the formula once as its content arrives.
    const fetchesAfterCommit = fetched.calls;
    expect(shownA1(b)).toEqual({ v: null, m: null });
    await settle(a);
    toB.all();
    await settle(a, b);
    const loading = { v: 'Loading...', m: 'Loading...' };
    expect(await storedA1(a)).toEqual(loading);
    expect(shownA1(b)).toEqual(loading);
    expect(blocks.list()[TAB]?.['0_0']).toMatchObject({ row: 0, column: 0 });
    expect(b.binding.dataBlocks()[TAB]?.['0_0']).toMatchObject({
      row: 0,
      column: 0,
    });

    expect(fetched.calls).toBe(fetchesAfterCommit);
    // A's own fetch, the first.
    fetched.resolvers[0]('landed');
    await settle(a);
    toB.all();
    await settle(a, b);
    const landed = { v: 'landed', m: 'landed' };
    expect(await storedA1(a)).toEqual(landed);
    expect(shownA1(a).m).toBe('landed');
    expect(shownA1(b)).toEqual(landed);
    expect(fetched.calls).toBe(fetchesAfterCommit);
    expect(updateYdocSheetData).not.toHaveBeenCalled();
    expect(v1).toEqual([[], []]);
    expect([...a.events, ...b.events]).toEqual([]);
  });
});

describe('a hex value typed in store mode', () => {
  it('is kept as text in the store and on the collaborator', async () => {
    const { a, b, toB } = await makeRelayedPair();
    const blocks = editorDataBlocks(a);
    installHooks(
      a,
      hooksForMode(true, { afterUpdateCell: storeAfterUpdateCell(a, blocks) }),
    );
    a.edit((d) => updateCell(d, 0, 0, null, '0x1234'));
    await settle(a);
    toB.all();
    await settle(a, b);
    for (const engine of [a, b]) {
      const cell = engine.ctx.luckysheetfile[0].data?.[0]?.[0] as Cell;
      expect(cell).toMatchObject({ v: '0x1234', m: '0x1234' });
      expect(cell.ct).toEqual({ fa: '@', t: 's' });
    }
    expect([...a.events, ...b.events]).toEqual([]);
  });
});
