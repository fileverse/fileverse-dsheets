import { test, expect } from '@playwright/test';
import { CASES } from './cases';
import { PASTE_CASES } from './cases/paste';
import { clipboardKeys, tableShape } from './clipboard-shape';
import { dsheetActions } from './dsheet-steps';
import { googleActions } from './google-steps';

const steps = PASTE_CASES.flatMap((c) => c.steps);

test('the nine PST cases of spec 8.2 are all registered', () => {
  expect(PASTE_CASES.map((c) => c.id)).toEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `PST-0${n}`),
  );
  const ids = CASES.map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of PASTE_CASES) expect(ids).toContain(c.id);
});

test('every PST case has a ticket, something to read and no volatile formula', () => {
  for (const c of PASTE_CASES) {
    expect(c.ticket).toBe('TEC-2073');
    expect(c.read.length).toBeGreaterThan(0);
  }
  for (const s of steps)
    if (s.do === 'type') expect(s.text).not.toMatch(/\b(TODAY|NOW|RAND\w*)\(/i);
});

test('every PST step has a driver on both sides', () => {
  for (const s of steps) {
    expect(dsheetActions(s).length).toBeGreaterThan(0);
    expect(googleActions(s).length).toBeGreaterThan(0);
  }
});

test('table structure keeps rows, cells and spans, not styling', () => {
  const html =
    '<meta charset="utf-8"><table style="x"><colgroup><col/></colgroup><tbody>' +
    '<tr style="h"><td colspan="2" data-a="1"><b>h</b></td></tr>' +
    "<tr><th rowspan='2'>a</th><td>b</td></tr></tbody></table>";
  expect(tableShape(html)).toBe('[c2][r2,1]');
  expect(tableShape('<span>x</span>')).toBe('no table');
});

test('a clipboard read gives an exact text entry and a structure entry', () => {
  expect(
    clipboardKeys('A1:B1', {
      text: 'a\tb',
      html: '<table><tr><td>a</td><td>b</td></tr></table>',
    }),
  ).toEqual({
    'clipboard A1:B1 text': 'a\tb',
    'clipboard A1:B1 html': '[1,1]',
  });
});
