import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addLink,
  parseLinks,
  readResults,
  saveResult,
  writeSummary,
} from './files';

const dir = () => mkdtempSync(path.join(os.tmpdir(), 'parity-'));
const base = { diffs: [], stale: [], ambiguous: [] };

test('LINKS.md gives back each name and sheet id for clean', () => {
  const d = dir();
  addLink(d, 'ORC-01', '007 - 001 - 2026-12-15', 'abc_123-X');
  addLink(d, 'ORC-02', '007 - 002 - 2026-12-15', 'def456');
  const text = readFileSync(path.join(d, 'LINKS.md'), 'utf8');
  expect(text).toContain(
    'https://docs.google.com/spreadsheets/d/abc_123-X/edit',
  );
  expect(parseLinks(text)).toEqual([
    { name: '007 - 001 - 2026-12-15', id: 'abc_123-X' },
    { name: '007 - 002 - 2026-12-15', id: 'def456' },
  ]);
});

test('the summary is rebuilt from the saved case results, in sheet order', () => {
  const d = dir();
  saveResult(d, {
    ...base,
    id: 'B',
    sheet: '007 - 002 - 2026-12-15',
    verdict: 'SAME',
  });
  saveResult(d, {
    ...base,
    id: 'Z',
    sheet: '007 - 001 - 2026-12-15',
    verdict: 'SAME',
  });
  expect(readResults(d).map((r) => r.id)).toEqual(['Z', 'B']);
  const out = readFileSync(writeSummary(d), 'utf8');
  expect(out).toContain('| Z |');
  expect(out).toContain('| B |');
});
