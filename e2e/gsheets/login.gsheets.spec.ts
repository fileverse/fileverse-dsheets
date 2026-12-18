import { test, expect } from '@playwright/test';
import { connectChrome } from './connect';

test('attached Chrome is signed in and opens Google Sheets', async () => {
  const { browser, context } = await connectChrome();
  const page = await context.newPage();
  try {
    await page.goto('https://docs.google.com/spreadsheets/', {
      waitUntil: 'domcontentloaded',
    });
    expect(new URL(page.url()).hostname).not.toBe('accounts.google.com');
    expect(new URL(page.url()).hostname).toBe('docs.google.com');
  } finally {
    await page.close();
    await browser.close();
  }
});
