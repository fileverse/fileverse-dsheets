import { redact } from '../gsheets/auth';
import { diffSnapshots, type DiffEntry } from '../read/diff';
import type { Snapshot } from '../read/types';
import { compareCase, PARITY_FIELDS } from './compare';
import { cellsInRanges } from './dsheet-steps';
import type { ParityCase, ParityStep } from './model';
import type { RegistryRow } from './registry';
import type { CaseResult } from './report';

export const SETTLE_MS = 30_000;
// Longer than Google takes to save a UI gesture, and easy on the API quota.
const INTERVAL_MS = 2_000;
// Below the test timeout: a case that hangs must still leave its own result,
// or the summary would not mention it at all.
export const CASE_MS = 150_000;

type Clip = { text: string; html: string };

export type Side = {
  open(name: string): Promise<void>;
  run(steps: ParityStep[]): Promise<Record<string, string>>;
  read(ranges: string[]): Promise<Snapshot>;
  readClipboard(): Promise<Clip>;
  writeClipboard(clip: Clip): Promise<void>;
  // Screenshot and snapshot files kept for checking by hand.
  evidence?(name: string, snap: Snapshot): Promise<void>;
};

export type Clock = {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export type CaseContext = Clock & {
  sheet: string;
  dsheet: Side;
  google: Side;
  rows: RegistryRow[];
  caseMs?: number;
};

// Two reads in a row that match. The first comes after one interval, so a
// gesture that has not been saved yet is not read twice as "quiet".
export async function settle(
  read: () => Promise<Snapshot>,
  clock: Clock = {},
): Promise<Snapshot> {
  const now = clock.now ?? Date.now;
  const sleep =
    clock.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const end = now() + SETTLE_MS;
  let previous: string | null = null;
  while (now() < end) {
    await sleep(INTERVAL_MS);
    const snap = await read();
    const key = JSON.stringify(snap);
    if (key === previous) return snap;
    previous = key;
  }
  throw new Error(`did not settle in ${SETTLE_MS} ms`);
}

// Errors from a browser or the API can carry a sheet URL or id.
const safeReason = (e: unknown) =>
  redact(
    String(e instanceof Error ? e.message : e)
      .split('\n')[0]
      .replace(/https?:\/\/\S+/g, '[link]'),
  );

async function on<T>(side: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    throw new Error(`${side}: ${safeReason(e)}`);
  }
}

async function runSteps(
  c: ParityCase,
  ctx: CaseContext,
  at: (what: string) => void,
) {
  const sides = { dsheet: ctx.dsheet, google: ctx.google };
  const lists = { dsheet: c.steps, google: c.googleSteps ?? c.steps };
  const edits: Record<'dsheet' | 'google', Record<string, string>> = {
    dsheet: {},
    google: {},
  };
  const run = async (name: 'dsheet' | 'google', step: ParityStep) => {
    at(`${name} ${step.do} ${'at' in step ? step.at : step.to}`);
    Object.assign(edits[name], await on(name, sides[name].run([step])));
  };

  // In step with each other, so a cross-paste can carry the clipboard over.
  const count = Math.max(lists.dsheet.length, lists.google.length);
  for (let i = 0; i < count; i += 1) {
    const d = lists.dsheet[i];
    const g = lists.google[i];
    if (d?.do === 'cross-paste') {
      const from = d.from === 'dsheet' ? 'dsheet' : 'google';
      const to = from === 'dsheet' ? 'google' : 'dsheet';
      await run(from, d);
      const clip = await on(from, sides[from].readClipboard());
      await on(to, sides[to].writeClipboard(clip));
      await run(to, d);
      continue;
    }
    if (d) await run('dsheet', d);
    if (g) await run('google', g);
  }
  return edits;
}

