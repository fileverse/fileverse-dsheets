import type { Page } from '@playwright/test';

// Puts content on the clipboard from inside the open page, as another
// application would have.
export async function writeClipboard(
  page: Page,
  clip: { text: string; html?: string },
) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(page.url()).origin,
  });
  await page.evaluate(async ({ text, html }) => {
    const data: Record<string, Blob> = {
      'text/plain': new Blob([text], { type: 'text/plain' }),
    };
    if (html) data['text/html'] = new Blob([html], { type: 'text/html' });
    await navigator.clipboard.write([new ClipboardItem(data)]);
  }, clip);
}
