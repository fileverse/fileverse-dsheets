import { test, expect } from '@playwright/test';
import { twoWindowTests } from './generate';
import { C_01 } from './concurrency';
import { CONCURRENCY } from './concurrency-set';
import { MARKER_A, MARKER_B } from './two-windows';
import { openPair } from '../collab/pair';
import { collabEnvLinked, joinFromInvite } from '../collab/session';
import { settle } from '../collab/settle';
import { typeAt, waitReady } from '../ui/sheet';
import { diffSnapshots, formatDiff } from '../read/diff';
import { column } from './structure';

twoWindowTests([C_01, ...CONCURRENCY]);

test('CON-08 a late joiner opens the sheet mid-session and converges', async ({
  browser,
}) => {
  test.skip(!collabEnvLinked(), 'BLOCKED: demo/.env missing');
  test.setTimeout(300_000);
  const pair = await openPair(
    browser,
    { target: 'branch', store: true },
    { target: 'branch' },
    (p) => column(p, 'A', ['1', '2', '3']),
  );
  try {
    test.skip(!!pair.blocked, `BLOCKED: ${pair.blocked}`);
    await waitReady(pair.b);
    await typeAt(pair.a, 'B1', 'a-edit');
    await typeAt(pair.b, 'B2', 'b-edit');
    const late = await joinFromInvite(
      browser,
      pair.invite,
      'branch',
      pair.log,
      'c',
      { selfCheckMs: 2000 },
    );
    try {
      await waitReady(late.page);
      await typeAt(late.page, 'B3', 'c-edit');
      await typeAt(pair.a, MARKER_A.cell, MARKER_A.text);
      await typeAt(pair.b, MARKER_B.cell, MARKER_B.text);
      const ab = await settle(pair.a, pair.b, [MARKER_A, MARKER_B]);
      const ac = await settle(pair.a, late.page, [MARKER_A, MARKER_B]);
      expect(
        ab.settled,
        diffSnapshots(ab.a, ab.b).map(formatDiff).join('\n'),
      ).toBe(true);
      expect(
        ac.settled,
        diffSnapshots(ac.a, ac.b).map(formatDiff).join('\n'),
      ).toBe(true);
      expect(
        ['B1', 'B2', 'B3'].map((r) => ac.b.tabs[0].cells[r]?.text),
      ).toEqual(['a-edit', 'b-edit', 'c-edit']);
      expect(pair.log.failing()).toEqual([]);
    } finally {
      await late.close();
    }
  } finally {
    await pair.close();
  }
});
