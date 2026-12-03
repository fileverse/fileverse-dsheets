import { diffSnapshots, formatDiff, type DiffEntry } from '../read/diff';
import type { Snapshot } from '../read/types';

type Side = { after: Snapshot; reloaded: Snapshot };

export function legDiffs(l: Side, r: Side): DiffEntry[] {
  const after = diffSnapshots(l.after, r.after);
  const shown = new Set(after.map(formatDiff));
  const reloaded = diffSnapshots(l.reloaded, r.reloaded)
    .filter((d) => !shown.has(formatDiff(d)))
    .map((d) => ({ ...d, field: `reloaded:${d.field}` }));
  const leftLoss = new Set(diffSnapshots(l.after, l.reloaded).map(formatDiff));
  const loss = diffSnapshots(r.after, r.reloaded)
    .filter((d) => !leftLoss.has(formatDiff(d)))
    .map((d) => ({ ...d, field: `reload:${d.field}` }));
  return [...after, ...reloaded, ...loss];
}
