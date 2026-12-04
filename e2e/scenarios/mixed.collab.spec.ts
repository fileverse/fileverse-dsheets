import { test, expect } from '@playwright/test';
import { typeAt, waitReady } from '../ui/sheet';
import { readFormat, readSnapshot, readWriters } from '../read/page';
import { diffSnapshots, formatDiff } from '../read/diff';
import { openPair } from '../collab/pair';
import { collabEnvLinked } from '../collab/session';
import { settle } from '../collab/settle';
import { SELECTORS } from '../ui/selectors';
import { proveBuild, proveSide } from './proof';
import { MARKER_A, MARKER_B } from './two-windows';

test.beforeEach(() => {
  test.skip(!collabEnvLinked(), 'BLOCKED: demo/.env missing');
  test.setTimeout(240_000);
});

const markersSettle = async (
  a: Parameters<typeof typeAt>[0],
  b: Parameters<typeof typeAt>[0],
) => {
  await typeAt(a, MARKER_A.cell, MARKER_A.text);
  await typeAt(b, MARKER_B.cell, MARKER_B.text);
  return settle(a, b, [MARKER_A, MARKER_B]);
};

test('MIX-a a main window and a branch window edit one v1 sheet and converge', async ({
  browser,
}) => {
  const pair = await openPair(
    browser,
    { target: 'main', store: false },
    { target: 'branch' },
    (p) => typeAt(p, 'A1', 'from main'),
  );
  try {
    test.skip(!!pair.blocked, `BLOCKED: ${pair.blocked}`);
    await waitReady(pair.b);
    const proofs = [
      await proveSide(pair.a, 'main', false),
      await proveSide(pair.b, 'branch', false),
    ];
    const blocked = proofs.find((p) => p.blocked)?.blocked;
    test.skip(!!blocked, `BLOCKED: ${blocked}`);
    await typeAt(pair.a, 'B1', 'main edit');
    await typeAt(pair.b, 'B2', 'branch edit');
    const result = await markersSettle(pair.a, pair.b);
    expect(
      result.settled,
      diffSnapshots(result.a, result.b).map(formatDiff).join('\n'),
    ).toBe(true);
    for (const snap of [result.a, result.b])
      expect(
        ['A1', 'B1', 'B2'].map((r) => snap.tabs[0].cells[r]?.text),
      ).toEqual(['from main', 'main edit', 'branch edit']);
    expect(pair.log.failing()).toEqual([]);
  } finally {
    await pair.close();
  }
});

test('MIX-b (C-02) a main window that joins a v2 sheet locks and writes nothing', async ({
  browser,
}) => {
  let owner: Awaited<ReturnType<typeof proveSide>> | undefined;
  let before: Awaited<ReturnType<typeof readSnapshot>> = { tabs: [] };
  let writers: number[] = [];
  const pair = await openPair(
    browser,
    { target: 'branch', store: true },
    { target: 'main' },
    (p) => typeAt(p, 'A1', 'kept'),
    async (a) => {
      owner = await proveSide(a, 'branch', true);
      before = await readSnapshot(a);
      writers = await readWriters(a);
    },
  );
  try {
    test.skip(!!pair.blocked, `BLOCKED: ${pair.blocked}`);
    test.skip(!!owner?.blocked, `BLOCKED: window A: ${owner?.blocked}`);
    const locked = await pair.b
      .locator(SELECTORS.lockedMessage)
      .waitFor({ state: 'visible', timeout: 60_000 })
      .then(
        () => true,
        () => false,
      );
    const old = await proveBuild(pair.b, 'main');
    test.skip(!!old.blocked, `BLOCKED: main window: ${old.blocked}`);
    expect(locked, 'the main window did not show the lock message').toBe(true);
    await pair.b.waitForTimeout(5000);
    expect(
      diffSnapshots(before, await readSnapshot(pair.a)).map(formatDiff),
    ).toEqual([]);
    expect(
      (await readWriters(pair.a)).filter((id) => !writers.includes(id)),
      'the main window wrote to the sheet',
    ).toEqual([]);
    expect(await readFormat(pair.a)).toBe(2);
    expect(pair.log.failing('a')).toEqual([]);
  } finally {
    await pair.close();
  }
});

test('MIX-c a window that joins a store sheet without the store flag opens the store', async ({
  browser,
}) => {
  const pair = await openPair(
    browser,
    { target: 'branch', store: true },
    { target: 'branch', joinStore: false },
    (p) => typeAt(p, 'A1', 'store sheet'),
  );
  try {
    test.skip(!!pair.blocked, `BLOCKED: ${pair.blocked}`);
    await waitReady(pair.b);
    const proofs = [
      await proveSide(pair.a, 'branch', true),
      await proveBuild(pair.b, 'branch'),
    ];
    const blocked = proofs.find((p) => p.blocked)?.blocked;
    test.skip(!!blocked, `BLOCKED: ${blocked}`);
    expect(await readFormat(pair.b)).toBe(2);
    const result = await markersSettle(pair.a, pair.b);
    expect(
      result.settled,
      diffSnapshots(result.a, result.b).map(formatDiff).join('\n'),
    ).toBe(true);
    expect(pair.log.failing()).toEqual([]);
  } finally {
    await pair.close();
  }
});

test('MIX-d a window that joins a v1 sheet with the store flag opens v1', async ({
  browser,
}) => {
  const pair = await openPair(
    browser,
    { target: 'branch', store: false },
    { target: 'branch', joinStore: true },
    (p) => typeAt(p, 'A1', 'v1 sheet'),
  );
  try {
    test.skip(!!pair.blocked, `BLOCKED: ${pair.blocked}`);
    await waitReady(pair.b);
    const proofs = [
      await proveSide(pair.a, 'branch', false),
      await proveBuild(pair.b, 'branch'),
    ];
    const blocked = proofs.find((p) => p.blocked)?.blocked;
    test.skip(!!blocked, `BLOCKED: ${blocked}`);
    expect(await readFormat(pair.b)).toBe(1);
    const result = await markersSettle(pair.a, pair.b);
    expect(
      result.settled,
      diffSnapshots(result.a, result.b).map(formatDiff).join('\n'),
    ).toBe(true);
    expect(pair.log.failing()).toEqual([]);
  } finally {
    await pair.close();
  }
});
