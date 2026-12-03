import type { Page } from '@playwright/test';
import type { CellExpectation, KnownIssue, LegName } from '../report/verdict';
import type { Snapshot } from '../read/types';
import type { ExportKind } from '../read/export';

export type Steps = (page: Page) => Promise<void>;

type SplitBase = {
  setup?: Steps;
  a: Steps;
  b: Steps;
  order: 'parallel' | 'a-then-b';
  offline?: 'both' | 'b';
  then?: { b: Steps; check: (snap: Snapshot) => string[] };
};

export type TwoWindowSplit = SplitBase &
  (
    | { convergesInV1: true; check?: (snap: Snapshot) => string[] }
    | { convergesInV1: false; check: (snap: Snapshot) => string[] }
  );

export type Scenario = {
  id: string;
  title: string;
  legs: LegName[];
  intended: CellExpectation[];
  known: KnownIssue[];
  steps: Steps;
  twoWindows?: TwoWindowSplit;
  exports?: ExportKind[];
  timeoutMs?: number;
};

export const scenario = (
  id: string,
  title: string,
  steps: Steps,
  extra: Partial<Omit<Scenario, 'id' | 'title' | 'steps'>> = {},
): Scenario => ({
  id,
  title,
  legs: ['prop-off', 'store-on', 'two-windows'],
  intended: [],
  known: [],
  steps,
  ...extra,
});

export const splitOf = (s: Scenario): TwoWindowSplit =>
  s.twoWindows ?? {
    a: s.steps,
    b: async () => undefined,
    order: 'a-then-b',
    convergesInV1: true,
  };
