import { test, expect } from '@playwright/test';
import { CASES } from './cases';
import { DATE_CASES } from './cases/date';
import { dsheetActions } from './dsheet-steps';
import { googleActions } from './google-steps';

const steps = DATE_CASES.flatMap((c) => c.steps);

test('the six DATE cases of spec 8.2 are all registered', () => {
  expect(DATE_CASES.map((c) => c.id)).toEqual(
    [1, 2, 3, 4, 5, 6].map((n) => `DATE-0${n}`),
  );
  const ids = CASES.map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of DATE_CASES) expect(ids).toContain(c.id);
});

test('every DATE case has a ticket, something to read and no volatile formula', () => {
  for (const c of DATE_CASES) {
    expect(c.ticket).toBe('TEC-2124');
    expect(c.read.length).toBeGreaterThan(0);
  }
  for (const s of steps)
    if (s.do === 'type') expect(s.text).not.toMatch(/\b(TODAY|NOW|RAND\w*)\(/i);
});

test('typing into an already formatted cell goes through the UI', () => {
  for (const c of DATE_CASES) {
    const formatted = new Set<string>();
    for (const s of c.steps) {
      if (s.do === 'format') formatted.add(s.at);
      if (s.do === 'type' && formatted.has(s.at))
        expect(s.drive, `${c.id} ${s.at}`).toBe('ui');
    }
  }
});

test('every DATE step has a driver on both sides', () => {
  for (const s of steps) {
    expect(dsheetActions(s).length).toBeGreaterThan(0);
    expect(googleActions(s).length).toBeGreaterThan(0);
  }
});

test('every DATE format step may leave the cell as it was', () => {
  for (const s of steps)
    if (s.do === 'format') expect(s).toMatchObject({ noChangeOk: true });
});

test('a paste-text step maps to each side', () => {
  const step = { do: 'paste-text', at: 'A1', text: 'a\nb' } as const;
  const action = [{ kind: 'paste-text', at: 'A1', text: 'a\nb' }];
  expect(dsheetActions(step)).toEqual(action);
  expect(googleActions(step)).toEqual(action);
});
