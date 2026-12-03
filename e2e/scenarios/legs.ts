import type { Browser } from '@playwright/test';
import { openNewSheet, reloadReady } from '../ui/sheet';
import { readBuild, readFormat, readSnapshot } from '../read/page';
import { diffSnapshots, formatDiff } from '../read/diff';
import { EventLog } from '../fixtures/events';
import { judge, read, type LegName } from '../report/verdict';
import { recordLeg, type LegRecord, type SideSummary } from '../report/record';
import { loadManifest, type TargetName } from '../targets';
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
    const build = await readBuild(page);
    const expected = loadManifest().find((t) => t.name === target)!;
    await scenario.steps(page);
    const done = Date.now();
    await page.waitForTimeout(1000);
    const format = await readFormat(page);
    const after = await readSnapshot(page);
    const checksSelf = store && target !== 'known-bad';
    const selfCheckSeen = checksSelf
      ? await log.waitForSelfCheck('a', done, 12_000)
      : null;
    await reloadReady(page);
    const reloaded = await readSnapshot(page);
    let blocked: string | undefined;
    if (build.sha !== expected.sha)
      blocked = `build ${build.sha} is not ${target} ${expected.sha}`;
    else if (format !== (store ? 2 : 1))
      blocked = `format ${format} on a ${store ? 'store' : 'v1'} side`;
    else if (selfCheckSeen === false)
      blocked = 'no self-check event within 12 s';
    return {
      target,
      store,
      sha: build.sha,
      dirty: build.dirty,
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
