import { test, expect } from '@playwright/test';
import { CASES } from './cases';
import { DEC_CASES } from './cases/dec';
import { dsheetActions } from './dsheet-steps';
import { googleActions } from './google-steps';

const steps = DEC_CASES.flatMap((c) => c.steps);

test('the six DEC cases of spec 8.2 are all registered', () => {
  expect(DEC_CASES.map((c) => c.id)).toEqual(
    [1, 2, 3, 4, 5, 6].map((n) => `DEC-0${n}`),
  );
  const ids = CASES.map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of DEC_CASES) expect(ids).toContain(c.id);
});

test('every DEC case has a ticket, something to read and no volatile formula', () => {
  for (const c of DEC_CASES) {
    expect(c.ticket).toBe('TEC-2130');
    expect(c.read.length).toBeGreaterThan(0);
  }
  for (const s of steps)
    if (s.do === 'type') expect(s.text).not.toMatch(/\b(TODAY|NOW|RAND\w*)\(/i);
});

test('typing into an already formatted cell goes through the UI', () => {
  for (const c of DEC_CASES) {
    const formatted = new Set<string>();
    for (const s of c.steps) {
      if (s.do === 'format') formatted.add(s.at);
      if (s.do === 'type' && formatted.has(s.at))
        expect(s.drive, `${c.id} ${s.at}`).toBe('ui');
    }
  }
});

test('every DEC step has a driver on both sides', () => {
  for (const s of steps) {
    expect(dsheetActions(s).length).toBeGreaterThan(0);
    expect(googleActions(s).length).toBeGreaterThan(0);
  }
});

// A button that does nothing in dSheet is a difference to compare, not a fault.
test('every DEC format step may leave the cell as it was', () => {
  for (const s of steps)
    if (s.do === 'format') expect(s).toMatchObject({ noChangeOk: true });
});

test('only the floating-point case sets a tolerance', () => {
  expect(DEC_CASES.filter((c) => c.tolerance).map((c) => c.id)).toEqual([
    'DEC-05',
  ]);
});
