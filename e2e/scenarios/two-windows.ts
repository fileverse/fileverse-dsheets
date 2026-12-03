import fs from 'node:fs';
import path from 'node:path';
import { test, type Browser, type Page } from '@playwright/test';
import { openNewSheet, typeAt, waitReady } from '../ui/sheet';
import { SELECTORS } from '../ui/selectors';
import { EventLog } from '../fixtures/events';
import { inviteSheet } from '../collab/invite';
import {
  goOffline,
  goOnline,
  joinFromInvite,
  startCollaboration,
  waitCollabStatus,
  waitForMarker,
} from '../collab/session';
import { caughtUp, settle } from '../collab/settle';
import { diffSnapshots, formatDiff } from '../read/diff';
import { judge, read, type Verdict } from '../report/verdict';
import { recordLeg, type LegRecord, type SideSummary } from '../report/record';
import { attemptTag, evidencePaths, fileEvidence } from '../report/evidence';
import { proveSide } from './proof';
import { splitOf, type Scenario } from './model';
import { checkEveryTab } from './self-check';
import { CONTEXT } from '../fixtures/context';
import type { Checkpoint, Snapshot } from '../read/types';
import { checkpointDiffs, checkpointsOf } from './checkpoint';

export const MARKER_A = { tab: 'Sheet1', cell: 'Z1', text: 'sync-a' };
export const MARKER_B = { tab: 'Sheet1', cell: 'Z2', text: 'sync-b' };

type Session = {
  settled: boolean;
  a: Snapshot;
  checkpoints: Checkpoint[];
  b: Snapshot;
  sides: [SideSummary, SideSummary];
  failing: string[];
  problems: string[];
  shots: string[];
  blocked?: string;
};

const EMPTY: Snapshot = { tabs: [] };

export const offSplitBlocked = (off: { settled: boolean; blocked?: string }) =>
  off.blocked || !off.settled
    ? `store-off split not compared: ${off.blocked ?? 'v1 did not settle'}`
    : undefined;

const unseen = (store: boolean): SideSummary => ({
  target: 'branch',
  store,
  sha: '',
  dirty: false,
  format: 0,
  events: {},
  failing: [],
  selfCheckSeen: null,
  url: '',
});

async function sideOf(
  page: Page,
  store: boolean,
  log: EventLog,
  label: string,
  selfCheckSeen: boolean | null,
): Promise<SideSummary> {
  const proof = await proveSide(page, 'branch', store);
  return {
    target: 'branch',
    store,
    sha: proof.build.sha,
    dirty: proof.build.dirty,
    patches: proof.build.patches ?? [],
    format: proof.format,
    events: log.counts(label),
    failing: log.failing(label),
    selfCheckSeen,
    url: page.url(),
  };
}

async function shoot(pages: [string, Page][], tag: string) {
  const shots: string[] = [];
  for (const [label, page] of pages) {
    const { shot } = evidencePaths(process.env.E2E_RUN_DIR!, `${tag}-${label}`);
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    await page
      .locator(SELECTORS.grid)
      .screenshot({ path: shot })
      .then(() => shots.push(shot))
      .catch(() => undefined);
  }
  return shots;
}

