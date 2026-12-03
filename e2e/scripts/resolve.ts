import { execSync } from 'node:child_process';

const git = (args: string, cwd: string) =>
  execSync(`git ${args}`, { cwd }).toString().trim();

export const targetDirName = (name: string, sha: string, dirty: boolean) =>
  `${name}-${sha}${dirty ? '-dirty' : ''}`;

export function resolveTargets(repo: string) {
  const mainRef =
    process.env.E2E_MAIN_REF ?? git('merge-base origin/main HEAD', repo);
  const head = git('rev-parse HEAD', repo);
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
      ref: '9496757',
      sha: short('9496757'),
      dirty: false,
    },
  ];
}
