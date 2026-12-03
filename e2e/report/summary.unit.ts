import { test, expect } from '@playwright/test';
import { redactUrl, type LegRecord } from './record';
import { summarize } from './summary';
import { compareRuns } from './compare';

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
const rec = (scenario: string, verdict: LegRecord['verdict']): LegRecord => ({
  scenario,
  leg: 'store-on',
  right: 'branch',
  verdict,
  diffs: verdict === 'FAIL' ? ['Sheet1!A1 text: "a" vs "b"'] : [],
  unmet: [],
  knownHits: [],
  left: { ...side, store: false, format: 1 },
  rightSide: side,
});

test('share links lose their key', () => {
  expect(
    redactUrl('http://localhost:5102/?collaborationId=r&sheet=s#key=SECRET'),
  ).toBe('http://localhost:5102/?collaborationId=r&sheet=s');
  expect(redactUrl('http://x/?key=SECRET&sheet=s')).toBe(
    'http://x/?key=REDACTED&sheet=s',
  );
});

test('the summary lists each leg with its verdict and evidence, and FLAKY wins over the recorded verdict', () => {
  const md = summarize(
    [rec('EDIT-05', 'PASS'), rec('EDIT-06', 'FAIL')],
    new Set(['EDIT-05 store-on']),
  );
  expect(md).toContain('| EDIT-05 | store-on | branch | FLAKY |');
  expect(md).toContain(
    '| EDIT-06 | store-on | branch | FAIL | Sheet1!A1 text: "a" vs "b" |',
  );
  expect(md).not.toContain('SECRET');
});

test('compare lists new failures and fixes', () => {
  const result = compareRuns(
    [rec('EDIT-05', 'FAIL'), rec('EDIT-06', 'PASS')],
    [rec('EDIT-05', 'PASS'), rec('EDIT-06', 'FAIL')],
  );
  expect(result.fixed).toEqual(['EDIT-05 store-on branch: FAIL -> PASS']);
  expect(result.newFailures).toEqual(['EDIT-06 store-on branch: PASS -> FAIL']);
});
