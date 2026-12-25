import type { Page } from '@playwright/test';
import { openCellMenu } from './menus';
import { clickCell, home, selectRange } from './grid';
import { gotoCell } from './sheet';
import { toolbarButton } from './toolbar';
import { mustChange, type Guard } from './guard';
import { readDefinedNames, readSettled } from '../read/page';

export async function closePanel(page: Page, title: string) {
  const close = page.locator(`button[aria-label="Close ${title} panel"]`);
  if (await close.isVisible()) await close.click();
}

export async function createName(page: Page, name: string, range: string) {
  await selectRange(page, range);
  await page.locator('.fortune-name-box').click();
  await page.locator('.fortune-named-ranges-popover__manage').click();
  await page.locator('#named-range-name').fill(name);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await readSettled(page, 400);
  const names = (await readDefinedNames(page)) as { name?: string }[];
  if (!names.some((n) => n.name === name))
    throw new Error(`name ${name} was not created`);
  await closePanel(page, 'Named ranges');
}

export const insertLink = (
  page: Page,
  ref: string,
  text: string,
  url: string,
) =>
  mustChange(page, `link at ${ref}`, async () => {
    await gotoCell(page, ref);
    await toolbarButton(page, 'link');
    const card = page.locator('[data-testid="link-card-editing"]');
    await card.locator('input[placeholder="Display text"]').fill(text);
    await card.locator('input[placeholder="Paste URL"]').fill(url);
    await page.locator('[data-testid="link-card-cta-insert"]').click();
  });

export const removeLink = (page: Page, ref: string) =>
  mustChange(page, `remove link at ${ref}`, async () => {
    await home(page);
    await clickCell(page, ref);
    await page
      .locator('[data-testid="link-card-action-unlink"]')
      .first()
      .click();
  });

async function openRules(page: Page, range: string) {
  await selectRange(page, range);
  await openCellMenu(page, range.split(':')[0], 'Conditional formatting');
  return page.locator('.condition-rules');
}

export const addRule = (
  page: Page,
  range: string,
  condition: string,
  value: string,
  guard: Guard = mustChange,
) =>
  guard(page, `rule ${condition} ${value} on ${range}`, async () => {
    const panel = await openRules(page, range);
    const add = panel.locator('[data-testid="condition-rules-cta-add"]');
    if (await add.isVisible()) await add.click();
    await panel.locator('button[role="combobox"]').first().click();
    await page.getByRole('option', { name: condition, exact: true }).click();
    await panel
      .locator('input[placeholder="Value is required"]')
      .first()
      .fill(value);
    await panel.getByRole('button', { name: 'Create rule' }).click();
    await closePanel(page, 'Conditional Formatting');
  });

export const editRule = (
  page: Page,
  range: string,
  index: number,
  value: string,
) =>
  mustChange(page, `edit rule ${index} to ${value}`, async () => {
    const panel = await openRules(page, range);
    await panel
      .locator(`[data-testid="condition-rules-item-${index}"]`)
      .click();
    await panel
      .locator('input[placeholder="Value is required"]')
      .first()
      .fill(value);
    await panel.getByRole('button', { name: 'Update rule' }).click();
    await closePanel(page, 'Conditional Formatting');
  });

export const deleteRule = (page: Page, range: string, index: number) =>
  mustChange(page, `delete rule ${index}`, async () => {
    const panel = await openRules(page, range);
    await panel
      .locator(`[data-testid="condition-rules-item-${index}"]`)
      .hover();
    await panel
      .locator(`[data-testid="condition-rules-action-delete-${index}"] button`)
      .click();
    const cancel = panel.getByRole('button', { name: 'Cancel', exact: true });
    if (await cancel.isVisible()) await cancel.click();
    await closePanel(page, 'Conditional Formatting');
  });

async function openValidation(
  page: Page,
  range: string,
  type: 'Dropdown list' | 'Checkbox',
) {
  await selectRange(page, range);
  await toolbarButton(page, 'dataVerification');
  const panel = page.locator('#fortune-data-verification');
  await panel.locator('button[role="combobox"]').first().click();
  await page.getByRole('option', { name: type, exact: true }).click();
  return panel;
}

export const addDropdown = (page: Page, range: string, options: string[]) =>
  mustChange(page, `dropdown on ${range}`, async () => {
    const panel = await openValidation(page, range, 'Dropdown list');
    if (options.length === 1)
      await panel.locator('button[aria-label="Delete row 2"]').click();
    for (let i = 2; i < options.length; i += 1)
      await panel.getByRole('button', { name: 'Add another item' }).click();
    for (const [i, text] of options.entries())
      await panel.locator(`input[aria-label="Option ${i + 1}"]`).fill(text);
    await panel.getByRole('button', { name: 'OK', exact: true }).click();
  });

export const addCheckbox = (
  page: Page,
  range: string,
  on: string,
  off: string,
) =>
  mustChange(page, `checkbox on ${range}`, async () => {
    const panel = await openValidation(page, range, 'Checkbox');
    await panel.locator('input[placeholder="Enter content"]').nth(0).fill(on);
    await panel.locator('input[placeholder="Enter content"]').nth(1).fill(off);
    await panel.getByRole('button', { name: 'OK', exact: true }).click();
  });

export const createFilter = (
  page: Page,
  range: string,
  guard: Guard = mustChange,
) =>
  guard(page, `filter on ${range}`, async () => {
    await selectRange(page, range);
    await toolbarButton(page, 'filter');
  });

export const filterOut = (page: Page, column: number, value: string) =>
  mustChange(page, `filter out ${value}`, async () => {
    await page.locator('.luckysheet-filter-options').nth(column).click();
    const menu = page.locator('.fortune-filter-menu');
    await menu
      .locator('#luckysheet-filter-byvalue-select .select-item')
      .filter({ has: page.getByText(value, { exact: true }) })
      .locator('input[type="checkbox"]')
      .click();
    await menu.getByText('Filter', { exact: true }).last().click();
  });

export const addComment = (page: Page, ref: string, text: string) =>
  mustChange(page, `comment at ${ref}`, async () => {
    await home(page);
    await openCellMenu(page, ref, 'Comment');
    await page.locator('#comment-edit').fill(text);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
  });
