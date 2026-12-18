import { test, expect } from '@playwright/test';
import {
  AUTOFILL_CASES,
  BASE_GRID_CASES,
  COPY_PASTE_CASES,
  ENTRY_CASES,
  FORMAT_CASES,
  FORMULA_CASES,
  NO_OWN_FORMAT,
} from './cases/base-grid';
import { CASES } from './cases';
import { DATA_TYPES, POOLS, skippedValues } from './cases/pools';
import { dsheetActions } from './dsheet-steps';
import { googleActions } from './google-steps';

const NO_DSHEET_FORMATS = [
  'financial',
  'currency-rounded',
  'duration',
  'custom',
];

test('every pool has twelve slots and every gap has a reason', () => {
  for (const t of DATA_TYPES) expect(POOLS[t], t).toHaveLength(12);
  for (const p of DATA_TYPES.flatMap((t) => POOLS[t]))
    if (p.typed === null && !p.skip) expect(p.skip).toBeUndefined();
  expect(skippedValues().every((s) => s.why.length > 10)).toBe(true);
});

test('case counts: 36 entry, 44 format, 24 formula, 48 copy-paste, 24 autofill', () => {
  expect(ENTRY_CASES).toHaveLength(36);
  expect(FORMAT_CASES).toHaveLength((12 - NO_OWN_FORMAT.length) * 4);
  expect(FORMULA_CASES).toHaveLength(24);
  expect(COPY_PASTE_CASES).toHaveLength(48);
  expect(AUTOFILL_CASES).toHaveLength(24);
  expect(BASE_GRID_CASES).toHaveLength(36 + 44 + 24 + 48 + 24);
});

test('ids are unique, readable and registered', () => {
  const ids = CASES.map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of BASE_GRID_CASES) {
    expect(c.id, c.id).toMatch(/^[a-z-]+\.[a-z-]+(\.[a-z-]+)?\.[a-z-]+$/);
    expect(ids).toContain(c.id);
  }
});

test('every case has a ticket, a read range and no volatile formula', () => {
  for (const c of BASE_GRID_CASES) {
    expect(c.ticket, c.id).toBe('TEC-3480');
    expect(c.read.length, c.id).toBeGreaterThan(0);
    expect(JSON.stringify(c.steps), c.id).not.toMatch(
      /\b(TODAY|NOW|RAND|RANDBETWEEN|RANDARRAY)\(/,
    );
  }
});

test('no step needs a control dSheet lacks', () => {
  for (const c of BASE_GRID_CASES)
    for (const s of c.steps) {
      if (s.do === 'format')
        expect(NO_DSHEET_FORMATS, `${c.id} ${s.kind}`).not.toContain(s.kind);
      if (s.do === 'paste')
        expect([
          'format',
          'formula',
          'transpose',
          'column-widths',
        ]).not.toContain(s.mode ?? 'normal');
      expect(() => dsheetActions(s), c.id).not.toThrow();
      expect(() => googleActions(s), c.id).not.toThrow();
    }
});

test('typing into a formatted cell goes through the keyboard on Google', () => {
  for (const c of ENTRY_CASES) {
    const typed = c.steps.filter((s) => s.do === 'type');
    if (c.id.endsWith('retype-over-other-type'))
      // the setup pool goes in by API; the pool under test by keyboard
      expect(
        typed.some((s) => s.do === 'type' && s.drive === 'ui'),
        c.id,
      ).toBe(true);
    else
      for (const s of typed)
        if (s.do === 'type') expect(s.drive, `${c.id} ${s.at}`).toBe('ui');
  }
  for (const c of FORMAT_CASES)
    for (const s of c.steps)
      if (s.do === 'type' && s.text === '5')
        expect(s.drive, `${c.id} ${s.at}`).toBe('ui');
});

test('formula cases read the formulas on the pool and on the changed copy', () => {
  for (const c of FORMULA_CASES) {
    const typed = c.steps.filter((s) => s.do === 'type');
    const inB = typed.filter((s) => s.do === 'type' && /^B\d$/.test(s.at));
    const inE = typed.filter((s) => s.do === 'type' && /^E\d$/.test(s.at));
    expect(inB.length, c.id).toBeGreaterThanOrEqual(3);
    expect(inE.length, c.id).toBe(inB.length);
    for (const s of inE)
      if (s.do === 'type') expect(s.text, c.id).not.toMatch(/\bA\d/);
  }
});

test('copy-paste cases copy before they paste', () => {
  for (const c of COPY_PASTE_CASES) {
    const flow = c.steps.filter((s) => s.do === 'copy' || s.do === 'paste');
    expect(flow.length % 2, c.id).toBe(0);
    flow.forEach((s, i) => expect(s.do, c.id).toBe(i % 2 ? 'paste' : 'copy'));
  }
});

test('autofill cases fill from a typed seed', () => {
  for (const c of AUTOFILL_CASES)
    expect(
      c.steps.some((s) => s.do === 'fill'),
      c.id,
    ).toBe(true);
});
