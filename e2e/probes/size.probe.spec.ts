import { test } from '@playwright/test';
import * as Y from 'yjs';
import fs from 'node:fs';
import path from 'node:path';
import { importXlsx, openNewSheet } from '../ui/sheet';
import { readSnapshot } from '../read/page';
import { startCollaboration, waitCollabStatus } from '../collab/session';
import { makeWorkbook } from './make-workbook';

const OVER_CAP = 10_000_000;

const file = () => path.join(process.env.E2E_RUN_DIR!, 'cells-104k.xlsx');

const storedUpdates = (
  page: import('@playwright/test').Page,
  sheetId: string,
): Promise<string[]> =>
  page.evaluate(async (id) => {
    const out: string[] = [];
    const b64 = (u: Uint8Array) => {
      let s = '';
      for (let i = 0; i < u.length; i += 0x8000)
        s += String.fromCharCode(...u.subarray(i, i + 0x8000));
      return btoa(s);
    };
    for (const { name } of await indexedDB.databases()) {
      if (!name || !name.includes(id)) continue;
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const req = indexedDB.open(name);
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
      if (db.objectStoreNames.contains('updates')) {
        const all = await new Promise<Uint8Array[]>((ok, no) => {
          const req = db.transaction('updates').objectStore('updates').getAll();
          req.onsuccess = () => ok(req.result as Uint8Array[]);
          req.onerror = () => no(req.error);
        });
        out.push(...all.map(b64));
      }
      db.close();
    }
    return out;
  }, sheetId);

const docSize = (updates: string[]) => {
  const raw = updates.map((u) => new Uint8Array(Buffer.from(u, 'base64')));
  const stored = raw.reduce((n, u) => n + u.byteLength, 0);
  const doc = new Y.Doc();
  for (const u of raw) Y.applyUpdate(doc, u);
  return { stored, encoded: Y.encodeStateAsUpdate(doc).byteLength };
};

for (const store of [false, true]) {
  test(`wire size of a 104,000-cell sheet, store=${store}`, async ({
    page,
  }) => {
    test.setTimeout(600_000);
    if (!fs.existsSync(file())) await makeWorkbook(file(), 2000, 52);
    const sheetId = await openNewSheet(page, 'branch', { store });
    await importXlsx(page, file());
    await page.waitForTimeout(20_000);
    const cells = (await readSnapshot(page)).tabs.reduce(
      (n, t) => n + Object.keys(t.cells).length,
      0,
    );
    const size = docSize(await storedUpdates(page, sheetId));
    let total = 0;
    let largest = 0;
    page.on('websocket', (ws) =>
      ws.on('framesent', (f) => {
        const n =
          typeof f.payload === 'string'
            ? Buffer.byteLength(f.payload)
            : f.payload.length;
        total += n;
        largest = Math.max(largest, n);
      }),
    );
    await startCollaboration(page);
    const status = await waitCollabStatus(page);
    const until = Date.now() + (status === 'error' ? 0 : 60_000);
    while (Date.now() < until && largest <= OVER_CAP)
      await page.waitForTimeout(500);
    const final = await waitCollabStatus(page, 1000);
    const wire = `status=${final} total=${total} largest=${largest}${largest > OVER_CAP ? ' stopped: over 10 MB' : ''}`;
    fs.appendFileSync(
      path.join(process.env.E2E_RUN_DIR!, 'probe-size.txt'),
      `store=${store} cells=${cells} storedUpdates=${size.stored} encodedDoc=${size.encoded} wire ${wire}\n`,
    );
  });
}
