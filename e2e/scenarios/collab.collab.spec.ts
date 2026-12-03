import { test, expect } from '@playwright/test';
import { openNewSheet, typeAt, waitReady } from '../ui/sheet';
import { readFormat, readSnapshot } from '../read/page';
import { diffSnapshots, formatDiff } from '../read/diff';
import { EventLog } from '../fixtures/events';
import {
  joinFromInvite,
  insertRowAbove,
  startCollaboration,
  waitCollabStatus,
} from '../collab/session';
import { settle } from '../collab/settle';
import { SELECTORS } from '../ui/selectors';
import { loadManifest } from '../targets';
import fs from 'node:fs';
import path from 'node:path';

test.describe.configure({ mode: 'serial' });

const envLinked = () =>
  fs.existsSync(
    path.join(
      loadManifest().find((t) => t.name === 'branch')!.dir,
      'demo',
      '.env',
    ),
  );

test('C-01 two store windows converge after a concurrent insert and edit', async ({
  browser,
}) => {
  test.skip(!envLinked(), 'BLOCKED: demo/.env missing');
  test.setTimeout(240_000);
  const log = new EventLog();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const a = await context.newPage();
  log.attach(a, 'a');
  await openNewSheet(a, 'branch', { store: true });
  await typeAt(a, 'A1', 'one');
  await typeAt(a, 'A2', 'two');
  const invite = await startCollaboration(a);
  const status = await waitCollabStatus(a);
  test.skip(status !== 'ready', `BLOCKED: collaboration status ${status}`);
  const b = await joinFromInvite(browser, invite, 'branch', log, 'b');
  await waitReady(b.page);
  expect(await readFormat(b.page)).toBe(2);
  await Promise.all([insertRowAbove(a, 2), typeAt(b.page, 'A5', 'from b')]);
  await typeAt(a, 'H1', 'sync-1');
  const result = await settle(a, b.page, {
    tab: 'Sheet1',
    cell: 'H1',
    text: 'sync-1',
  });
  expect(
    result.settled,
    diffSnapshots(result.a, result.b).map(formatDiff).join('\n'),
  ).toBe(true);
  expect(log.failing()).toEqual([]);
  await b.close();
  await context.close();
});

test('C-02 a main-build window that joins a v2 sheet locks and writes nothing', async ({
  browser,
}) => {
  test.skip(!envLinked(), 'BLOCKED: demo/.env missing');
  test.setTimeout(240_000);
  const log = new EventLog();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const a = await context.newPage();
  log.attach(a, 'a');
  await openNewSheet(a, 'branch', { store: true });
  await typeAt(a, 'A1', 'kept');
  const invite = await startCollaboration(a);
  const status = await waitCollabStatus(a);
  test.skip(status !== 'ready', `BLOCKED: collaboration status ${status}`);
  const before = await readSnapshot(a);
  const old = await joinFromInvite(browser, invite, 'main', log, 'old');
  const shown = await old.page
    .locator(SELECTORS.lockedMessage)
    .waitFor({ state: 'visible', timeout: 60_000 })
    .then(
      () => true,
      () => false,
    );
  if (!shown) {
    const joined = await waitCollabStatus(old.page, 1000);
    test.skip(
      joined === 'off',
      'BLOCKED: the main-build window never connected (its demo connects on the first local edit)',
    );
  }
  expect(shown, 'the main-build window joined but did not lock').toBe(true);
  await old.page.waitForTimeout(5000);
  expect(diffSnapshots(before, await readSnapshot(a)).map(formatDiff)).toEqual(
    [],
  );
  expect(await readFormat(a)).toBe(2);
  expect(log.failing('a')).toEqual([]);
  await old.close();
  await context.close();
});
