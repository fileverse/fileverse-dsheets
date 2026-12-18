import { test, expect, type Browser, type Page } from '@playwright/test';
import { createSheet, getGrid, trash } from './api';
import { connectChrome } from './connect';
import { snapshotFromGrid } from './read';
import { applyFormatG, copyG, openGoogleSheet, typeAtG } from './ui';
import { readGoogle, runGoogleSteps } from '../parity/google-steps';
import { readClipboard } from '../ui/clipboard';

// Needs Chrome for Testing from `npm run gsheets:chrome`, signed in, and
// e2e/.gsheets/token.json. Creates one sheet and trashes it afterwards.
test.describe.configure({ mode: 'serial' });

let browser: Browser;
let page: Page;
let id: string;

test.beforeAll(async () => {
  ({ id } = await createSheet('997 - 001 - 2026-12-15'));
  const attached = await connectChrome();
  browser = attached.browser;
  page = await attached.context.newPage();
  await openGoogleSheet(page, id);
});

test.afterAll(async () => {
  await page?.close().catch(() => undefined);
  await browser?.close().catch(() => undefined);
  if (id) await trash(id);
});

// A UI edit reaches the API a moment later.
async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean) {
  const end = Date.now() + 30_000;
  let last = await read();
  while (!ok(last) && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 1000));
    last = await read();
  }
  return last;
}

const cells = async () =>
  snapshotFromGrid(await getGrid(id, ['A1:F6'])).tabs[0].cells;

test('a value typed in the UI and one typed through the API both read back', async () => {
  await typeAtG(page, 'A1', '5');
  await runGoogleSteps({ page, id }, [
    { do: 'type', at: 'A2', text: '6' }, // API by default
  ]);
  const c = await until(cells, (v) => v.A1?.value === 5 && v.A2?.value === 6);
  expect(c.A1).toMatchObject({ text: '5', value: 5 });
  expect(c.A2).toMatchObject({ text: '6', value: 6 });
});

test('UI and API typing of the same text read back the same', async () => {
  const inputs = ['5%', 'abc', '12abc', '1,234', '21/01/2026'];
  for (const [i, text] of inputs.entries()) {
    await typeAtG(page, `B${i + 1}`, text);
    await runGoogleSteps({ page, id }, [{ do: 'type', at: `C${i + 1}`, text }]);
  }
  const c = await until(cells, (v) => inputs.every((_, i) => v[`B${i + 1}`]));
  const ui = inputs.map((_, i) => c[`B${i + 1}`]);
  const api = inputs.map((_, i) => c[`C${i + 1}`]);
  console.log('UI typing ->', JSON.stringify(ui));
  console.log('API typing ->', JSON.stringify(api));
  expect(api).toEqual(ui);
});

test('the percent toolbar button changes a typed number', async () => {
  await applyFormatG(page, 'D1', 'percent');
  // D1 is empty: type after formatting, as PCT-03 does
  await typeAtG(page, 'D1', '5');
  const c = await until(
    cells,
    (v) => v.D1?.value === 0.05 || v.D1?.value === 5,
  );
  console.log('percent then 5 ->', JSON.stringify(c.D1));
  expect(c.D1.text).toContain('%');
});

test('a copy puts text and html on the clipboard', async () => {
  await copyG(page, 'A1:A2');
  const clip = await readClipboard(page);
  console.log('clipboard text ->', JSON.stringify(clip.text));
  console.log('clipboard html ->', clip.html.slice(0, 300));
  expect(clip.text).toContain('5');
  expect(clip.html.length).toBeGreaterThan(0);
});

test('fill drags a series down', async () => {
  await runGoogleSteps({ page, id }, [
    { do: 'type', at: 'E1', text: '1' },
    { do: 'type', at: 'E2', text: '2' },
    { do: 'fill', from: 'E1:E2', to: 'E6' },
  ]);
  const c = await until(cells, (v) => v.E6 !== undefined);
  console.log(
    'fill ->',
    JSON.stringify(['E3', 'E4', 'E5', 'E6'].map((r) => c[r]?.text)),
  );
  expect(['E3', 'E4', 'E5', 'E6'].map((r) => c[r]?.text)).toEqual([
    '3',
    '4',
    '5',
    '6',
  ]);
});

test('edit mode shows the editor text', async () => {
  const edits = await runGoogleSteps({ page, id }, [
    { do: 'type', at: 'F1', text: '5%', drive: 'ui' },
    { do: 'edit', at: 'F1' },
  ]);
  console.log('editor text ->', JSON.stringify(edits));
  expect(edits.F1).toBe('5%');
});

test('readGoogle reads only the asked ranges', async () => {
  const snap = await readGoogle(id, ['A1:A2']);
  expect(Object.keys(snap.tabs[0].cells).sort()).toEqual(['A1', 'A2']);
});