function editDiffs(
  dsheet: Record<string, string>,
  google: Record<string, string>,
  tab: string,
): DiffEntry[] {
  return [...new Set([...Object.keys(dsheet), ...Object.keys(google)])]
    .filter((key) => dsheet[key] !== google[key])
    .map((key) => {
      // Clipboard payloads come through the same record, under their own field.
      const clip = key.startsWith('clipboard ');
      return {
        tab,
        cell: clip ? key.slice('clipboard '.length) : key,
        field: clip ? 'clipboard' : 'edit',
        left: dsheet[key] ?? null,
        right: google[key] ?? null,
      };
    });
}

// Each pair of cells at the same place in the two ranges must read the same.
async function calibrate(
  c: ParityCase & { calibrate: { ui: string; api: string } },
  ctx: CaseContext,
): Promise<string[]> {
  const { ui, api } = c.calibrate;
  const snap = await on(
    'google',
    settle(() => ctx.google.read([ui, api]), ctx),
  );
  const cellsOf = (range: string) => {
    const [a, b = a] = range.split(':');
    const col = a.replace(/\d+/g, '');
    const first = Number(a.replace(/\D+/g, ''));
    const last = Number(b.replace(/\D+/g, ''));
    return Array.from(
      { length: last - first + 1 },
      (_, i) => `${col}${first + i}`,
    );
  };
  const left = cellsOf(ui);
  const right = cellsOf(api);
  const cells = cellsInRanges(snap, [ui, api]).tabs[0]?.cells ?? {};
  // Put each cell at the same address so the two can be diffed.
  const alone = (ref: string): Snapshot => ({
    tabs: [{ ...snap.tabs[0], cells: cells[ref] ? { A1: cells[ref] } : {} }],
  });
  return left.flatMap((ref, i) =>
    diffSnapshots(alone(ref), alone(right[i]), {
      cellFields: PARITY_FIELDS,
    }).map(
      (d) =>
        `${ref} vs ${right[i]} ${d.field}: ${JSON.stringify(d.left)} vs ${JSON.stringify(d.right)}`,
    ),
  );
}

async function compareSides(
  c: ParityCase,
  ctx: CaseContext,
  at: (what: string) => void,
): Promise<CaseResult> {
  const base = { id: c.id, sheet: ctx.sheet };
  at('opening the sheets');
  await on('dsheet', ctx.dsheet.open(ctx.sheet));
  await on('google', ctx.google.open(ctx.sheet));
  const edits = await runSteps(c, ctx, at);
  at('reading the results');
  const dsheet = await on(
    'dsheet',
    settle(() => ctx.dsheet.read(c.read), ctx),
  );
  const google = await on(
    'google',
    settle(() => ctx.google.read(c.read), ctx),
  );
  await on('dsheet', ctx.dsheet.evidence?.(ctx.sheet, dsheet) ?? done);
  await on('google', ctx.google.evidence?.(ctx.sheet, google) ?? done);
  const calibration = c.calibrate
    ? await calibrate({ ...c, calibrate: c.calibrate }, ctx)
    : undefined;
  return {
    ...base,
    ...compareCase(
      c.id,
      dsheet,
      google,
      ctx.rows,
      editDiffs(edits.dsheet, edits.google, google.tabs[0]?.name ?? ''),
      c.tolerance,
    ),
    ...(calibration && { calibration }),
  };
}

export async function runCase(
  c: ParityCase,
  ctx: CaseContext,
): Promise<CaseResult> {
  const ms = ctx.caseMs ?? CASE_MS;
  let where = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`did not finish in ${ms} ms, at ${where}`)),
      ms,
    );
  });
  try {
    return await Promise.race([
      compareSides(c, ctx, (what) => (where = what)),
      late,
    ]);
  } catch (e) {
    return {
      id: c.id,
      sheet: ctx.sheet,
      verdict: 'BLOCKED',
      reason: safeReason(e),
      diffs: [],
      stale: [],
      ambiguous: [],
    };
  } finally {
    clearTimeout(timer);
  }
}

const done = Promise.resolve();
