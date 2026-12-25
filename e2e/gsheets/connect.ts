import { chromium, type Browser, type BrowserContext } from '@playwright/test';
import { CDP_URL } from './session';

export async function connectChrome(
  url = CDP_URL,
): Promise<{ browser: Browser; context: BrowserContext }> {
  let browser: Browser;
  try {
    browser = await chromium.connectOverCDP(url);
  } catch (e) {
    const why = String(e instanceof Error ? e.message : e).split('\n')[0];
    throw new Error(
      `Cannot attach to Chrome at ${url} (${why}). Run "npm run gsheets:chrome" and sign in first.`,
    );
  }
  const context = browser.contexts()[0];
  if (!context) throw new Error('Attached Chrome has no browser context.');
  return { browser, context };
}
