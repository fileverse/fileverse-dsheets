import { latestAttempts, legKey as id, type LegRecord } from './record';
const good = new Set(['PASS', 'EXPECTED', 'KNOWN']);

export function compareRuns(before: LegRecord[], after: LegRecord[]) {
  const judged = (r: LegRecord) => r.right !== 'known-bad';
  const latest = (records: LegRecord[]) =>
    latestAttempts(records).map((l) => l.latest);
  const was = new Map(
    latest(before)
      .filter(judged)
      .map((r) => [id(r), r.verdict]),
  );
  const changed: string[] = [];
  const newFailures: string[] = [];
  const fixed: string[] = [];
  for (const r of latest(after).filter(judged)) {
    const prev = was.get(id(r));
    if (!prev || prev === r.verdict) continue;
    const line = `${id(r)}: ${prev} -> ${r.verdict}`;
    changed.push(line);
    if (good.has(prev) && !good.has(r.verdict)) newFailures.push(line);
    if (!good.has(prev) && good.has(r.verdict)) fixed.push(line);
  }
  return { changed, newFailures, fixed };
}
