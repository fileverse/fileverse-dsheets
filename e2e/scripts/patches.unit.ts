import { test, expect } from '@playwright/test';
import { needsRebuild, reuseStamp } from './patches';

test('a build is redone when the tree or the env file changed, or none exists', () => {
  expect(needsRebuild(null, 'a', null)).toBe(true);
  expect(needsRebuild({ ref: 'a', envStat: null }, 'a', null)).toBe(false);
  expect(needsRebuild({ ref: 'a', envStat: null }, 'b', null)).toBe(true);
  expect(needsRebuild({ ref: 'a', envStat: '1:2' }, 'a', '1:3')).toBe(true);
});

test('a reused build keeps its stamp and takes the new sha and dirty flag', () => {
  expect(
    reuseStamp({ ref: 'a', patches: [] }, { sha: 'x', dirty: true }),
  ).toEqual({ ref: 'a', patches: [], sha: 'x', dirty: true });
});
