import { test, expect } from '@playwright/test';
import { evidencePaths, keepEvidence } from './evidence';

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
