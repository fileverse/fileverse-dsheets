import { test, expect } from '@playwright/test';
import { CASES } from './cases';
import { CUR_CASES } from './cases/cur';
import { dsheetActions } from './dsheet-steps';
import { googleActions } from './google-steps';

const steps = CUR_CASES.flatMap((c) => c.steps);

test('the four CUR cases of spec 8.2 are all registered', () => {
  expect(CUR_CASES.map((c) => c.id)).toEqual(
    [1, 2, 3, 4].map((n) => `CUR-0${n}`),
  );
  const ids = CASES.map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of CUR_CASES) expect(ids).toContain(c.id);
});

test('every CUR case has a ticket, something to read and no volatile formula', () => {
  for (const c of CUR_CASES) {
    expect(c.ticket).toBe('TEC-2131');
    expect(c.read.length).toBeGreaterThan(0);
  }
  for (const s of steps)
    if (s.do === 'type') expect(s.text).not.toMatch(/\b(TODAY|NOW|RAND\w*)\(/i);
});

test('typing into an already formatted cell goes through the UI', () => {
  for (const c of CUR_CASES) {
    const formatted = new Set<string>();
    for (const s of c.steps) {
      if (s.do === 'format') formatted.add(s.at);
      if (s.do === 'type' && formatted.has(s.at))
        expect(s.drive, `${c.id} ${s.at}`).toBe('ui');
    }
  }
});

test('every CUR step has a driver on both sides', () => {
  for (const s of steps) {
    expect(dsheetActions(s).length).toBeGreaterThan(0);
    expect(googleActions(s).length).toBeGreaterThan(0);
  }
});

test('every CUR format step may leave the cell as it was', () => {
  for (const s of steps)
    if (s.do === 'format') expect(s).toMatchObject({ noChangeOk: true });
});

test('clear and move steps map to each side', () => {
  const clear = { do: 'clear', at: 'A1' } as const;
  const move = { do: 'move', from: 'D1', to: 'D6' } as const;
  expect(dsheetActions(clear)).toEqual([{ kind: 'clear', at: 'A1' }]);
  expect(googleActions(clear)).toEqual([{ kind: 'clear', at: 'A1' }]);
  const moved = [{ kind: 'move', from: 'D1', to: 'D6' }];
  expect(dsheetActions(move)).toEqual(moved);
  expect(googleActions(move)).toEqual(moved);
});
