import type { Page } from '@playwright/test';
import { SELECTORS } from './selectors';
import { mustChange } from './guard';
import { readSettled } from '../read/page';

export const importFile = (
  page: Page,
  kind: 'xlsx' | 'csv',
  file: string,
  location: 'Insert new sheet(s)' | 'Replace dSheet',
) =>
  mustChange(page, `import ${kind} (${location})`, async () => {
    await page.locator(SELECTORS.importMenu).first().click();
    await page
      .locator(kind === 'xlsx' ? '#xlsx-upload' : '#csv-upload')
      .setInputFiles(file);
    await page.locator(SELECTORS.importLocation).click();
    await page.getByRole('option', { name: location, exact: true }).click();
    await page.locator(SELECTORS.importSubmit).click();
    await page
      .locator('[data-testid="import-modal-title"]')
      .waitFor({ state: 'detached', timeout: 30_000 });
    await readSettled(page, 800);
  });
