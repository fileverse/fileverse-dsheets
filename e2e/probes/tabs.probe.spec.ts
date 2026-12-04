import { test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { openNewSheet, reloadReady, typeAt } from '../ui/sheet';
import { readSnapshot } from '../read/page';
import { diffSnapshots } from '../read/diff';
import { SELECTORS } from '../ui/selectors';
import type { TargetName } from '../targets';

const tab = (page: import('@playwright/test').Page, name: string) =>
  page.getByText(name, { exact: true }).first();

for (const [target, store] of [
  ['main', false],
  ['branch', false],
  ['branch', true],
] as [TargetName, boolean][]) {
  test(`a tab not on screen reads the same, ${target} store=${store}`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await openNewSheet(page, target, { store });
    await typeAt(page, 'A1', 'first');
    await page.locator(SELECTORS.addTab).click();
    await page.waitForTimeout(500);
    await typeAt(page, 'C3', 'after-add');
    const addLandsOn = (await readSnapshot(page)).tabs.find(
      (t) => t.cells.C3,
    )?.name;
    await tab(page, 'Sheet2').click();
    await page.waitForTimeout(500);
    await typeAt(page, 'B2', 'x');
    await tab(page, 'Sheet1').click();
    await page.waitForTimeout(500);
    await reloadReady(page);
    const unvisited = await readSnapshot(page);
    await tab(page, 'Sheet2').click();
    await page.waitForTimeout(500);
    await tab(page, 'Sheet1').click();
    await page.waitForTimeout(500);
    const visited = await readSnapshot(page);
    const readable =
      unvisited.tabs.find((t) => t.name === 'Sheet2')?.cells.B2?.text === 'x';
    const same = diffSnapshots(unvisited, visited).length === 0;
    fs.appendFileSync(
      path.join(process.env.E2E_RUN_DIR!, 'probe-tabs.txt'),
      `${target} store=${store} tabs=${unvisited.tabs.map((t) => t.name).join(',')} addTabLeavesYouOn=${addLandsOn} unvisitedReadable=${readable} sameAfterVisit=${same}\n`,
    );
  });
}
