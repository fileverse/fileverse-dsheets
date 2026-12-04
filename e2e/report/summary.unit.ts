import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordLeg, redact, redactUrl, type LegRecord } from './record';
import { summarize } from './summary';
import { compareRuns } from './compare';
import { outcomesOf, type Outcome } from './outcomes';

const side = {
  target: 'branch',
  store: true,
  sha: 'abc1234',
  dirty: false,
  format: 2,
  events: { 'self-check': 1 },
  failing: [],
  selfCheckSeen: true,
  url: 'http://localhost:5102/?store=1&sheet=x',
};
const rec = (
  scenario: string,
  verdict: LegRecord['verdict'],
  right = 'branch',
): LegRecord => ({
  scenario,
  test: `${scenario} store-on`,
  leg: 'store-on',
  right,
  verdict,
  diffs: verdict === 'FAIL' ? ['Sheet1!A1 text: "a" vs "b"'] : [],
  unmet: [],
  knownHits: [],
  left: { ...side, store: false, format: 1 },
  rightSide: side,
});
const oracle = (verdict: LegRecord['verdict']): LegRecord => ({
  ...rec('EDIT-05', verdict, 'known-bad'),
  leg: 'prop-off',
  test: 'the oracle check',
});

test('share links lose their key, in URLs and in free text', () => {
  expect(
    redactUrl('http://localhost:5102/?collaborationId=r&sheet=s#key=SECRET'),
  ).toBe('http://localhost:5102/?collaborationId=r&sheet=s');
  expect(redactUrl('http://x/?key=SECRET&sheet=s')).toBe(
    'http://x/?key=REDACTED&sheet=s',
  );
  expect(
    redact('goto http://a/?sheet=s#key=SECRET\n  at x?key=OTHER&y=1'),
  ).toBe('goto http://a/?sheet=s#key=REDACTED\n  at x?key=REDACTED&y=1');
});

test('the summary lists each leg with its verdict and evidence, and FLAKY comes from the run report', () => {
  const md = summarize(
    [oracle('REGRESSION'), rec('EDIT-05', 'PASS'), rec('EDIT-06', 'FAIL')],
    [{ title: 'EDIT-05 store-on', result: 'FLAKY', reason: '' }],
  );
  expect(md).toContain('| EDIT-05 | store-on | branch | FLAKY |');
  expect(md).toContain(
    '| EDIT-06 | store-on | branch | FAIL | Sheet1!A1 text: "a" vs "b" |',
  );
});

test('a known-bad leg that regresses reads ORACLE OK', () => {
  const md = summarize([oracle('REGRESSION'), rec('EDIT-06', 'PASS')], []);
  expect(md).toContain('| EDIT-05 | prop-off | known-bad | ORACLE OK |');
  expect(md).not.toContain('Oracle broken');
});

test('a known-bad leg that does not regress hides every other result behind a banner', () => {
  const md = summarize([oracle('EXPECTED'), rec('EDIT-06', 'PASS')], []);
  expect(md).toContain('Oracle broken');
  expect(md).toContain('ORACLE BROKEN');
  expect(md).not.toContain('EDIT-06');
});

test('a run without the known-bad leg says its verdicts are unproven', () => {
  expect(summarize([rec('EDIT-06', 'PASS')], [])).toContain('unproven');
});

test('tests that wrote no leg verdict still get a row, with the key removed from the reason', () => {
  const outcomes: Outcome[] = [
    { title: 'C-01 two windows', result: 'PASS', reason: '' },
    {
      title: 'C-02 old build',
      result: 'BLOCKED',
      reason: 'BLOCKED: no connection',
    },
    {
      title: 'EDIT-07 prop-off',
      result: 'FAIL',
      reason: 'timeout at http://a/#key=SECRET',
    },
    { title: 'EDIT-06 store-on', result: 'PASS', reason: '' },
  ];
  const md = summarize(
    [oracle('REGRESSION'), rec('EDIT-06', 'PASS')],
    outcomes,
  );
  expect(md).toContain('| C-01 two windows | PASS |  |');
  expect(md).toContain('| C-02 old build | BLOCKED | BLOCKED: no connection |');
  expect(md).toContain(
    '| EDIT-07 prop-off | FAIL | timeout at http://a/#key=REDACTED |',
  );
  expect(md).not.toContain('SECRET');
  expect(md).not.toContain('| EDIT-06 store-on |');
});

