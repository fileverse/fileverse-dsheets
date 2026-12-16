import type { ParityCase } from '../model';
import { ORACLE_CASES } from './oracle';
import { PCT_CASES } from './pct';

export const CASES: ParityCase[] = [...ORACLE_CASES, ...PCT_CASES];
