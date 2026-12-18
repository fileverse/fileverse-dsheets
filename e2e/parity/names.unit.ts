import { test, expect } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { nextRun, sheetName, utcDate } from './names';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'parity-names-'));

test('sheet name pads run and sheet to three digits and uses the UTC day', () => {
  expect(sheetName(7, 12, new Date('2026-12-15T23:30:00Z'))).toBe(
    '007 - 012 - 2026-12-15',
  );
});

test('the date is the UTC day, not the local one', () => {
  const d = new Date('2026-12-15T00:10:00+05:30');
  expect(utcDate(d)).toBe('2026-12-14');
  expect(sheetName(1, 1, d)).toBe('001 - 001 - 2026-12-14');
});

test('numbers above 999 are not truncated', () => {
  expect(sheetName(1234, 5, new Date('2026-01-02T00:00:00Z'))).toBe(
    '1234 - 005 - 2026-01-02',
  );
});

test('nextRun starts at 1 on a missing file, then counts up', () => {
  const file = path.join(tmp(), 'sub', 'run-counter.json');
  expect(nextRun(file)).toBe(1);
  expect(nextRun(file)).toBe(2);
  expect(nextRun(file)).toBe(3);
});

test('nextRun continues from an existing counter', () => {
  const file = path.join(tmp(), 'run-counter.json');
  writeFileSync(file, JSON.stringify({ run: 41 }));
  expect(nextRun(file)).toBe(42);
});

test('a corrupt counter file throws a message naming the file', () => {
  const file = path.join(tmp(), 'run-counter.json');
  writeFileSync(file, '{not json');
  expect(() => nextRun(file)).toThrow(file);
  writeFileSync(file, JSON.stringify({ run: 'seven' }));
  expect(() => nextRun(file)).toThrow(file);
});
