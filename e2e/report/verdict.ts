import type { DiffEntry } from '../read/diff';
import type { Snapshot } from '../read/types';

export type LegName = 'prop-off' | 'store-on' | 'two-windows';
export type Verdict =
  | 'PASS'
  | 'REGRESSION'
  | 'FAIL'
  | 'EXPECTED'
  | 'KNOWN'
  | 'FLAKY'
  | 'NOT RUN'
  | 'BLOCKED';
type Scalar = string | number | boolean | null;

export type CellExpectation = {
  leg: LegName;
  tab: string;
  cell: string;
  field: 'text' | 'formula' | 'value' | 'style';
  left: Scalar;
  right: Scalar;
};
export type KnownIssue = CellExpectation & { id: string };

export const read = (s: Snapshot, e: CellExpectation): Scalar =>
  s.tabs.find((t) => t.name === e.tab)?.cells[e.cell]?.[e.field] ?? null;

const covers = (d: DiffEntry, e: CellExpectation) =>
  d.tab === e.tab && d.cell === e.cell && d.field === e.field;

const exactly = (d: DiffEntry, e: CellExpectation) =>
  covers(d, e) && d.left === e.left && d.right === e.right;

export function judge(input: {
  leg: LegName;
  diffs: DiffEntry[];
  left: Snapshot;
  right: Snapshot;
  intended: CellExpectation[];
  known: KnownIssue[];
  failingEvents: string[];
}) {
  const mine = input.intended.filter((e) => e.leg === input.leg);
  const unmet = mine.filter(
    (e) => read(input.left, e) !== e.left || read(input.right, e) !== e.right,
  );
  const rest = input.diffs.filter((d) => !mine.some((e) => exactly(d, e)));
  const known = input.known.filter((k) => k.leg === input.leg);
  const knownHits = new Set<string>();
  const unexplained = rest.filter((d) => {
    const hit = known.find((k) => exactly(d, k));
    if (hit) knownHits.add(hit.id);
    return !hit;
  });
  const bad = input.leg === 'prop-off' ? 'REGRESSION' : 'FAIL';
  let verdict: Verdict;
  if (unmet.length || unexplained.length || input.failingEvents.length)
    verdict = bad;
  else if (knownHits.size) verdict = 'KNOWN';
  else if (mine.some((e) => e.left !== e.right)) verdict = 'EXPECTED';
  else verdict = 'PASS';
  return { verdict, unexplained, unmet, knownHits: [...knownHits] };
}
