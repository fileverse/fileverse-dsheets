import { test, expect } from '@playwright/test';
import { PCT_CASES } from './cases/pct';
import { dsheetActions } from './dsheet-steps';
import { googleActions } from './google-steps';

const steps = PCT_CASES.flatMap((c) => c.steps);

test('the five PCT cases of spec 8.2 are all there', () => {
  expect(PCT_CASES.map((c) => c.id)).toEqual(
    [1, 2, 3, 4, 5].map((n) => `PCT-0${n}`),
  );
  for (const c of PCT_CASES) {
    expect(c.ticket).toBe('TEC-2129');
    expect(c.read.length).toBeGreaterThan(0);
  }
  for (const s of steps)
    if (s.do === 'type') expect(s.text).not.toMatch(/\b(TODAY|NOW|RAND\w*)\(/i);
});

test('typing into an already formatted cell goes through the UI', () => {
  for (const c of PCT_CASES) {
    const formatted = new Set<string>();
    for (const s of c.steps) {
      if (s.do === 'format') formatted.add(s.at);
      if (s.do === 'type' && formatted.has(s.at))
        expect(s.drive, `${c.id} ${s.at}`).toBe('ui');
    }
  }
});

test('every PCT step has a driver on both sides', () => {
  for (const s of steps) {
    expect(dsheetActions(s).length).toBeGreaterThan(0);
    expect(googleActions(s).length).toBeGreaterThan(0);
  }
});

// A button that does nothing in dSheet is a difference to compare, not a fault.
test('a format step that may change nothing says so to the dSheet driver', () => {
  const step = { do: 'format', at: 'A1', kind: 'decimal+' } as const;
  expect(dsheetActions({ ...step, noChangeOk: true })).toEqual([
    { kind: 'format', at: 'A1', op: 'decimal+', noChangeOk: true },
  ]);
  expect(dsheetActions(step)).toEqual([
    { kind: 'format', at: 'A1', op: 'decimal+' },
  ]);
  const pct05 = PCT_CASES[4].steps.filter(
    (s) => s.do === 'format' && s.kind.startsWith('decimal'),
  );
  expect(pct05.length).toBeGreaterThan(0);
  for (const s of pct05) expect(s).toMatchObject({ noChangeOk: true });
});
