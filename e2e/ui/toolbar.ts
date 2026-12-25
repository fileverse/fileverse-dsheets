import type { Page } from '@playwright/test';
import { confirmDialog } from './menus';
import { mustChange, type Guard } from './guard';

export const RED = 'rgb(254, 0, 18)';
export const GREEN = 'rgb(39, 253, 60)';

export async function toolbarButton(page: Page, key: string) {
  const inline = page
    .locator(`.fortune-toolbar [data-testid="toolbar-cta-${key}"]`)
    .first();
  if (await inline.isVisible()) await inline.click();
  else {
    await page.locator('[data-testid="toolbar-cta-Ellipsis"]').click();
    await page
      .locator(
        `.fortune-toolbar-more-container [data-testid="toolbar-cta-${key}"]`,
      )
      .click();
  }
  await page.waitForTimeout(300);
}

export const toolbarToggle = (page: Page, key: string) =>
  mustChange(page, `toolbar ${key}`, () => toolbarButton(page, key));

const option = (page: Page, label: string) =>
  page
    .locator('.fortune-toolbar-combo-popup .fortune-toolbar-select-option')
    .filter({ has: page.getByText(label, { exact: true }) })
    .first()
    .click();

async function chooseCombo(page: Page, index: number, label: string) {
  await page
    .locator(
      '.fortune-toolbar-left .fortune-toolbar-combo-button[data-testid="toolbar-combo-combo"]',
    )
    .nth(index)
    .click();
  await option(page, label);
}

const textCombo = (page: Page, index: number, label: string) =>
  mustChange(page, `toolbar choice ${label}`, () =>
    chooseCombo(page, index, label),
  );

export const setFont = (page: Page, name: string) => textCombo(page, 0, name);
export const setFontSize = (page: Page, size: string) =>
  textCombo(page, 1, size);
export const setNumberFormat = (page: Page, label: string) =>
  textCombo(page, 2, label);
// The same choice without requiring the cell to change.
export async function chooseNumberFormat(page: Page, label: string) {
  await chooseCombo(page, 2, label);
  await page.waitForTimeout(300);
}

export const pickColor = (
  page: Page,
  combo: 'font-color' | 'background',
  rgb: string,
) =>
  mustChange(page, `${combo} ${rgb}`, async () => {
    await page
      .locator(`.fortune-toolbar [data-testid="toolbar-combo-${combo}"] button`)
      .first()
      .click();
    await page
      .locator(`#fortune-custom-color [style*="background-color: ${rgb}"]`)
      .first()
      .click();
  });

export const setBorder = (page: Page, kind: 'none' | 'all' | 'outside') =>
  mustChange(page, `border ${kind}`, async () => {
    const index = { none: 4, all: 5, outside: 6 }[kind];
    await page
      .locator('[data-testid="toolbar-combo-border-all"] button')
      .first()
      .click();
    await page
      .locator('.fortune-border-grid .fortune-border-grid-item')
      .nth(index)
      .click();
  });

export const mergeCells = (
  page: Page,
  how: 'Merge all' | 'Merge Horizontally' | 'Merge Vertically' | 'Unmerge',
  guard: Guard = mustChange,
) =>
  guard(page, how, async () => {
    await page
      .locator('[data-testid="toolbar-combo-merge-all"] button')
      .first()
      .click();
    await option(page, how);
    await confirmDialog(page);
  });

const iconCombo = (page: Page, what: string, selector: string, index: number) =>
  mustChange(page, what, async () => {
    await page.locator(selector).first().click();
    await page
      .locator('.fortune-toolbar-combo-popup button')
      .nth(index)
      .click();
  });

export const setWrap = (page: Page, mode: 'clip' | 'overflow' | 'wrap') =>
  iconCombo(
    page,
    `wrap ${mode}`,
    '[data-testid^="toolbar-combo-text-"] button',
    {
      clip: 0,
      overflow: 1,
      wrap: 2,
    }[mode],
  );

export const alignH = (page: Page, where: 'left' | 'center' | 'right') =>
  iconCombo(
    page,
    `align ${where}`,
    '[data-testid^="toolbar-combo-align-"] button',
    {
      left: 0,
      center: 1,
      right: 2,
    }[where],
  );

export const undo = (page: Page) =>
  mustChange(page, 'undo', () => toolbarButton(page, 'undo'));

export const redo = (page: Page) =>
  mustChange(page, 'redo', () => toolbarButton(page, 'redo'));

export const applyPercent = (page: Page) =>
  mustChange(page, 'percent', () => toolbarButton(page, 'percentage-format'));

export const decimalMore = (page: Page) =>
  mustChange(page, 'more decimals', () =>
    toolbarButton(page, 'number-increase'),
  );

export const decimalLess = (page: Page) =>
  mustChange(page, 'fewer decimals', () =>
    toolbarButton(page, 'number-decrease'),
  );

export const setDateFormat = (page: Page) => setNumberFormat(page, 'Date');

// No toolbar button in dSheet: the shortcut is the one Google uses too.
export async function pressClearFormat(page: Page) {
  await page.keyboard.press('ControlOrMeta+\\');
  await page.waitForTimeout(300);
}

export const clearFormat = (page: Page) =>
  mustChange(page, 'clear format', () => pressClearFormat(page));
