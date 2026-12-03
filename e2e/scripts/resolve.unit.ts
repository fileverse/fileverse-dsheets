import { test, expect } from '@playwright/test';
import { targetDirName } from './resolve';

test('each target name and commit gets its own directory, a dirty build its own too', () => {
  expect(targetDirName('main', 'abc1234', false)).toBe('main-abc1234');
  expect(targetDirName('branch', 'abc1234', false)).toBe('branch-abc1234');
  expect(targetDirName('branch', 'abc1234', true)).toBe('branch-abc1234-dirty');
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { branchBuildIsCurrent } from './resolve';
import { buildMismatch } from '../targets';

test('the branch build is current only while the checkout outside e2e matches it', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-resolve-'));
  const git = (args: string) =>
    execSync(`git ${args}`, { cwd: repo, stdio: 'pipe' }).toString().trim();
  git('init -q');
  fs.mkdirSync(path.join(repo, 'src'));
  fs.mkdirSync(path.join(repo, 'e2e'));
  fs.writeFileSync(path.join(repo, 'src', 'a.ts'), 'one');
  fs.writeFileSync(path.join(repo, 'e2e', 'b.ts'), 'one');
  git('add .');
  git('-c user.name=t -c user.email=t@t commit -qm init');
  const ref = git('rev-parse HEAD');
  expect(branchBuildIsCurrent(repo, ref)).toBe(true);
  fs.writeFileSync(path.join(repo, 'e2e', 'b.ts'), 'two');
  expect(branchBuildIsCurrent(repo, ref)).toBe(true);
  fs.writeFileSync(path.join(repo, 'src', 'a.ts'), 'two');
  expect(branchBuildIsCurrent(repo, ref)).toBe(false);
  fs.rmSync(repo, { recursive: true, force: true });
});

test('a served build must be the manifest build: commit, dirty flag and tree', () => {
  const expected = { sha: 'abc1234', dirty: true, ref: 'f00d' };
  expect(
    buildMismatch({ sha: 'abc1234', dirty: true, ref: 'f00d' }, expected),
  ).toBeNull();
  expect(
    buildMismatch(
      { sha: 'abc1234', dirty: false, ref: 'abc1234full' },
      expected,
    ),
  ).toContain('not');
  expect(buildMismatch({ sha: 'abc1234', dirty: true }, expected)).toContain(
    'not',
  );
});
