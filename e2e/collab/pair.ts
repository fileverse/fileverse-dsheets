import type { Browser, Page } from '@playwright/test';
import { CONTEXT } from '../fixtures/context';
import { openNewSheet } from '../ui/sheet';
import { EventLog } from '../fixtures/events';
import { inviteSheet } from './invite';
import {
  joinFromInvite,
  startCollaboration,
  waitCollabStatus,
} from './session';
import type { TargetName } from '../targets';
import type { Steps } from '../scenarios/model';

export async function openPair(
  browser: Browser,
  a: { target: TargetName; store: boolean },
  b: { target: TargetName; joinStore?: boolean },
  setup: Steps,
  beforeJoin?: Steps,
) {
  const log = new EventLog();
  const context = await browser.newContext(CONTEXT);
  const closers: (() => Promise<void>)[] = [() => context.close()];
  const close = async () => {
    for (const c of closers.reverse()) await c();
  };
  const pageA: Page = await context.newPage();
  log.attach(pageA, 'a');
  const sheetId = await openNewSheet(pageA, a.target, { store: a.store });
  await setup(pageA);
  const invite = await startCollaboration(pageA);
  const status = await waitCollabStatus(pageA);
  if (status !== 'ready')
    return {
      a: pageA,
      b: pageA,
      log,
      sheetId,
      invite,
      close,
      blocked: `collaboration status ${status}`,
    };
  if (inviteSheet(invite) !== sheetId)
    return {
      a: pageA,
      b: pageA,
      log,
      sheetId,
      invite,
      close,
      blocked: 'the invite is not for the sheet window A opened',
    };
  if (beforeJoin) await beforeJoin(pageA);
  const joined = await joinFromInvite(browser, invite, b.target, log, 'b', {
    store: b.joinStore,
    selfCheckMs: 2000,
  });
  closers.push(joined.close);
  return { a: pageA, b: joined.page, log, sheetId, invite, close };
}
