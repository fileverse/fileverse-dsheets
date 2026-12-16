import type { Page } from '@playwright/test';

const allow = (page: Page) =>
  page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(page.url()).origin,
  });

// Puts content on the clipboard from inside the open page, as another
// application would have.
export async function writeClipboard(
  page: Page,
  clip: { text: string; html?: string },
) {
  await allow(page);
  await page.evaluate(async ({ text, html }) => {
    const data: Record<string, Blob> = {
      'text/plain': new Blob([text], { type: 'text/plain' }),
    };
    if (html) data['text/html'] = new Blob([html], { type: 'text/html' });
    await navigator.clipboard.write([new ClipboardItem(data)]);
  }, clip);
}

export async function readClipboard(
  page: Page,
): Promise<{ text: string; html: string }> {
  await allow(page);
  return page.evaluate(async () => {
    let text = '';
    let html = '';
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes('text/plain'))
        text = await (await item.getType('text/plain')).text();
      if (item.types.includes('text/html'))
        html = await (await item.getType('text/html')).text();
    }
    return { text, html };
  });
}

export const allowClipboard = allow;

// Ctrl or Cmd+Shift+V. A key sent by automation raises no paste event by
// itself, so the browser's own "paste and match style" command goes with it,
// as when a person presses the keys.
export async function pressPastePlain(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const mod = process.platform === 'darwin' ? 4 : 2; // Meta or Control
  const key = {
    modifiers: mod + 8, // and Shift
    key: 'v',
    code: 'KeyV',
    windowsVirtualKeyCode: 86,
  };
  await cdp.send('Input.dispatchKeyEvent', {
    ...key,
    type: 'rawKeyDown',
    commands: ['pasteAndMatchStyle'],
  });
  await cdp.send('Input.dispatchKeyEvent', { ...key, type: 'keyUp' });
  await cdp.detach();
}
