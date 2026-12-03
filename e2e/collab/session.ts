import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from '@playwright/test';
import { SELECTORS } from '../ui/selectors';
import { gotoCell, waitReady } from '../ui/sheet';
import { expectSelected } from '../ui/grid';
import { readRowHeights, readSnapshot } from '../read/page';
import { joinUrl } from './invite';
import { rowHeaderY } from './rows';
import { CONTEXT, preparePage } from '../fixtures/context';
import { baseUrl, loadManifest, type TargetName } from '../targets';
import type { EventLog } from '../fixtures/events';

export async function startCollaboration(page: Page): Promise<string> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  page.once('dialog', (d) => d.accept('e2e-a'));
  await page.locator(SELECTORS.startCollaboration).click();
  await page.locator(SELECTORS.collabMenu).waitFor({ timeout: 30_000 });
  return page.evaluate(() => navigator.clipboard.readText());
}

export async function waitCollabStatus(
  page: Page,
  timeoutMs = 30_000,
): Promise<string> {
  const menu = page.locator(SELECTORS.collabMenu).first();
  const until = Date.now() + timeoutMs;
  let status = '';
  while (Date.now() < until) {
    status = ((await menu.getAttribute('title')) ?? '').replace('Collab: ', '');
    if (status === 'ready' || status === 'error') return status;
    await page.waitForTimeout(500);
  }
  return status;
}

export async function joinFromInvite(
  browser: Browser,
  invite: string,
  target: TargetName,
  log: EventLog,
  label: string,
  opts: { store?: boolean; selfCheckMs?: number } = {},
) {
  const context = await browser.newContext(CONTEXT);
  const page = await context.newPage();
  log.attach(page, label);
  page.on('dialog', (d) => d.accept(`e2e-${label}`));
  await preparePage(page);
  await page.goto(joinUrl(invite, baseUrl(target), opts), {
    waitUntil: 'load',
  });
  return { page, close: () => context.close() };
}

export async function insertRowAbove(page: Page, row: number) {
  await gotoCell(page, 'A1');
  const heights = await readRowHeights(page, row);
  await page.locator(SELECTORS.rowHeader).click({
    button: 'right',
    position: { x: 10, y: rowHeaderY(heights, row) },
  });
  await expectSelected(page, `right-click on row ${row}`, row - 1, null);
  await page.locator(SELECTORS.insertRowAbove).click();
  await page.waitForTimeout(300);
}

export { waitReady };

type Marker = { tab: string; cell: string; text: string };

export async function waitForMarker(page: Page, m: Marker, timeoutMs: number) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const tabs = (await readSnapshot(page)).tabs;
    if (tabs.some((t) => t.cells[m.cell]?.text === m.text)) return true;
    await page.waitForTimeout(300);
  }
  return false;
}

export const collabEnvLinked = () =>
  fs.existsSync(
    path.join(
      loadManifest().find((t) => t.name === 'branch')!.dir,
      'demo',
      '.env',
    ),
  );

export const stillOnline = (statuses: [string, string][]) =>
  statuses.find(([, status]) => status === 'ready')?.[0];

const readCollabStatus = async (page: Page) =>
  (
    (await page.locator(SELECTORS.collabMenu).first().getAttribute('title')) ??
    ''
  ).replace('Collab: ', '');

export async function goOffline(
  windows: [string, Page][],
  timeoutMs = 15_000,
): Promise<string | undefined> {
  for (const [, page] of windows) await page.context().setOffline(true);
  const until = Date.now() + timeoutMs;
  let online: string | undefined;
  do {
    await windows[0][1].waitForTimeout(500);
    const statuses: [string, string][] = [];
    for (const [label, page] of windows)
      statuses.push([label, await readCollabStatus(page)]);
    online = stillOnline(statuses);
  } while (online && Date.now() < until);
  return online;
}

export async function goOnline(windows: [string, Page][]) {
  for (const [, page] of windows) await page.context().setOffline(false);
}
