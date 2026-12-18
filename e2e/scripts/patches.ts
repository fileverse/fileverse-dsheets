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