test('the run report gives each test its outcome and first reason line', () => {
  const report = {
    suites: [
      {
        title: 'scenarios/collab.collab.spec.ts',
        specs: [
          {
            title: 'C-01 a',
            tests: [{ status: 'expected', annotations: [], results: [{}] }],
          },
          {
            title: 'C-02 b',
            tests: [
              {
                status: 'skipped',
                annotations: [{ type: 'skip', description: 'BLOCKED: x' }],
                results: [{}],
              },
            ],
          },
        ],
        suites: [
          {
            title: 'EDIT-05',
            specs: [
              {
                title: 'prop-off',
                tests: [
                  {
                    status: 'unexpected',
                    annotations: [],
                    results: [{ error: { message: 'boom\nstack' } }],
                  },
                ],
              },
              {
                title: 'store-on',
                tests: [
                  { status: 'flaky', annotations: [], results: [{}, {}] },
                ],
              },
              {
                title: 'skipped',
                tests: [{ status: 'skipped', annotations: [], results: [] }],
              },
            ],
          },
        ],
      },
    ],
  };
  expect(outcomesOf(report)).toEqual([
    { title: 'C-01 a', result: 'PASS', reason: '' },
    { title: 'C-02 b', result: 'BLOCKED', reason: 'BLOCKED: x' },
    { title: 'EDIT-05 prop-off', result: 'FAIL', reason: 'boom' },
    { title: 'EDIT-05 store-on', result: 'FLAKY', reason: '' },
    { title: 'EDIT-05 skipped', result: 'NOT RUN', reason: '' },
  ]);
});

test('compare lists new failures and fixes, and leaves the known-bad leg out', () => {
  const result = compareRuns(
    [rec('EDIT-05', 'FAIL'), rec('EDIT-06', 'PASS'), oracle('REGRESSION')],
    [rec('EDIT-05', 'PASS'), rec('EDIT-06', 'FAIL'), oracle('PASS')],
  );
  expect(result.fixed).toEqual(['EDIT-05 store-on branch: FAIL -> PASS']);
  expect(result.newFailures).toEqual(['EDIT-06 store-on branch: PASS -> FAIL']);
  expect(result.changed).toHaveLength(2);
});

test('one row per scenario shows each leg, and the builds table names demo patches', () => {
  const main = {
    ...side,
    target: 'main',
    store: false,
    format: 1,
    patches: ['connect-on-open'],
  };
  const propOff: LegRecord = {
    ...rec('EDIT-05', 'REGRESSION'),
    leg: 'prop-off',
    test: 'EDIT-05 prop-off',
    left: main,
  };
  const twoWindows: LegRecord = {
    ...rec('EDIT-05', 'PASS'),
    leg: 'two-windows',
    test: 'EDIT-05 two-windows',
  };
  const md = summarize(
    [oracle('REGRESSION'), propOff, rec('EDIT-05', 'PASS'), twoWindows],
    [],
  );
  expect(md).toContain('| EDIT-05 | REGRESSION | PASS | PASS |');
  expect(md).toContain(
    '| main v1 | abc1234, format 1, demo patched: connect-on-open |',
  );
  expect(md).toContain('Coverage: 1 scenario, 3 legs judged');
});

test("a FLAKY leg shows its latest attempt once, with the failed attempt's lines kept", () => {
  const failed: LegRecord = {
    ...rec('EDIT-05', 'FAIL'),
    attempt: 0,
    evidence: ['evidence/x.png'],
  };
  const passed: LegRecord = { ...rec('EDIT-05', 'PASS'), attempt: 1 };
  const md = summarize(
    [oracle('REGRESSION'), failed, passed],
    [{ title: 'EDIT-05 store-on', result: 'FLAKY', reason: '' }],
  );
  expect(md.match(/\| EDIT-05 \| store-on \| branch \|/g)).toHaveLength(1);
  expect(md).toContain(
    '| EDIT-05 | store-on | branch | FLAKY | earlier attempt: FAIL<br>Sheet1!A1 text: "a" vs "b"<br>evidence/x.png |',
  );
  expect(
    compareRuns([rec('EDIT-05', 'PASS')], [failed, passed]).changed,
  ).toEqual([]);
});

test('the scenario table shows a leg that stopped without a verdict by its test result, and a leg the scenario does not have as a dash', () => {
  const declared: LegRecord = {
    ...rec('EDIT-05', 'PASS'),
    declared: ['prop-off', 'store-on'],
  };
  const md = summarize(
    [oracle('REGRESSION'), declared],
    [
      { title: 'EDIT-05 prop-off', result: 'FAIL', reason: 'Timeout' },
      { title: 'C-09 two-windows', result: 'FAIL', reason: 'Timeout' },
    ],
  );
  expect(md).toContain('| EDIT-05 | FAIL | PASS | - |');
  expect(md).toContain('| C-09 | NOT RUN | NOT RUN | FAIL |');
  expect(md).toContain('2 legs stopped before a verdict');
});

test('a leg note is shown with its evidence', () => {
  const md = summarize(
    [
      oracle('REGRESSION'),
      { ...rec('EDIT-05', 'PASS'), note: 'checked by hand' },
    ],
    [],
  );
  expect(md).toContain(
    '| EDIT-05 | store-on | branch | PASS | checked by hand |',
  );
});

test('a retry writes its own verdict file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-record-'));
  const was = process.env.E2E_RUN_DIR;
  process.env.E2E_RUN_DIR = dir;
  try {
    recordLeg({ ...rec('EDIT-05', 'FAIL'), attempt: 0 });
    recordLeg({ ...rec('EDIT-05', 'PASS'), attempt: 1 });
    expect(fs.readdirSync(path.join(dir, 'verdicts')).sort()).toEqual([
      'EDIT-05.store-on.branch.json',
      'EDIT-05.store-on.branch.retry1.json',
    ]);
  } finally {
    process.env.E2E_RUN_DIR = was;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
