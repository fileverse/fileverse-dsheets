import type { Page } from '@playwright/test';
import { diffSnapshots } from '../read/diff';
import { readSnapshot } from '../read/page';
import type { Snapshot } from '../read/types';
import { unmarked } from '../read/markers';

type Marker = { tab: string; cell: string; text: string };
const shows = (s: Snapshot, m: Marker) =>
  s.tabs.some((t) => t.cells[m.cell]?.text === m.text);

export const sameSheets = (a: Snapshot, b: Snapshot) =>
  diffSnapshots(unmarked(a), unmarked(b)).length === 0;

export const isSettled = (a: Snapshot, b: Snapshot, markers: Marker[]) =>
  markers.length > 0 &&
  markers.every((m) => shows(a, m) && shows(b, m)) &&
  sameSheets(a, b);

export async function caughtUp(pa: Page, pb: Page, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  let stableSince = 0;
  while (Date.now() < until) {
    if (sameSheets(await readSnapshot(pa), await readSnapshot(pb))) {
      stableSince ||= Date.now();
      if (Date.now() - stableSince >= 3000) return true;
    } else stableSince = 0;
    await pa.waitForTimeout(500);
  }
  return false;
}

export async function settle(
  pa: Page,
  pb: Page,
  markers: Marker[],
  timeoutMs = 60_000,
) {
  const until = Date.now() + timeoutMs;
  let a = await readSnapshot(pa);
  let b = await readSnapshot(pb);
  let stableSince = 0;
  while (Date.now() < until) {
    if (isSettled(a, b, markers)) {
      stableSince ||= Date.now();
      if (Date.now() - stableSince >= 3000) return { a, b, settled: true };
    } else stableSince = 0;
    await pa.waitForTimeout(500);
    a = await readSnapshot(pa);
    b = await readSnapshot(pb);
  }
  return { a, b, settled: false };
}
