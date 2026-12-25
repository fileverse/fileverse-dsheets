import type { ParityCase } from '../model';
import { BASE_GRID_CASES } from './base-grid';
import { FIND_REPLACE_CASES } from './find-replace';
import { ORACLE_CASES } from './oracle';
import { SORT_CASES } from './sort';
import { STRUCTURE_CASES } from './structure';

// Only the harness self-checks (ORC, CAL) live here. Add an area file per
// feature and spread it below; see ../README.md "Adding an area".
export const CASES: ParityCase[] = [
  ...ORACLE_CASES,
  ...BASE_GRID_CASES,
  ...SORT_CASES,
  ...FIND_REPLACE_CASES,
  ...STRUCTURE_CASES,
];
