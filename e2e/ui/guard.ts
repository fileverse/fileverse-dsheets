import type { Page } from '@playwright/test';
import { readSettled, readSnapshot } from '../read/page';

export async function mustChange(
  page: Page,
  what: string,
  act: () => Promise<unknown>,
) {
  const before = JSON.stringify(await readSnapshot(page));
  await act();
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    if (JSON.stringify(await readSnapshot(page)) !== before) {
      await readSettled(page, 300);
      return;
    }
    await page.waitForTimeout(200);
  }
  throw new Error(`${what} changed nothing`);
}
