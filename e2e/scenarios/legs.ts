import { test, type Browser } from '@playwright/test';
import { openNewSheet, openTab, reloadReady } from '../ui/sheet';
import { readSettled, readTabs } from '../read/page';
import { proveSide } from './proof';
import { diffSnapshots, formatDiff } from '../read/diff';
import { EventLog } from '../fixtures/events';
import { judge, read, type LegName } from '../report/verdict';
import { recordLeg, type LegRecord, type SideSummary } from '../report/record';
import type { TargetName } from '../targets';
import type { Scenario } from './model';
import type { Snapshot } from '../read/types';

export type SideResult = SideSummary & {
  after: Snapshot;
  reloaded: Snapshot;
  blocked?: string;
};

export async function runSide(
  browser: Browser,
  scenario: Scenario,
  target: TargetName,
  store: boolean,
): Promise<SideResult> {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const log = new EventLog();
  log.attach(page, 'a');
  try {
    await openNewSheet(page, target, { store });
    await scenario.steps(page);
    const done = Date.now();
    const after = await readSettled(page);
    const proof = await proveSide(page, target, store);
    const { build, format } = proof;
    let selfCheckSeen: boolean | null = null;
    let missing: string | undefined;
    if (store && target !== 'known-bad') {
      selfCheckSeen = true;
      for (const tab of (await readTabs(page)).filter((t) => !t.hidden)) {
        await openTab(page, tab.id);
        if (!(await log.waitForSelfCheck('a', done, 12_000, tab.id))) {
          selfCheckSeen = false;
          missing = tab.name;
          break;
        }
      }
    }
    await reloadReady(page);
    const reloaded = await readSettled(page);
    const blocked =
      proof.blocked ??
      (selfCheckSeen === false
        ? `no self-check event for tab ${missing} within 12 s`
        : undefined);
    return {
      target,
      store,
      sha: build.sha,
      dirty: build.dirty,
      patches: build.patches ?? [],
      format,
      events: log.counts('a'),
      failing: log.failing('a'),
      selfCheckSeen,
      url: page.url(),
      after,
      reloaded,
      blocked,
    };
  } finally {
    await context.close();
  }
}

const summary = (s: SideResult): SideSummary => ({
  target: s.target,
  store: s.store,
  sha: s.sha,
  dirty: s.dirty,
  patches: s.patches,
  format: s.format,
  events: s.events,
  failing: s.failing,
  selfCheckSeen: s.selfCheckSeen,
  url: s.url,
});

export async function runLeg(
  browser: Browser,
  scenario: Scenario,
  leg: Exclude<LegName, 'two-windows'>,
  right: TargetName = 'branch',
): Promise<LegRecord> {
  const [l, r] =
    leg === 'prop-off'
      ? [
          await runSide(browser, scenario, 'main', false),
          await runSide(browser, scenario, right, false),
        ]
      : [
          await runSide(browser, scenario, 'branch', false),
          await runSide(browser, scenario, 'branch', true),
        ];
  const base = {
    scenario: scenario.id,
    test: test.info().titlePath.slice(1).join(' '),
    leg,
    right,
    left: summary(l),
    rightSide: summary(r),
  };
  const blocked = l.blocked ?? r.blocked;
  if (blocked) {
    const record: LegRecord = {
      ...base,
      verdict: 'BLOCKED',
      diffs: [],
      unmet: [],
      knownHits: [],
      blocked,
    };
    recordLeg(record);
    return record;
  }
  const reloadLoss = diffSnapshots(r.after, r.reloaded).map((d) => ({
    ...d,
    field: `reload:${d.field}`,
  }));
  const diffs = [
    ...diffSnapshots(l.after, r.after),
    ...diffSnapshots(l.reloaded, r.reloaded),
    ...reloadLoss,
  ];
  const unique = diffs.filter(
    (d, i) => diffs.findIndex((x) => formatDiff(x) === formatDiff(d)) === i,
  );
  const judged = judge({
    leg,
    diffs: unique,
    left: l.after,
    right: r.after,
    intended: scenario.intended,
    known: scenario.known,
    failingEvents: [...l.failing, ...r.failing],
  });
  const record: LegRecord = {
    ...base,
    verdict: judged.verdict,
    diffs: judged.unexplained.map(formatDiff),
    unmet: judged.unmet.map(
      (e) =>
        `${e.tab}!${e.cell} ${e.field}: want ${JSON.stringify(e.left)} / ${JSON.stringify(e.right)}, got ${JSON.stringify(read(l.after, e))} / ${JSON.stringify(read(r.after, e))}`,
    ),
    knownHits: judged.knownHits,
  };
  recordLeg(record);
  return record;
}
