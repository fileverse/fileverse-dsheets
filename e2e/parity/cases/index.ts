import type { ParityCase } from '../model';
import { CUR_CASES } from './cur';
import { DATE_CASES } from './date';
import { DEC_CASES } from './dec';
import { NUM_CASES } from './num';
import { ORACLE_CASES } from './oracle';
import { PASTE_CASES } from './paste';
import { PCT_CASES } from './pct';

export const CASES: ParityCase[] = [
  ...ORACLE_CASES,
  ...NUM_CASES,
  ...PCT_CASES,
  ...DEC_CASES,
  ...CUR_CASES,
  ...DATE_CASES,
  ...PASTE_CASES,
];
