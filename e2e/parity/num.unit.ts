import { test, expect } from '@playwright/test';
import { CASES } from './cases';
import { NUM_CASES } from './cases/num';
import { dsheetActions } from './dsheet-steps';
import { googleActions } from './google-steps';

const steps = NUM_CASES.flatMap((c) => [...c.steps, ...(c.googleSteps ?? [])]);

test('the six NUM cases of spec 8.2 are all registered', () => {
  expect(NUM_CASES.map((c) => c.id)).toEqual(
    [1, 2, 3, 4, 5, 6].map((n) => `NUM-0${n}`),
  );
  const ids = CASES.map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of NUM_CASES) expect(ids).toContain(c.id);
});

test('every NUM case has a ticket, something to read and no volatile formula', () => {
  for (const c of NUM_CASES) {
    expect(c.ticket).toBe('TEC-2132');
    expect(c.read.length).toBeGreaterThan(0);
  }
  for (const s of steps)
    if (s.do === 'type') expect(s.text).not.toMatch(/\b(TODAY|NOW|RAND\w*)\(/i);
});

// The API may read a value differently once the cell carries a format.
test('typing into an already formatted cell goes through the UI', () => {
  for (const c of NUM_CASES) {
    const formatted = new Set<string>();
    for (const s of c.steps) {
      if (s.do === 'format') formatted.add(s.at);
      if (s.do === 'type' && formatted.has(s.at))
        expect(s.drive, `${c.id} ${s.at}`).toBe('ui');
    }
  }
});

test('every NUM step has a driver on both sides', () => {
  for (const s of steps) {
    expect(dsheetActions(s).length).toBeGreaterThan(0);
    expect(googleActions(s).length).toBeGreaterThan(0);
  }
});

test('a wrap step maps to each side', () => {
  const step = { do: 'wrap', at: 'A1', mode: 'clip' } as const;
  expect(dsheetActions(step)).toEqual([
    { kind: 'wrap', at: 'A1', mode: 'clip' },
  ]);
  expect(googleActions(step)).toEqual([
    { kind: 'wrap', at: 'A1', mode: 'clip' },
  ]);
});
