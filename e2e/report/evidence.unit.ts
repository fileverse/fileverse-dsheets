import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  attemptTag,
  evidencePaths,
  fileEvidence,
  keepEvidence,
} from './evidence';

test('evidence is kept for every verdict except a pass', () => {
  expect(
    ['PASS', 'EXPECTED', 'KNOWN'].map((v) => keepEvidence(v as never)),
  ).toEqual([false, false, false]);
  expect(
    ['FAIL', 'REGRESSION', 'BLOCKED', 'FLAKY'].map((v) =>
      keepEvidence(v as never),
    ),
  ).toEqual([true, true, true, true]);
});

test('each side has its own screenshot and trace in the run folder', () => {
  expect(evidencePaths('/run', 'EDIT-05.store-on.branch-store')).toEqual({
    shot: '/run/evidence/EDIT-05.store-on.branch-store.png',
    trace: '/run/evidence/EDIT-05.store-on.branch-store.zip',
  });
});

test('a leg keeps the evidence files that exist when it does not pass, and deletes them when it passes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-evidence-'));
  const shot = path.join(dir, 'evidence', 'x.png');
  fs.mkdirSync(path.dirname(shot), { recursive: true });
  fs.writeFileSync(shot, 'png');
  const missing = path.join(dir, 'evidence', 'x.zip');
  expect(fileEvidence('FAIL', [shot, missing], dir)).toEqual([
    'evidence/x.png',
  ]);
  expect(fs.existsSync(shot)).toBe(true);
  expect(fileEvidence('PASS', [shot, missing], dir)).toBeUndefined();
  expect(fs.existsSync(shot)).toBe(false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a retry gets its own evidence names, so a passing retry cannot delete the failed attempt's files", () => {
  expect(attemptTag('EDIT-05.store-on.branch.branch-store', 0)).toBe(
    'EDIT-05.store-on.branch.branch-store',
  );
  expect(attemptTag('EDIT-05.store-on.branch.branch-store', 1)).toBe(
    'EDIT-05.store-on.branch.branch-store.retry1',
  );
});
