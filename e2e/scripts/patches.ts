export const CONNECT_ON_OPEN = 'connect-on-open';

const ANCHOR = '        isOwner: collabIsOwner,\n';

export function connectOnOpen(source: string): {
  text: string;
  applied: boolean;
} {
  if (source.includes('livePresence:')) return { text: source, applied: false };
  if (!source.includes(ANCHOR))
    throw new Error(
      'connect-on-open: "isOwner: collabIsOwner," not found in demo/src/App.tsx',
    );
  return {
    text: source.replace(ANCHOR, `${ANCHOR}        livePresence: true,\n`),
    applied: true,
  };
}

export type Stamp = {
  ref?: string;
  envStat?: string | null;
  patches?: string[];
};

export const needsRebuild = (
  stamp: Stamp | null,
  ref: string,
  envStat: string | null,
) => !stamp || stamp.ref !== ref || (stamp.envStat ?? null) !== envStat;

export const reuseStamp = <S extends Stamp>(
  stamp: S,
  now: { sha: string; dirty: boolean },
) => ({ ...stamp, sha: now.sha, dirty: now.dirty });
