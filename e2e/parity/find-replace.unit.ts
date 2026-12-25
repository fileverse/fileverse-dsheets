import { test, expect } from '@playwright/test';
import { CASES } from './cases';
import { FIND_REPLACE_CASES } from './cases/find-replace';
import { DATA_TYPES, POOLS } from './cases/pools';
import { dsheetActions } from './dsheet-steps';
import { googleActions } from './google-steps';
import { resolveFindText, stepLabel, type ParityStep } from './model';

// The pool types that have a find and replace case: `empty` has nothing to find.
const TYPES = DATA_TYPES.filter((t) => t !== 'empty');

test('22 cases: find-column and replace-range for each of the 11 types with something to find', () => {
  expect(FIND_REPLACE_CASES).toHaveLength(22);
  for (const t of TYPES)
    for (const kind of ['find-column', 'replace-range'])
      expect(
        FIND_REPLACE_CASES.map((c) => c.id),
        `${t} ${kind}`,
      ).toContain(`find-replace.${t}.${kind}`);
});

test('cases are registered, with a ticket, a read range and no volatile formula', () => {
  const ids = CASES.map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of FIND_REPLACE_CASES) {
    expect(ids, c.id).toContain(c.id);
    expect(c.ticket, c.id).toBe('TEC-3480');
    expect(c.read.length, c.id).toBeGreaterThan(0);
    expect(JSON.stringify(c.steps), c.id).not.toMatch(
      /\b(TODAY|NOW|RAND|RANDBETWEEN|RANDARRAY)\(/,
    );
  }
});

test('every case has at least three variants of the search', () => {
  for (const c of FIND_REPLACE_CASES) {
    const runs = c.steps.filter((s) => s.do === 'find-replace');
    expect(runs.length, c.id).toBeGreaterThanOrEqual(3);
  }
  for (const c of FIND_REPLACE_CASES.filter((x) =>
    x.id.endsWith('find-column'),
  )) {
    const runs = c.steps.flatMap((s) => (s.do === 'find-replace' ? [s] : []));
    expect(
      runs.some((s) => s.entireCell),
      c.id,
    ).toBe(true);
    expect(
      runs.some((s) => s.matchCase),
      c.id,
    ).toBe(true);
    expect(
      runs.some((s) => s.formulas),
      c.id,
    ).toBe(true);
    expect(
      runs.some((s) => typeof s.find !== 'string' && s.find.part),
      c.id,
    ).toBe(true);
  }
});

test('every search reads its text from a column nothing replaces in', () => {
  for (const c of FIND_REPLACE_CASES) {
    const runs = c.steps.flatMap((s) => (s.do === 'find-replace' ? [s] : []));
    const colOf = (ref: string) => /^[A-Z]+/.exec(ref)![0];
    const searched = new Set(
      runs.flatMap((s) => {
        const [a, b] = s.in.split(':').map(colOf);
        return [a, b];
      }),
    );
    for (const s of runs)
      for (const t of [s.find, s.replace])
        if (typeof t !== 'string')
          expect(searched.has(colOf(t.shown)), `${c.id} ${t.shown}`).toBe(
            false,
          );
  }
});

test('every case types the whole pool in each column it searches', () => {
  for (const c of FIND_REPLACE_CASES) {
    const t = TYPES.find((d) => c.id.startsWith(`find-replace.${d}.`))!;
    const typed = POOLS[t].filter((p) => p.typed !== null).length;
    const runs = c.steps.flatMap((s) => (s.do === 'find-replace' ? [s] : []));
    const cols = new Set(runs.flatMap((s) => s.in.match(/[A-Z]+(?=\d)/g)!));
    for (const col of cols) {
      const block = c.steps.find(
        (s) => s.do === 'type-column' && s.at === `${col}1`,
      );
      expect(block, `${c.id} column ${col}`).toBeTruthy();
      if (block?.do === 'type-column')
        expect(block.texts.filter((x) => x !== null).length).toBe(typed);
    }
  }
});

test('replace-range covers the range, a single column, undo and redo', () => {
  for (const c of FIND_REPLACE_CASES.filter((x) =>
    x.id.endsWith('replace-range'),
  )) {
    const runs = c.steps.flatMap((s) => (s.do === 'find-replace' ? [s] : []));
    const cols = (r: string) => r.split(':').map((x) => /^[A-Z]+/.exec(x)![0]);
    expect(
      runs.some((s) => cols(s.in)[0] !== cols(s.in)[1]),
      `${c.id} a range of two columns`,
    ).toBe(true);
    expect(
      runs.some((s) => cols(s.in)[0] === cols(s.in)[1]),
      `${c.id} a single column`,
    ).toBe(true);
    expect(
      c.steps.some((s) => s.do === 'undo'),
      c.id,
    ).toBe(true);
    expect(
      c.steps.some((s) => s.do === 'redo'),
      c.id,
    ).toBe(true);
  }
});

test('no case replaces with nothing: dSheet disables Replace all then', () => {
  for (const c of FIND_REPLACE_CASES)
    for (const s of c.steps)
      if (s.do === 'find-replace') expect(s.replace, c.id).not.toBe('');
});

test('a search text is typed text, the shown text of a cell, or a part of it', () => {
  const shown = (ref: string) => ({ K1: 'Thursday', K2: 'a' })[ref] ?? '';
  expect(resolveFindText('abc', shown)).toBe('abc');
  expect(resolveFindText({ shown: 'K1' }, shown)).toBe('Thursday');
  expect(resolveFindText({ shown: 'K1', part: 'half' }, shown)).toBe('Thur');
  // a one-character text has no half: the character itself is searched
  expect(resolveFindText({ shown: 'K2', part: 'half' }, shown)).toBe('a');
  expect(() => resolveFindText({ shown: 'K9' }, shown)).toThrow(/K9/);
});

test('a find-replace step maps to one action on each side', () => {
  const step: ParityStep = {
    do: 'find-replace',
    find: { shown: 'K1' },
    replace: '',
    in: 'A1:B12',
    entireCell: true,
  };
  const action = {
    kind: 'find-replace',
    find: { shown: 'K1' },
    replace: '',
    in: 'A1:B12',
    entireCell: true,
  };
  expect(dsheetActions(step)).toEqual([action]);
  expect(googleActions(step)).toEqual([action]);
  expect(stepLabel(step)).toBe('find-replace A1:B12');
});
