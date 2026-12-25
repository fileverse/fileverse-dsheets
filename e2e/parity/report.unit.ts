import { test, expect } from '@playwright/test';
import { renderSummary, type CaseResult } from './report';

const URL =
  'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE/edit';
const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE';

const result = (over: Partial<CaseResult>): CaseResult => ({
  id: 'T-1',
  sheet: '007 - 001 - 2026-12-15',
  verdict: 'SAME',
  diffs: [],
  stale: [],
  ambiguous: [],
  ...over,
});

const diff = (cls: 'new' | 'bug', ref: string | null = null) => ({
  tab: 'Sheet1',
  cell: 'A1',
  field: 'text',
  left: '5',
  right: '5%',
  class: cls,
  ref,
});

test('a count table covers every verdict and says whether the run is done', () => {
  const out = renderSummary([
    result({ id: 'A-1' }),
    result({ id: 'A-2', verdict: 'BUG', diffs: [diff('bug', 'TEC-9')] }),
    result({ id: 'A-3', verdict: 'NEW', diffs: [diff('new')] }),
  ]);
  for (const v of ['SAME', 'BUG', 'INTENDED', 'GOOGLE-ONLY', 'NEW', 'BLOCKED'])
    expect(out).toContain(`| ${v} |`);
  expect(out).toMatch(/\| NEW \| 1 \|/);
  expect(out).toMatch(/Not done/);
  expect(renderSummary([result({})])).toMatch(/Done/);
});

test('only non-SAME cases get a section, with both values, class and ref', () => {
  const out = renderSummary([
    result({ id: 'A-1' }),
    result({ id: 'A-2', verdict: 'BUG', diffs: [diff('bug', 'TEC-9')] }),
  ]);
  expect(out).not.toContain('## A-1');
  expect(out).toContain('## A-2');
  expect(out).toContain('A1 text');
  expect(out).toContain('"5"');
  expect(out).toContain('"5%"');
  expect(out).toContain('bug');
  expect(out).toContain('TEC-9');
});

test('a Google URL or sheet id never reaches the summary', () => {
  const out = renderSummary([
    result({
      googleUrl: URL,
      verdict: 'NEW',
      diffs: [{ ...diff('new'), left: URL, right: ID }],
    }),
  ]);
  expect(out).not.toContain('docs.google.com');
  expect(out).not.toContain(ID);
});

test('a BLOCKED case prints its reason', () => {
  const out = renderSummary([
    result({
      id: 'B-1',
      verdict: 'BLOCKED',
      reason: 'did not settle in 30000 ms',
    }),
  ]);
  expect(out).toContain('## B-1');
  expect(out).toContain('did not settle in 30000 ms');
});

test('stale rows and ambiguous differences are named, not hidden', () => {
  const stale = {
    case: 'T-1',
    tab: 'Sheet1',
    cell: 'Z9',
    field: 'text' as const,
    dsheet: '1',
    google: '2',
    class: 'bug' as const,
    ref: 'TEC-5',
  };
  const out = renderSummary([
    result({
      verdict: 'NEW',
      diffs: [diff('new')],
      stale: [stale],
      ambiguous: [
        { tab: 'Sheet1', cell: 'A1', field: 'text', left: '5', right: '5%' },
      ],
    }),
  ]);
  expect(out).toMatch(/stale/i);
  expect(out).toContain('Z9');
  expect(out).toMatch(/ambiguous/i);
});

test('the run date, locale and time zone are recorded', () => {
  const out = renderSummary([result({})], {
    run: 7,
    date: '2026-12-15',
    locale: 'en_GB',
    timeZone: 'Etc/UTC',
  });
  expect(out).toContain('Run 007');
  expect(out).toContain('2026-12-15');
  expect(out).toContain('en_GB');
  expect(out).toContain('Etc/UTC');
});

test('the table lists each case with its sheet name', () => {
  const out = renderSummary([result({ id: 'A-1' })]);
  expect(out).toContain('| A-1 | 007 - 001 - 2026-12-15 | SAME |');
});

test('calibration is reported', () => {
  expect(renderSummary([result({ calibration: [] })])).toContain(
    'UI and API typing read identical',
  );
  expect(renderSummary([result({ calibration: ['A2 vs B2 text'] })])).toContain(
    'A2 vs B2 text',
  );
});
