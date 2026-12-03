import { diffSnapshots, type DiffEntry } from '../read/diff';
import type { ExportKind } from '../read/export';
import type { Snapshot } from '../read/types';

export type ExportResult = {
  kind: ExportKind;
  snap: Snapshot | null;
  issue?: string;
};

export function compareExports(
  kinds: ExportKind[],
  left: ExportResult[],
  right: ExportResult[],
): { diffs: DiffEntry[]; failedBoth?: string } {
  const failed: string[] = [];
  const diffs = kinds.flatMap((kind) => {
    const a = left.find((e) => e.kind === kind);
    const b = right.find((e) => e.kind === kind);
    const prefix = kind === 'xlsx' ? 'export' : kind;
    if (a?.issue && b?.issue) {
      failed.push(
        `${kind} export failed on both sides: ${a.issue} / ${b.issue}`,
      );
      return [];
    }
    return [
      ...(a?.issue !== b?.issue
        ? [
            {
              tab: '*',
              cell: null,
              field: prefix,
              left: a?.issue ?? 'ok',
              right: b?.issue ?? 'ok',
            },
          ]
        : []),
      ...(a?.snap && b?.snap
        ? diffSnapshots(a.snap, b.snap).map((d) => ({
            ...d,
            field: `${prefix}:${d.field}`,
          }))
        : []),
    ];
  });
  return { diffs, ...(failed.length ? { failedBoth: failed.join('; ') } : {}) };
}

export const exportCheckpoints = (results: ExportResult[]) =>
  results.flatMap((e) =>
    e.snap
      ? [{ label: e.kind === 'xlsx' ? 'export' : e.kind, snap: e.snap }]
      : [],
  );