async function session(
  browser: Browser,
  scenario: Scenario,
  store: boolean,
): Promise<Session> {
  const split = splitOf(scenario);
  const log = new EventLog();
  const tag = attemptTag(
    `${scenario.id}.two-windows.${store ? 'store' : 'v1'}`,
    test.info().retry,
  );
  const context = await browser.newContext(CONTEXT);
  const closers: (() => Promise<void>)[] = [() => context.close()];
  const pages: [string, Page][] = [];
  const stop = async (
    sides: [SideSummary, SideSummary],
    blocked: string,
  ): Promise<Session> => ({
    settled: false,
    a: EMPTY,
    checkpoints: [],
    b: EMPTY,
    sides,
    failing: [],
    problems: [],
    shots: await shoot(pages, tag),
    blocked,
  });
  try {
    const a = await context.newPage();
    pages.push(['a', a]);
    log.attach(a, 'a');
    const sheetId = await openNewSheet(a, 'branch', { store });
    if (split.setup) await split.setup(a);
    const invite = await startCollaboration(a);
    const status = await waitCollabStatus(a);
    if (status !== 'ready')
      return stop(
        [await sideOf(a, store, log, 'a', null), unseen(store)],
        `collaboration status ${status}`,
      );
    if (inviteSheet(invite) !== sheetId)
      return stop(
        [await sideOf(a, store, log, 'a', null), unseen(store)],
        'the invite is not for the sheet window A opened',
      );
    const b = await joinFromInvite(browser, invite, 'branch', log, 'b', {
      selfCheckMs: store ? 2000 : undefined,
    });
    closers.push(b.close);
    pages.push(['b', b.page]);
    await waitReady(b.page);
    const proofs = [
      await proveSide(a, 'branch', store),
      await proveSide(b.page, 'branch', store),
    ];
    const proofBlocked = proofs.find((p) => p.blocked)?.blocked;
    if (proofBlocked)
      return stop(
        [
          await sideOf(a, store, log, 'a', null),
          await sideOf(b.page, store, log, 'b', null),
        ],
        proofBlocked,
      );
    const problems: string[] = [];
    const offline: [string, Page][] =
      split.offline === 'both'
        ? [
            ['a', a],
            ['b', b.page],
          ]
        : split.offline === 'b'
          ? [['b', b.page]]
          : [];
    if (offline.length) {
      const online = await goOffline(offline);
      if (online) {
        await goOnline(offline);
        return stop(
          [
            await sideOf(a, store, log, 'a', null),
            await sideOf(b.page, store, log, 'b', null),
          ],
          `offline not reached in window ${online}`,
        );
      }
    }
    if (split.order === 'parallel') {
      await Promise.all([split.a(a), split.b(b.page)]);
      if (offline.length) {
        await goOnline(offline);
        await waitCollabStatus(a);
        await waitCollabStatus(b.page);
        await caughtUp(a, b.page);
      }
      await typeAt(a, MARKER_A.cell, MARKER_A.text);
    } else {
      await split.a(a);
      await goOnline(offline);
      await typeAt(a, MARKER_A.cell, MARKER_A.text);
      if (!(await waitForMarker(b.page, MARKER_A, 60_000)))
        problems.push("window B never showed window A's edits");
      else await split.b(b.page);
    }
    if (!split.then) await typeAt(b.page, MARKER_B.cell, MARKER_B.text);
    let typed = Date.now();
    let result = await settle(
      a,
      b.page,
      split.then ? [MARKER_A] : [MARKER_A, MARKER_B],
    );
    if (result.settled && split.then) {
      const first = split.check ?? (() => []);
      problems.push(
        ...first(result.a).map((p) => `A before the second phase: ${p}`),
        ...first(result.b).map((p) => `B before the second phase: ${p}`),
      );
      await split.then.b(b.page);
      await typeAt(b.page, MARKER_B.cell, MARKER_B.text);
      typed = Date.now();
      result = await settle(a, b.page, [MARKER_B]);
    }
    let selfCheck: boolean | null = null;
    let missing: string | undefined;
    if (store) {
      const inA = await checkEveryTab(a, log, 'a', typed);
      const inB = inA
        ? undefined
        : await checkEveryTab(b.page, log, 'b', typed);
      missing = inA
        ? `tab ${inA} in window A`
        : inB
          ? `tab ${inB} in window B`
          : undefined;
      selfCheck = !missing;
    }
    const finalCheck = split.then?.check ?? split.check;
    if (result.settled && finalCheck)
      problems.push(
        ...finalCheck(result.a).map((p) => `A: ${p}`),
        ...finalCheck(result.b).map((p) => `B: ${p}`),
      );
    return {
      settled: result.settled,
      a: result.a,
      checkpoints: checkpointsOf(a),
      b: result.b,
      sides: [
        await sideOf(a, store, log, 'a', selfCheck),
        await sideOf(b.page, store, log, 'b', selfCheck),
      ],
      failing: log.failing(),
      problems,
      shots: await shoot(pages, tag),
      blocked:
        selfCheck === false
          ? `no self-check event for ${missing} within 12 s`
          : undefined,
    };
  } finally {
    for (const close of closers.reverse()) await close();
  }
}

export async function runTwoWindowLeg(
  browser: Browser,
  scenario: Scenario,
): Promise<LegRecord> {
  const on = await session(browser, scenario, true);
  const shots = [...on.shots];
  const base = {
    scenario: scenario.id,
    test: test.info().titlePath.slice(1).join(' '),
    leg: 'two-windows' as const,
    right: 'branch',
    attempt: test.info().retry,
    declared: scenario.legs,
    left: on.sides[0],
    rightSide: on.sides[1],
  };
  const done = (
    verdict: Verdict,
    diffs: string[],
    extra: Partial<LegRecord> = {},
  ): LegRecord => {
    const record: LegRecord = {
      ...base,
      verdict,
      diffs,
      unmet: [],
      knownHits: [],
      ...extra,
    };
    const evidence = fileEvidence(verdict, shots, process.env.E2E_RUN_DIR!);
    if (evidence) record.evidence = evidence;
    recordLeg(record);
    return record;
  };
  if (on.blocked) return done('BLOCKED', [], { blocked: on.blocked });
  if (!on.settled)
    return done('FAIL', [
      'the windows did not settle within 60 s',
      ...on.problems,
      ...diffSnapshots(on.a, on.b).map(formatDiff),
    ]);
  if (on.problems.length || on.failing.length)
    return done('FAIL', [
      ...on.problems,
      ...on.failing.map((t) => `event ${t}`),
    ]);
  if (!splitOf(scenario).convergesInV1) return done('PASS', []);
  const off = await session(browser, scenario, false);
  shots.push(...off.shots);
  const offBlocked = offSplitBlocked(off);
  if (offBlocked) return done('BLOCKED', [], { blocked: offBlocked });
  const judged = judgeSplits(scenario, off, on);
  return done(judged.verdict, judged.diffs, {
    unmet: judged.unmet,
    knownHits: judged.knownHits,
  });
}

type Split = { a: Snapshot; checkpoints: Checkpoint[] };

export function judgeSplits(scenario: Scenario, off: Split, on: Split) {
  const judged = judge({
    leg: 'two-windows',
    diffs: [
      ...diffSnapshots(off.a, on.a),
      ...checkpointDiffs(off.checkpoints, on.checkpoints),
    ],
    left: off.a,
    right: on.a,
    intended: scenario.intended,
    known: scenario.known,
    failingEvents: [],
    checkpoints: { left: off.checkpoints, right: on.checkpoints },
  });
  return {
    verdict: judged.verdict,
    diffs: judged.unexplained.map(formatDiff),
    unmet: judged.unmet.map(
      (e) =>
        `${e.tab}!${e.cell} ${e.field}: want ${JSON.stringify(e.left)} / ${JSON.stringify(e.right)}, got ${JSON.stringify(read(off.a, e, off.checkpoints))} / ${JSON.stringify(read(on.a, e, on.checkpoints))}`,
    ),
    knownHits: judged.knownHits,
  };
}
