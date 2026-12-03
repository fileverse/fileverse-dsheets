import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Page } from '@playwright/test';
import { SELECTORS } from '../ui/selectors';
import { gotoCell, waitReady } from '../ui/sheet';
import { readRowHeights, readSnapshot } from '../read/page';
import { joinUrl } from './invite';
import { rowHeaderY } from './rows';
import { fixPrices } from '../fixtures/prices';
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
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  log.attach(page, label);
  page.on('dialog', (d) => d.accept(`e2e-${label}`));
  await fixPrices(page);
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
  await page.locator(SELECTORS.insertRowAbove).click();
  await page.waitForTimeout(300);
}

export { waitReady };

type Marker = { tab: string; cell: string; text: string };

export async function waitForMarker(page: Page, m: Marker, timeoutMs: number) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const tab = (await readSnapshot(page)).tabs.find((t) => t.name === m.tab);
    if (tab?.cells[m.cell]?.text === m.text) return true;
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
