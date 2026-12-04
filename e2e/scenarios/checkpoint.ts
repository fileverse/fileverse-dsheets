import type { Page } from '@playwright/test';
import { readSettled } from '../read/page';
import { diffSnapshots, type DiffEntry } from '../read/diff';
import type { Checkpoint } from '../read/types';

const taken = new WeakMap<Page, Checkpoint[]>();

export async function checkpoint(page: Page, label: string) {
  taken.set(page, [
    ...(taken.get(page) ?? []),
    { label, snap: await readSettled(page) },
  ]);
}

export const checkpointsOf = (page: Page) => taken.get(page) ?? [];

export function checkpointDiffs(
  left: Checkpoint[],
  right: Checkpoint[],
): DiffEntry[] {
  const labels = [...new Set([...left, ...right].map((c) => c.label))];
  return labels.flatMap((label) => {
    const a = left.find((c) => c.label === label);
    const b = right.find((c) => c.label === label);
    if (!a || !b)
      return [
        {
          tab: '*',
          cell: null,
          field: `${label}:checkpoint`,
          left: !!a,
          right: !!b,
        },
      ];
    return diffSnapshots(a.snap, b.snap).map((d) => ({
      ...d,
      field: `${label}:${d.field}`,
    }));
  });
}
