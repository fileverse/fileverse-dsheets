import { test, expect } from '@playwright/test';
import type { CellSnap, Snapshot } from '../read/types';
import { parityCase } from './model';
import { runCase, settle, type CaseContext, type Side } from './runner';

const snap = (cells: Record<string, CellSnap>): Snapshot => ({
  tabs: [
    {
      name: 'Sheet1',
      hidden: false,
      cells,
      merges: [],
      hiddenRows: [],
      hiddenCols: [],
      rowHeights: {},
      colWidths: {},
      frozen: null,
    },
  ],
});
const t = (text: string): CellSnap => ({ text, formula: null, value: text });

// A clock that only moves when the code sleeps.
function clock() {
  let now = 0;
  return {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
    },
  };
}

function fake(
  log: string[],
  name: string,
  over: Partial<Side> & {
    snap?: Snapshot;
    edits?: Record<string, string>;
  } = {},
): Side {
  return {
    open: async () => {
      log.push(`${name} open`);
    },
    run: async (steps) => {
      for (const s of steps) log.push(`${name} ${s.do}`);
      return over.edits ?? {};
    },
    read: async () => over.snap ?? snap({ A1: t('abc') }),
    readClipboard: async () => ({ text: `from ${name}`, html: '' }),
    writeClipboard: async (c) => {
      log.push(`${name} clipboard: ${c.text}`);
    },
    ...over,
  };
}

const ctx = (dsheet: Side, google: Side): CaseContext => ({
  sheet: '007 - 001 - 2026-12-15',
  dsheet,
  google,
  rows: [],
  ...clock(),
});

const one = parityCase({
  id: 'T-1',
  title: 't',
  ticket: 'TEC-1',
  steps: [{ do: 'type', at: 'A1', text: 'abc' }],
  read: ['A1'],
});

test('settle returns once two reads in a row match', async () => {
  const reads = [snap({}), snap({ A1: t('a') }), snap({ A1: t('a') })];
  let i = 0;
  const got = await settle(async () => reads[i++], clock());
  expect(got).toEqual(reads[2]);
  expect(i).toBe(3);
});

test('a side that never settles gives BLOCKED, never a difference', async () => {
  let n = 0;
  const r = await runCase(
    one,
    ctx(
      fake([], 'dsheet'),
      fake([], 'google', { read: async () => snap({ A1: t(String(n++)) }) }),
    ),
  );
  expect(r.verdict).toBe('BLOCKED');
  expect(r.reason).toContain('google');
  expect(r.reason).toContain('30000');
  expect(r.diffs).toEqual([]);
});

test('a side that throws gives BLOCKED with no URL or id in the reason', async () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE';
  const r = await runCase(
    one,
    ctx(
      fake([], 'dsheet'),
      fake([], 'google', {
        open: async () => {
          throw new Error(
            `goto https://docs.google.com/spreadsheets/d/${id}/edit failed\nat x`,
          );
        },
      }),
    ),
  );
  expect(r.verdict).toBe('BLOCKED');
  expect(r.reason).toContain('google');
  expect(r.reason).not.toContain(id);
  expect(r.reason).not.toContain('docs.google.com');
});

test('matching sides give SAME, with both sides opened under the sheet name', async () => {
  const r = await runCase(one, ctx(fake([], 'dsheet'), fake([], 'google')));
  expect(r).toMatchObject({
    id: 'T-1',
    sheet: '007 - 001 - 2026-12-15',
    verdict: 'SAME',
  });
});

test('googleSteps replace the steps on the Google side only', async () => {
  const log: string[] = [];
  await runCase(
    { ...one, googleSteps: [{ do: 'edit', at: 'A1' }] },
    ctx(fake(log, 'dsheet'), fake(log, 'google')),
  );
  expect(log).toContain('dsheet type');
  expect(log).toContain('google edit');
  expect(log).not.toContain('google type');
});

test('a different editor text is a difference in the edit field', async () => {
  const r = await runCase(
    { ...one, steps: [{ do: 'edit', at: 'A1' }] },
    ctx(
      fake([], 'dsheet', { edits: { A1: '0.05' } }),
      fake([], 'google', { edits: { A1: '5%' } }),
    ),
  );
  expect(r.verdict).toBe('NEW');
  expect(r.diffs).toContainEqual(
    expect.objectContaining({
      cell: 'A1',
      field: 'edit',
      left: '0.05',
      right: '5%',
    }),
  );
});

test('a cross-paste copies on the source, carries the clipboard, then pastes', async () => {
  const log: string[] = [];
  await runCase(
    {
      ...one,
      steps: [{ do: 'cross-paste', from: 'gsheets', range: 'A1', to: 'C1' }],
    },
    ctx(fake(log, 'dsheet'), fake(log, 'google')),
  );
  expect(log.filter((l) => !l.endsWith('open'))).toEqual([
    'google cross-paste',
    'dsheet clipboard: from google',
    'dsheet cross-paste',
  ]);
});

test('a clipboard difference is reported in its own field', async () => {
  const side = (name: 'dsheet' | 'google', text: string) => ({
    ...fake([], name),
    run: async () => ({ 'clipboard A1:B1 text': text }),
  });
  const r = await runCase(one, ctx(side('dsheet', 'a'), side('google', 'b')));
  expect(r.diffs).toContainEqual(
    expect.objectContaining({
      field: 'clipboard',
      cell: 'A1:B1 text',
      left: 'a',
      right: 'b',
    }),
  );
});

test('calibration reports where Google UI and API typing read differently', async () => {
  const cal = { ...one, calibrate: { ui: 'A1:A2', api: 'B1:B2' } };
  const same = snap({ A1: t('a'), A2: t('b'), B1: t('a'), B2: t('b') });
  const off = snap({ A1: t('a'), A2: t('b'), B1: t('a'), B2: t('c') });
  const run = (g: Snapshot) =>
    runCase(
      cal,
      ctx(fake([], 'dsheet', { snap: g }), fake([], 'google', { snap: g })),
    );
  expect((await run(same)).calibration).toEqual([]);
  const bad = (await run(off)).calibration!;
  expect(bad.join(' ')).toContain('A2 vs B2');
});

test('a step that hangs gives BLOCKED instead of losing the case', async () => {
  const r = await runCase(one, {
    ...ctx(
      fake([], 'dsheet'),
      fake([], 'google', { run: () => new Promise(() => {}) }),
    ),
    caseMs: 50,
  });
  expect(r.verdict).toBe('BLOCKED');
  expect(r.reason).toContain('did not finish');
  expect(r.reason).toContain('google type A1');
});
