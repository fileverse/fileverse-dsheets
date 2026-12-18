import type { ParityCase } from '../model';
import { ORACLE_CASES } from './oracle';

// Only the harness self-checks (ORC, CAL) live here. Add an area file per
// feature and spread it below; see ../README.md "Adding an area".
export const CASES: ParityCase[] = [...ORACLE_CASES];
