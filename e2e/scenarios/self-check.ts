import type { Page } from '@playwright/test';
import { readTabs } from '../read/page';
import { openTab } from '../ui/sheet';
import type { EventLog } from '../fixtures/events';

export async function checkEveryTab(
  page: Page,
  log: EventLog,
  label: string,
  after: number,
): Promise<string | undefined> {
  for (const tab of (await readTabs(page)).filter((t) => !t.hidden)) {
    await openTab(page, tab.id);
    if (!(await log.waitForSelfCheck(label, after, 12_000, tab.id)))
      return tab.name;
  }
  return undefined;
}
