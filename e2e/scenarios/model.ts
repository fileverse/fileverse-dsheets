import type { Page } from '@playwright/test';
import type { CellExpectation, KnownIssue, LegName } from '../report/verdict';

export type Scenario = {
  id: string;
  title: string;
  legs: LegName[];
  intended: CellExpectation[];
  known: KnownIssue[];
  steps: (page: Page) => Promise<void>;
};
