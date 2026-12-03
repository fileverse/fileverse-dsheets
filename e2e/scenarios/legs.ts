import fs from 'node:fs';
import path from 'node:path';
import { test, type Browser } from '@playwright/test';
import { exportFile, openNewSheet, reloadReady } from '../ui/sheet';
import { exportProblem, readExport, type ExportKind } from '../read/export';
import { checkpointDiffs, checkpointsOf } from './checkpoint';
import { checkEveryTab } from './self-check';
import {
  compareExports,
  exportCheckpoints,
  type ExportResult,
} from './exports';
import { legDiffs } from './leg-diffs';
import { CONTEXT } from '../fixtures/context';
import {
  attemptTag,
  evidencePaths,
  fileEvidence,
  keepEvidence,
} from '../report/evidence';
import { SELECTORS } from '../ui/selectors';
import { readSettled } from '../read/page';
import { proveSide } from './proof';
import { formatDiff } from '../read/diff';
import { EventLog } from '../fixtures/events';
import { judge, read, type LegName } from '../report/verdict';
import { recordLeg, type LegRecord, type SideSummary } from '../report/record';
import type { TargetName } from '../targets';
import type { Scenario } from './model';
import type { Checkpoint, Snapshot } from '../read/types';

export type SideResult = SideSummary & {
  after: Snapshot;
  reloaded: Snapshot;
  exports: ExportResult[];
  checkpoints: Checkpoint[];
  files: { shot: string; trace: string };
  blocked?: string;
};

export async function runSide(
  browser: Browser,
  scenario: Scenario,
  target: TargetName,
  store: boolean,
  opts: { tag: string; exports: ExportKind[] },
): Promise<SideResult> {
  const context = await browser.newContext(CONTEXT);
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
    const exports: ExportResult[] = [];
    for (const kind of opts.exports) {
      const file = path.join(
        process.env.E2E_RUN_DIR!,
        'exports',
        `${opts.tag}.${kind}`,
      );
      fs.mkdirSync(path.dirname(file), { recursive: true });
      let snap: Snapshot | null = null;
      try {
        await exportFile(page, kind, file);
        snap = await readExport(kind, file);
      } catch {
        snap = null;
      }
      exports.push({ kind, snap, issue: exportProblem(after, snap) });
    }
    const checkpoints = checkpointsOf(page);
    const proof = await proveSide(page, target, store);
    const { build, format } = proof;
    let selfCheckSeen: boolean | null = null;
    let missing: string | undefined;
    if (store && target !== 'known-bad') {
      missing = await checkEveryTab(page, log, 'a', done);
      selfCheckSeen = !missing;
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
      exports,
      checkpoints,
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
  const kinds = [
    ...new Set<ExportKind>([
      ...(leg === 'store-on' ? (['xlsx'] as ExportKind[]) : []),
      ...(scenario.exports ?? []),
    ]),
  ];
  const side = (target: TargetName, store: boolean) => {
    const tag = attemptTag(
      `${scenario.id}.${leg}.${right}.${target}-${store ? 'store' : 'v1'}`,
      test.info().retry,
    );
    return runSide(browser, scenario, target, store, { tag, exports: kinds });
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
  const compared = compareExports(kinds, l.exports, r.exports);
  const exportDiffs = compared.diffs;
  const exportsFailed = compared.failedBoth;
  const diffs = [
    ...legDiffs(l, r),
    ...exportDiffs,
    ...checkpointDiffs(l.checkpoints, r.checkpoints),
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
    checkpoints: {
      left: [...l.checkpoints, ...exportCheckpoints(l.exports)],
      right: [...r.checkpoints, ...exportCheckpoints(r.exports)],
    },
  });
  const record: LegRecord = {
    ...base,
    verdict: judged.verdict,
    diffs: judged.unexplained.map(formatDiff),
    unmet: judged.unmet.map(
      (e) =>
        `${e.tab}!${e.cell} ${e.field}: want ${JSON.stringify(e.left)} / ${JSON.stringify(e.right)}, got ${JSON.stringify(read(l.after, e, [...l.checkpoints, ...exportCheckpoints(l.exports)]))} / ${JSON.stringify(read(r.after, e, [...r.checkpoints, ...exportCheckpoints(r.exports)]))}`,
    ),
    knownHits: judged.knownHits,
  };
  if (exportsFailed && !keepEvidence(record.verdict))
    return finish({ ...record, verdict: 'BLOCKED', blocked: exportsFailed });
  if (exportsFailed) record.note = exportsFailed;
  return finish(record);
}
