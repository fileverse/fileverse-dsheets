import type { Page } from '@playwright/test';
import type { CellExpectation, KnownIssue, LegName } from '../report/verdict';
import type { Snapshot } from '../read/types';

export type Steps = (page: Page) => Promise<void>;

export type TwoWindowSplit = {
  setup?: Steps;
  a: Steps;
  b: Steps;
  order: 'parallel' | 'a-then-b';
  convergesInV1: boolean;
  check?: (snap: Snapshot) => string[];
};

export type Scenario = {
  id: string;
  title: string;
  legs: LegName[];
  intended: CellExpectation[];
  known: KnownIssue[];
  steps: Steps;
  twoWindows?: TwoWindowSplit;
  timeoutMs?: number;
};
