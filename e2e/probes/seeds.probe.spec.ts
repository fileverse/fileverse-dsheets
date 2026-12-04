import { test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { openNewSheet } from '../ui/sheet';
import { readFormat } from '../read/page';
import { SELECTORS } from '../ui/selectors';
import { baseUrl } from '../targets';

test('two windows open one new store sheet before collaboration', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const ca = await browser.newContext();
  const cb = await browser.newContext();
  const a = await ca.newPage();
  const b = await cb.newPage();
  const id = await openNewSheet(a, 'branch', { store: true });
  await b.goto(`${baseUrl('branch')}/?store=1&sheet=${id}`, {
    waitUntil: 'load',
  });
  const grid = await b
    .locator(SELECTORS.grid)
    .waitFor({ state: 'visible', timeout: 30_000 })
    .then(
      () => true,
      () => false,
    );
  const format = grid ? await readFormat(b) : null;
  fs.appendFileSync(
    path.join(process.env.E2E_RUN_DIR!, 'probe-seeds.txt'),
    `bShowsGrid=${grid} bFormat=${format}\n`,
  );
  await ca.close();
  await cb.close();
});
