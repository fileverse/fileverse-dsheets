import fs from 'node:fs';
import path from 'node:path';
import { test, type Browser } from '@playwright/test';
import { exportXlsx, openNewSheet, openTab, reloadReady } from '../ui/sheet';
import { exportProblem, readXlsx } from '../read/export';
import {
  attemptTag,
  evidencePaths,
  fileEvidence,
  keepEvidence,
} from '../report/evidence';
import { SELECTORS } from '../ui/selectors';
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
  exported: Snapshot | null;
  exportIssue?: string;
  files: { shot: string; trace: string };
  blocked?: string;
};

export async function runSide(
  browser: Browser,
  scenario: Scenario,
  target: TargetName,
  store: boolean,
  opts: { tag: string; exportTo?: string },
): Promise<SideResult> {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const files = evidencePaths(process.env.E2E_RUN_DIR!, opts.tag);
  fs.mkdirSync(path.dirname(files.shot), { recursive: true });
  await context.tracing.start({ screenshots: true, snapshots: true });
  const log = new EventLog();
  log.attach(page, 'a');
  try {
    await openNewSheet(page, target, { store });
    await scenario.steps(page);
    const done = Date.now();
    const after = await readSettled(page);
    await page.locator(SELECTORS.grid).screenshot({ path: files.shot });
    let exported: Snapshot | null = null;
    let exportIssue: string | undefined;
    if (opts.exportTo) {
      fs.mkdirSync(path.dirname(opts.exportTo), { recursive: true });
      try {
        await exportXlsx(page, opts.exportTo);
        exported = await readXlsx(opts.exportTo);
      } catch {
        exported = null;
      }
      exportIssue = exportProblem(after, exported);
    }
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
      exported,
      exportIssue,
      files,
      blocked,
    };
  } finally {
    await context.tracing.stop({ path: files.trace }).catch(() => undefined);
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
  const run = process.env.E2E_RUN_DIR!;
  const side = (target: TargetName, store: boolean) => {
    const tag = attemptTag(
      `${scenario.id}.${leg}.${right}.${target}-${store ? 'store' : 'v1'}`,
      test.info().retry,
    );
    const exportTo =
      leg === 'store-on' ? path.join(run, 'exports', `${tag}.xlsx`) : undefined;
    return runSide(browser, scenario, target, store, { tag, exportTo });
  };
  const [l, r] =
    leg === 'prop-off'
      ? [await side('main', false), await side(right, false)]
      : [await side('branch', false), await side('branch', true)];
  const finish = (record: LegRecord) => {
    const files = [l.files, r.files].flatMap((f) => [f.shot, f.trace]);
    const evidence = fileEvidence(record.verdict, files, run);
    if (evidence) record.evidence = evidence;
    recordLeg(record);
    return record;
  };
  const base = {
    scenario: scenario.id,
    test: test.info().titlePath.slice(1).join(' '),
    leg,
    right,
    attempt: test.info().retry,
    declared: scenario.legs,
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
    return finish(record);
  }
  const exportsFailed =
    l.exportIssue && r.exportIssue
      ? `export failed on both sides: ${l.exportIssue} / ${r.exportIssue}`
      : undefined;
  const exportDiffs = exportsFailed
    ? []
    : [
        ...(l.exportIssue !== r.exportIssue
          ? [
              {
                tab: '*',
                cell: null,
                field: 'export',
                left: l.exportIssue ?? 'ok',
                right: r.exportIssue ?? 'ok',
              },
            ]
          : []),
        ...(l.exported && r.exported
          ? diffSnapshots(l.exported, r.exported).map((d) => ({
              ...d,
              field: `export:${d.field}`,
            }))
          : []),
      ];
  const reloadLoss = diffSnapshots(r.after, r.reloaded).map((d) => ({
    ...d,
    field: `reload:${d.field}`,
  }));
  const diffs = [
    ...diffSnapshots(l.after, r.after),
    ...diffSnapshots(l.reloaded, r.reloaded),
    ...reloadLoss,
    ...exportDiffs,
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
  if (exportsFailed && !keepEvidence(record.verdict))
    return finish({ ...record, verdict: 'BLOCKED', blocked: exportsFailed });
  if (exportsFailed) record.note = exportsFailed;
  return finish(record);
}
