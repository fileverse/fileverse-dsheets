import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { CONNECT_ON_OPEN } from './patches';

const git = (args: string, cwd: string, env: NodeJS.ProcessEnv = process.env) =>
  execSync(`git ${args}`, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    .toString()
    .trim();

export const targetDirName = (name: string, ref: string) =>
  `${name}-${ref.slice(0, 10)}`;

export function checkoutTree(repo: string): string {
  const index = path.join(
    os.tmpdir(),
    `e2e-index-${process.pid}-${Date.now()}`,
  );
  fs.copyFileSync(
    path.resolve(repo, git('rev-parse --git-path index', repo)),
    index,
  );
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    git('add -A -- . ":(exclude)e2e"', repo, env);
    git('rm -r -q --cached --ignore-unmatch -- e2e', repo, env);
    return git('write-tree', repo, env);
  } finally {
    fs.rmSync(index, { force: true });
  }
}

export const branchBuildIsCurrent = (repo: string, ref: string) =>
  checkoutTree(repo) === ref;

export function resolveTargets(repo: string) {
  const full = (ref: string) => git(`rev-parse ${ref}`, repo);
  const short = (ref: string) => git(`rev-parse --short ${ref}`, repo);
  const mainRef = full(
    process.env.E2E_MAIN_REF ?? git('merge-base origin/main HEAD', repo),
  );
  const dirty = git('status --porcelain -- . ":(exclude)e2e"', repo) !== '';
  return [
    {
      name: 'main' as const,
      ref: mainRef,
      sha: short(mainRef),
      dirty: false,
      patches: [CONNECT_ON_OPEN],
    },
    {
      name: 'branch' as const,
      ref: checkoutTree(repo),
      sha: short('HEAD'),
      dirty,
      patches: [] as string[],
    },
    {
      name: 'known-bad' as const,
      ref: full('9496757'),
      sha: short('9496757'),
      dirty: false,
      patches: [] as string[],
    },
  ];
}
