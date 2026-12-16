import { test, expect, type Browser, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createSheet } from '../gsheets/api';
import { connectChrome } from '../gsheets/connect';
import { openGoogleSheet, readClipboard } from '../gsheets/ui';
import { openNewSheet } from '../ui/sheet';
import { baseUrl } from '../targets';
import { CASES } from './cases';
import { oracleProblems, ORACLE_IDS } from './cases/oracle';
import { readDsheet, runDsheetSteps } from './dsheet-steps';
import { addLink, parityDir, saveMeta, saveResult } from './files';
import { googleActions, readGoogle, runGoogleSteps } from './google-steps';
import type { ParityCase } from './model';
import { nextRun, sheetName } from './names';
import { loadRegistry } from './registry';
import { runCase, type Side } from './runner';

// Run through `npm run parity`, which picks the run number and writes the
// summary. A case that drives the Google UI needs `npm run gsheets:chrome`.
const run = Number(process.env.E2E_PARITY_RUN);
const day = process.env.E2E_PARITY_DATE ?? '';

async function writeClipboard(
  page: Page,
  origin: string,
  clip: { text: string; html: string },
) {
  await page
    .context()
    .grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await page.evaluate(async ({ text, html }) => {
    const data: Record<string, Blob> = {
      'text/plain': new Blob([text], { type: 'text/plain' }),
    };
    if (html) data['text/html'] = new Blob([html], { type: 'text/html' });
    await navigator.clipboard.write([new ClipboardItem(data)]);
  }, clip);
}

function dsheetSide(page: Page, dir: string): Side {
  return {
    async open(name) {
      await openNewSheet(page, 'branch', { store: true });
      await page.getByPlaceholder('Untitled').fill(name);
    },
    run: (steps) => runDsheetSteps(page, steps),
    read: (ranges) => readDsheet(page, ranges),
    async readClipboard() {
      await page
        .context()
        .grantPermissions(['clipboard-read', 'clipboard-write'], {
          origin: baseUrl('branch'),
        });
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
    },
    writeClipboard: (clip) => writeClipboard(page, baseUrl('branch'), clip),
    async evidence(name, snap) {
      await page.screenshot({ path: path.join(dir, `${name}.png`) });
      writeFileSync(
        path.join(dir, `${name}.dsheet.json`),
        JSON.stringify(snap, null, 2),
      );
    },
  };
}

// The sheet is created through the API. The UI is opened only for a case with
// a gesture, so API-only cases script no Google page at all.
function googleSide(c: ParityCase, dir: string) {
  const needsUi =
    (c.googleSteps ?? c.steps)
      .flatMap(googleActions)
      .some((a) => a.kind !== 'api-type') ||
    c.steps.some((s) => s.do === 'cross-paste');
  let id = '';
  let browser: Browser | undefined;
  let page: Page | undefined;
  const ui = () => {
    if (!page) throw new Error('the Google UI is not open for this case');
    return page;
  };
  const side: Side = {
    async open(name) {
      const sheet = await createSheet(name);
      id = sheet.id;
      addLink(dir, c.id, name, id);
      saveMeta(dir, {
        run,
        date: day,
        locale: sheet.locale,
        timeZone: sheet.timeZone,
      });
      if (!needsUi) return;
      const attached = await connectChrome();
      browser = attached.browser;
      page = await attached.context.newPage();
      // A control Google has renamed must fail, not wait for ever.
      page.setDefaultTimeout(30_000);
      await openGoogleSheet(page, id);
    },
    run: (steps) => runGoogleSteps({ page: page!, id }, steps),
    read: (ranges) => readGoogle(id, ranges),
    readClipboard: () => readClipboard(ui()),
    writeClipboard: (clip) =>
      writeClipboard(ui(), 'https://docs.google.com', clip),
    async evidence(name) {
      if (page)
        await page.screenshot({ path: path.join(dir, `${name}.gsheets.png`) });
    },
  };
  return {
    side,
    async close() {
      await page?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
    },
  };
}

for (const c of CASES)
  test(`${c.id} ${c.title}`, async ({ page }) => {
    if (!run) throw new Error('Run parity cases with "npm run parity".');
    const dir = parityDir(run);
    const sheet = sheetName(
      run,
      nextRun(path.join(dir, 'sheet-counter.json')),
      new Date(`${day}T00:00:00Z`),
    );
    const google = googleSide(c, dir);
    const result = await runCase(c, {
      sheet,
      dsheet: dsheetSide(page, dir),
      google: google.side,
      rows: loadRegistry(),
    });
    await google.close();
    saveResult(dir, result);

    if (ORACLE_IDS.includes(c.id))
      expect(oracleProblems([result]), result.reason).toEqual([]);
    else
      expect(['NEW', 'BLOCKED'], result.reason).not.toContain(result.verdict);
    expect(result.calibration ?? []).toEqual([]);
  });
