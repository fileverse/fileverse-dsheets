import { execSync } from 'node:child_process';

const git = (args: string, cwd: string) =>
  execSync(`git ${args}`, { cwd }).toString().trim();

export const targetDirName = (name: string, sha: string, dirty: boolean) =>
  `${name}-${sha}${dirty ? '-dirty' : ''}`;

export function branchBuildIsCurrent(repo: string, ref: string) {
  try {
    execSync(`git diff --quiet ${ref} -- . ":(exclude)e2e"`, {
      cwd: repo,
      stdio: 'pipe',
    });
    return true;
  } catch {
    return false;
  }
}

export function resolveTargets(repo: string) {
  const full = (ref: string) => git(`rev-parse ${ref}`, repo);
  const mainRef = full(
    process.env.E2E_MAIN_REF ?? git('merge-base origin/main HEAD', repo),
  );
  const head = full('HEAD');
  const stashed = git('stash create', repo);
  const short = (ref: string) => git(`rev-parse --short ${ref}`, repo);
  return [
    { name: 'main' as const, ref: mainRef, sha: short(mainRef), dirty: false },
    {
      name: 'branch' as const,
      ref: stashed || head,
      sha: short(head),
      dirty: !!stashed,
    },
    {
      name: 'known-bad' as const,
      ref: full('9496757'),
      sha: short('9496757'),
      dirty: false,
    },
  ];
}
