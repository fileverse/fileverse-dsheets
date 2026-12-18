import { test, expect } from '@playwright/test';
import { renderBugs, shape } from './bugs';
import { parityCase } from './model';
import type { CaseResult } from './report';

const diff = (
  cell: string,
  field: string,
  left: unknown,
  right: unknown,
  cls: 'new' | 'bug' = 'new',
) => ({
  tab: 'Sheet1',
  cell,
  field,
  left,
  right,
  class: cls,
  ref: cls === 'bug' ? 'TEC-1' : null,
});

const result = (
  id: string,
  verdict: CaseResult['verdict'],
  diffs: ReturnType<typeof diff>[] = [],
  reason?: string,
): CaseResult =>
  ({
    id,
    sheet: 's',
    verdict,
    diffs,
    stale: [],
    ambiguous: [],
    reason,
  }) as CaseResult;

const sci = parityCase({
  id: 'format.number.row',
  title: 't',
  ticket: 'TEC-3480',
  steps: [
    { do: 'type', at: 'A1', text: '10' },
    { do: 'type', at: 'B1', text: '-1' },
    { do: 'format', at: '1:1', kind: 'scientific' },
  ],
  read: ['A1:B1'],
});
const sci2 = parityCase({ ...sci, id: 'format.number.column' });

test('shape masks digits and keeps the type', () => {
  expect(shape('1.00E+1')).toBe('"0.00E+0"');
  expect(shape('1.000E+01')).toBe('"0.000E+00"');
  expect(shape(-1)).toBe('number');
  expect(shape('-1')).toBe('"0"');
  expect(shape(null)).toBe('empty');
  expect(shape(true)).toBe('boolean');
});

test('cells that differ the same way become one bug', () => {
  const md = renderBugs({
    run: 4,
    date: '2026-12-18',
    cases: [sci, sci2],
    results: [
      result('format.number.row', 'NEW', [
        diff('A1', 'text', '1.00E+1', '1.000E+01'),
        diff('B1', 'text', '-1.00E+0', '-1.000E+00'),
      ]),
      result('format.number.column', 'NEW', [
        diff('A1', 'text', '1.00E+1', '1.000E+01'),
      ]),
    ],
  });
  expect(md.match(/^## BUG /gm)).toHaveLength(1);
  expect(md).toContain('input:   A1 typed `10`');
  expect(md).toContain('dSheet:  text "1.00E+1"');
  expect(md).toContain('Google:  text "1.000E+01"');
  expect(md).toContain(
    'scope:   format.number.column, format.number.row; 3 cells',
  );
  expect(md).toContain(
    'repro:   format.number.row: type A1=10; format 1:1 scientific',
  );
  expect(md).not.toContain('type B1=-1');
  expect(md).toContain(
    'npm run parity -- --grep "ORC-0|format.number.column|format.number.row"',
  );
});

test('a different field or shape is a separate bug, biggest first', () => {
  const md = renderBugs({
    run: 4,
    date: '2026-12-18',
    cases: [sci],
    results: [
      result('format.number.row', 'NEW', [
        diff('A1', 'text', '1.00E+1', '1.000E+01'),
        diff('B1', 'text', '-1.00E+0', '-1.000E+00'),
        diff('A1', 'value', '10', 10),
      ]),
    ],
  });
  const heads = md.match(/^## BUG .*$/gm) ?? [];
  expect(heads).toHaveLength(2);
  expect(heads[0]).toContain('text');
});

test('oracle cases and classified diffs are not bugs; blocked cases are listed', () => {
  const md = renderBugs({
    run: 4,
    date: '2026-12-18',
    cases: [sci],
    results: [
      result('ORC-02', 'NEW', [diff('A1', 'text', '1', '2')]),
      result('format.number.row', 'BUG', [diff('A1', 'text', 'a', 'b', 'bug')]),
      result('format.number.column', 'BLOCKED', [], 'google: hover timed out'),
    ],
  });
  expect(md).not.toContain('## BUG');
  expect(md).toContain('No new differences.');
  expect(md).toContain('format.number.column: google: hover timed out');
});

test('a broken oracle is said first', () => {
  const md = renderBugs({
    run: 4,
    date: '2026-12-18',
    cases: [],
    results: [result('ORC-01', 'NEW', [diff('A1', 'text', 'a', 'b')])],
  });
  expect(md.split('\n').slice(0, 6).join('\n')).toContain('ORACLE BROKEN');
});
