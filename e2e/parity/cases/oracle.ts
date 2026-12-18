import { parityCase, type ParityCase, type ParityStep } from '../model';
import type { CaseResult } from '../report';

// Planted cases (spec 6.6): they prove the comparator before any other verdict
// in the run is believed.
export const ORC_01 = parityCase({
  id: 'ORC-01',
  title: 'the same value on both sides is SAME',
  ticket: 'TEC-3461',
  steps: [{ do: 'type', at: 'A1', text: 'abc' }],
  read: ['A1'],
});

export const ORC_02 = parityCase({
  id: 'ORC-02',
  title: 'a different value on each side differs in A1 only',
  ticket: 'TEC-3461',
  steps: [{ do: 'type', at: 'A1', text: '1' }],
  googleSteps: [{ do: 'type', at: 'A1', text: '2' }],
  read: ['A1:B2'],
});

const MIXED = [
  '12',
  '12.50',
  '-3',
  '0012',
  '1,234',
  'abc',
  '12abc',
  'TRUE',
  '5%',
  '21/01/2026',
];

const typed = (col: string, drive: 'ui' | 'api'): ParityStep[] =>
  MIXED.map((text, i) => ({ do: 'type', at: `${col}${i + 1}`, text, drive }));

// Calibration (spec 4 and 7): the API may only stand in for typing if it reads
// back the same.
export const CAL_01 = parityCase({
  id: 'CAL-01',
  title: 'UI typing and API typing read back the same',
  ticket: 'TEC-3461',
  steps: typed('A', 'ui'),
  googleSteps: [...typed('A', 'ui'), ...typed('B', 'api')],
  calibrate: { ui: 'A1:A10', api: 'B1:B10' },
  read: ['A1:A10'],
});

export const ORACLE_CASES: ParityCase[] = [ORC_01, ORC_02, CAL_01];

export const ORACLE_IDS: string[] = [ORC_01.id, ORC_02.id];

export function oracleProblems(rows: CaseResult[]): string[] {
  const out: string[] = [];
  const found = (id: string) => rows.find((r) => r.id === id);
  const same = found(ORC_01.id);
  if (same && same.verdict !== 'SAME')
    out.push(`${ORC_01.id} is ${same.verdict}, expected SAME`);
  const planted = found(ORC_02.id);
  if (planted) {
    const cells = [...new Set(planted.diffs.map((d) => d.cell))].join(', ');
    if (planted.verdict !== 'NEW' || cells !== 'A1')
      out.push(
        `${ORC_02.id} is ${planted.verdict} in ${cells || 'no cell'}, expected NEW in A1 only`,
      );
  }
  return out;
}
