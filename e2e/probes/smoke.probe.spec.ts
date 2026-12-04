import { test, expect } from '@playwright/test';
import { openNewSheet, typeAt } from '../ui/sheet';
import { readBuild, readFormat, readSnapshot } from '../read/page';
import { EventLog } from '../fixtures/events';
import { loadManifest, type TargetName } from '../targets';

for (const [target, store] of [
  ['main', false],
  ['branch', false],
  ['branch', true],
  ['known-bad', true],
] as [TargetName, boolean][]) {
  test(`smoke ${target} store=${store}`, async ({ page }) => {
    const log = new EventLog();
    log.attach(page, 'a');
    await openNewSheet(page, target, { store });
    const build = await readBuild(page);
    expect(build.sha).toBe(loadManifest().find((t) => t.name === target)!.sha);
    await typeAt(page, 'B2', 'hello');
    const started = Date.now();
    expect(await readFormat(page)).toBe(store ? 2 : 1);
    expect((await readSnapshot(page)).tabs[0].cells.B2?.text).toBe('hello');
    if (store && target === 'branch')
      expect(await log.waitForSelfCheck('a', started, 15_000)).toBe(true);
  });
}
