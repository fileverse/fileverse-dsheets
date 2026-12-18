import type { Page } from '@playwright/test';
import { fixPrices } from './prices';

export const CONTEXT = {
  viewport: { width: 1440, height: 900 },
  permissions: ['clipboard-read', 'clipboard-write'],
};

export async function preparePage(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('dsheets-active-panel-state', 'false');
    } catch {
      return;
    }
  });
  await fixPrices(page);
}
